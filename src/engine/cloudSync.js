import { FIREBASE_CONFIG, isFirebaseConfigured } from './firebaseConfig.js';
import { evictOldestGame, mergeSavedGame, mergeStats, sanitizeStats } from './stats.js';

const MAX_PAYLOAD_BYTES = 48000; // Strictly below the 49152-byte Firestore Security Rule ceiling
const encoder = new TextEncoder();

export function isSyncHostAllowed() {
  if (typeof location === 'undefined') return false;
  return location.protocol === 'https:';
}

export function utf8ByteLength(str) {
  return encoder.encode(str).length;
}

/**
 * Pure merge helper used on sign-in, reconnect, and manual sync.
 * Combines local and remote progress without duplicating games or resurrecting reset stats.
 */
export function mergeCloudState(local, remote) {
  const stats = mergeStats(local?.stats, remote?.stats);
  const lessonsSet = new Set([
    ...(Array.isArray(local?.completedLessons) ? local.completedLessons : []),
    ...(Array.isArray(remote?.completedLessons) ? remote.completedLessons : []),
  ]);
  const { savedGame, savedGameUpdatedAt } = mergeSavedGame(
    local?.savedGame || null,
    local?.savedGameUpdatedAt || 0,
    remote?.savedGame || null,
    remote?.savedGameUpdatedAt || 0
  );
  return {
    stats,
    completedLessons: Array.from(lessonsSet).filter((x) => typeof x === 'string' && x.length <= 60).slice(0, 50),
    savedGame,
    savedGameUpdatedAt,
  };
}

/** Serializes the synced state into a UTF-8 JSON string guaranteed to fit under MAX_PAYLOAD_BYTES. */
export function encodeSyncPayload(state) {
  let stats = sanitizeStats(state?.stats);
  const completedLessons = Array.isArray(state?.completedLessons) ? state.completedLessons.slice(0, 50) : [];
  let savedGame = state?.savedGame || null;
  const savedGameUpdatedAt = Number(state?.savedGameUpdatedAt) || 0;

  let json = JSON.stringify({ stats, completedLessons, savedGame, savedGameUpdatedAt });
  while (utf8ByteLength(json) > MAX_PAYLOAD_BYTES && (stats.games.length > 0 || (stats.online?.games?.length || 0) > 0)) {
    stats = evictOldestGame(stats);
    json = JSON.stringify({ stats, completedLessons, savedGame, savedGameUpdatedAt });
  }
  if (utf8ByteLength(json) > MAX_PAYLOAD_BYTES && savedGame) {
    // Extremely rare fallback: keep stats intact if an unusually huge PGN exceeded the ceiling
    savedGame = null;
    json = JSON.stringify({ stats, completedLessons, savedGame, savedGameUpdatedAt });
  }
  return json;
}

export class CloudSync {
  constructor({ onUserChange, onStatusChange, onSyncNeeded } = {}) {
    this.onUserChange = onUserChange;
    this.onStatusChange = onStatusChange;
    this.onSyncNeeded = onSyncNeeded;

    this.ready = false;
    this._loadingPromise = null;
    this._fb = null;
    this.auth = null;
    this.db = null;
    this.provider = null;

    this.user = null;
    this.status = 'idle'; // idle | preparing | signing-in | syncing | synced | offline | error | unauthorized
    this.lastSyncAt = 0;
    this.lastError = '';
    this._pushTimer = null;
    this._pendingPush = false;
    this._syncing = false;
  }

  isAvailable() {
    return isFirebaseConfigured() && isSyncHostAllowed();
  }

  _setStatus(status, errMsg = '') {
    this.status = status;
    this.lastError = errMsg;
    this.onStatusChange?.({ status, user: this.user, lastSyncAt: this.lastSyncAt, lastError: this.lastError });
  }

  /**
   * Lazily loads Firebase Auth + Firestore Lite in the background so signInWithPopup
   * can execute synchronously inside a button click handler (preserving mobile user gesture).
   */
  preload() {
    if (!this.isAvailable()) return Promise.resolve(false);
    if (this.ready) return Promise.resolve(true);
    if (this._loadingPromise) return this._loadingPromise;

    this._loadingPromise = Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore/lite'),
    ]).then(([appMod, authMod, fsMod]) => {
      const app = appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp(FIREBASE_CONFIG);
      this.auth = authMod.getAuth(app);
      this.db = fsMod.getFirestore(app);
      this.provider = new authMod.GoogleAuthProvider();
      this.provider.setCustomParameters({ prompt: 'select_account' });
      this._fb = { authMod, fsMod };
      this.ready = true;

      authMod.onAuthStateChanged(this.auth, (fbUser) => {
        const next = (fbUser && !fbUser.isAnonymous)
          ? { uid: fbUser.uid, email: fbUser.email || '', displayName: fbUser.displayName || '' }
          : null;
        const changed = (this.user?.uid || null) !== (next?.uid || null);
        this.user = next;
        if (!next) {
          this.clearPendingPush();
          if (this.status !== 'unauthorized') this._setStatus('idle');
        } else if (changed) {
          this.onUserChange?.(next);
          this.onSyncNeeded?.('auth');
        }
      });

      if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
          if (this.user) this.onSyncNeeded?.('online');
        });
        window.addEventListener('offline', () => {
          if (this.user) this._setStatus('offline');
        });
      }
      return true;
    }).catch((err) => {
      console.error('Firebase preload failed:', err);
      this._loadingPromise = null;
      return false;
    });

    return this._loadingPromise;
  }

  /** Must be called directly inside a user click event so browsers never block the popup. */
  signIn() {
    if (!this.isAvailable()) return Promise.resolve({ ok: false, reason: 'unavailable' });
    if (!this.ready || !this._fb) {
      this._setStatus('preparing');
      this.preload().then((ok) => {
        if (this.status === 'preparing') this._setStatus(ok ? 'idle' : 'error', ok ? '' : 'Não foi possível carregar o login do Google.');
      });
      return Promise.resolve({ ok: false, preparing: true });
    }
    this._setStatus('signing-in');
    return this._fb.authMod.signInWithPopup(this.auth, this.provider)
      .then((cred) => ({ ok: true, uid: cred.user.uid }))
      .catch((err) => {
        const code = err?.code || '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          this._setStatus('idle');
          return { ok: false, cancelled: true };
        }
        const msg = code === 'auth/popup-blocked'
          ? 'O navegador bloqueou a janela de login. Permita pop-ups para este site e tente novamente.'
          : 'Não foi possível concluir o login com o Google.';
        this._setStatus('error', msg);
        return { ok: false, error: msg };
      });
  }

  async signOut({ keepStatus = false } = {}) {
    this.clearPendingPush();
    if (this.ready && this._fb && this.auth) {
      try {
        await this._fb.authMod.signOut(this.auth);
      } catch {}
    }
    this.user = null;
    if (keepStatus) this._setStatus(this.status, this.lastError);
    else this._setStatus('idle');
  }

  _docRef(uid) {
    return this._fb.fsMod.doc(this.db, 'users', uid, 'state', 'sync');
  }

  async pull(uid) {
    const snap = await this._fb.fsMod.getDoc(this._docRef(uid));
    if (!snap.exists()) return null;
    const raw = snap.data()?.payload;
    if (typeof raw !== 'string' || raw.length > 65536) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  async push(uid, state) {
    const payload = encodeSyncPayload(state);
    if (utf8ByteLength(payload) > MAX_PAYLOAD_BYTES) {
      throw new Error('payload-too-large');
    }
    await this._fb.fsMod.setDoc(this._docRef(uid), {
      schemaVersion: 1,
      updatedAt: this._fb.fsMod.serverTimestamp(),
      payload,
    });
  }

  isPermissionError(err) {
    const code = err?.code || '';
    return code === 'permission-denied' || code === 'PERMISSION_DENIED';
  }

  clearPendingPush() {
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }
    this._pendingPush = false;
  }

  scheduleSync(delayMs = 3000) {
    if (!this.user) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this._pendingPush = true;
      this._setStatus('offline');
      return;
    }
    this._pendingPush = true;
    clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(() => {
      this._pushTimer = null;
      this.onSyncNeeded?.('debounced');
    }, delayMs);
  }
}
