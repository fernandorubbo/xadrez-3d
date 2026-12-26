import { FIREBASE_CONFIG, isFirebaseConfigured } from './firebaseConfig.js';
import { isSyncHostAllowed } from './cloudSync.js';
import { sanitizePlayerName } from './stats.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_ID_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ2-9]{8}$/;
const CLIENT_TOKEN_KEY = 'xadrez3d_online_token_v1';
export const ROOM_TTL_DAYS = 7;
export const ROOM_TTL_MS = ROOM_TTL_DAYS * 24 * 60 * 60 * 1000;

export function getRoomUpdatedAtMs(room) {
  const v = room?.updatedAt;
  if (!v) return 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6);
  return 0;
}

export function isRoomExpired(room, nowMs = Date.now()) {
  const updMs = getRoomUpdatedAtMs(room);
  return updMs > 0 && (nowMs - updMs) >= ROOM_TTL_MS;
}

export function normalizeRoomId(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ROOM_ID_RE.test(cleaned) ? cleaned : '';
}

export function generateRoomId() {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let id = '';
  for (let i = 0; i < 8; i++) {
    id += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return id;
}

export function getOrCreateClientToken() {
  try {
    const existing = localStorage.getItem(CLIENT_TOKEN_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,48}$/.test(existing)) return existing;
    const bytes = new Uint8Array(12);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 12; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(CLIENT_TOKEN_KEY, token);
    return token;
  } catch {
    return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function detectInAppBrowser(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  const s = String(ua || '');
  const os = /iPhone|iPad|iPod/i.test(s) ? 'ios' : (/Android/i.test(s) ? 'android' : 'other');
  if (/WhatsApp/i.test(s)) return { isInApp: true, appName: 'WhatsApp', os };
  if (/FBAN|FBAV|FB_IAB/i.test(s)) return { isInApp: true, appName: 'Facebook', os };
  if (/Instagram/i.test(s)) return { isInApp: true, appName: 'Instagram', os };
  if (/; wv\)/i.test(s) || /WebView/i.test(s)) return { isInApp: true, appName: 'navegador interno', os };
  return { isInApp: false, appName: '', os };
}

export function buildRoomUrl(roomId, baseHref = (typeof location !== 'undefined' ? location.href : '')) {
  try {
    const url = new URL(baseHref);
    url.search = '';
    url.hash = '';
    url.searchParams.set('sala', roomId);
    return url.toString();
  } catch {
    return `?sala=${encodeURIComponent(roomId)}`;
  }
}

export function buildWhatsAppShareUrl(roomUrl, hostName, themeName = '') {
  const who = sanitizePlayerName(hostName, 'Alguém');
  const themePart = themeName ? ` no tema ${themeName}` : '';
  const text = `${who} te convidou para uma partida de Xadrez 3D${themePart}! Toque no link para jogar agora:\n${roomUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function getRoomIdFromUrl(search = (typeof location !== 'undefined' ? location.search : '')) {
  try {
    const params = new URLSearchParams(search);
    return normalizeRoomId(params.get('sala') || '');
  } catch {
    return '';
  }
}

export function clearRoomIdFromUrl() {
  try {
    if (typeof history === 'undefined' || typeof location === 'undefined') return;
    const url = new URL(location.href);
    if (!url.searchParams.has('sala')) return;
    url.searchParams.delete('sala');
    history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
  } catch {}
}

export function setRoomIdInUrl(roomId) {
  try {
    if (typeof history === 'undefined' || typeof location === 'undefined') return;
    const url = new URL(location.href);
    if (url.searchParams.get('sala') === roomId) return;
    url.searchParams.set('sala', roomId);
    history.replaceState({}, '', url.pathname + url.search + url.hash);
  } catch {}
}

function classifyError(err) {
  const code = String(err?.code || err?.message || '').toLowerCase();
  if (code.includes('permission-denied') || code.includes('permission_denied')) return 'permission-denied';
  if (code.includes('room-expired')) return 'room-expired';
  if (code.includes('room-not-found')) return 'room-not-found';
  if (code.includes('room-full')) return 'room-full';
  if (code.includes('stale-turn') || code.includes('not-your-turn')) return 'stale-turn';
  if (code.includes('unavailable') || code.includes('network') || code.includes('offline')) return 'offline';
  return code || 'unknown';
}

/**
 * Default Firestore Realtime adapter — lazily imports `firebase/firestore` + `firebase/auth`
 * ONLY when an online room is created or joined, so solo/offline players pay zero bundle cost.
 * Guests without Google Sign-In receive a silent Firebase Anonymous Auth UID (zero popups,
 * works inside WhatsApp's in-app browser) so Firestore Security Rules enforce true participant ACLs.
 */
class FirestoreRoomAdapter {
  constructor() {
    this._ready = null;
    this._db = null;
    this._fs = null;
    this._auth = null;
    this._authMod = null;
  }

  async _ensure() {
    if (this._ready) return this._ready;
    this._ready = Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ]).then(([appMod, authMod, fsMod]) => {
      const app = appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp(FIREBASE_CONFIG);
      this._auth = authMod.getAuth(app);
      this._authMod = authMod;
      this._db = fsMod.getFirestore(app);
      this._fs = fsMod;
      return { db: this._db, fs: this._fs, auth: this._auth, authMod: this._authMod };
    }).catch((err) => {
      this._ready = null;
      throw err;
    });
    return this._ready;
  }

  async ensureCallerUid() {
    const { auth, authMod } = await this._ensure();
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
    if (auth.currentUser?.uid) return auth.currentUser.uid;
    const cred = await authMod.signInAnonymously(auth);
    return cred.user.uid;
  }

  async createDoc(roomId, data) {
    const { db, fs } = await this._ensure();
    await this.ensureCallerUid();
    const ref = fs.doc(db, 'rooms', roomId);
    const now = fs.serverTimestamp();
    await fs.setDoc(ref, { ...data, createdAt: now, updatedAt: now });
  }

  async getDocData(roomId) {
    const { db, fs } = await this._ensure();
    await this.ensureCallerUid();
    const snap = await fs.getDoc(fs.doc(db, 'rooms', roomId));
    return snap.exists() ? snap.data() : null;
  }

  async runTx(roomId, updater) {
    const { db, fs } = await this._ensure();
    await this.ensureCallerUid();
    const ref = fs.doc(db, 'rooms', roomId);
    return fs.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('room-not-found');
      const cur = snap.data();
      if (isRoomExpired(cur)) throw new Error('room-expired');
      const res = updater(cur);
      if (!res || !res.patch) return res?.result ?? cur;
      tx.update(ref, { ...res.patch, updatedAt: fs.serverTimestamp() });
      return res.result ?? { ...cur, ...res.patch };
    });
  }

  async deleteDoc(roomId) {
    const { db, fs } = await this._ensure();
    await this.ensureCallerUid();
    await fs.deleteDoc(fs.doc(db, 'rooms', roomId));
  }

  async listDocs(maxRooms = 20) {
    const { db, fs } = await this._ensure();
    await this.ensureCallerUid();
    const cap = Math.max(1, Math.min(30, Number(maxRooms) || 20));
    const q = fs.query(
      fs.collection(db, 'rooms'),
      fs.orderBy('updatedAt', 'desc'),
      fs.limit(cap)
    );
    const snap = await fs.getDocs(q);
    return snap.docs.map((d) => ({ roomId: d.id, room: d.data() }));
  }

  async subscribe(roomId, onData, onError) {
    const { db, fs } = await this._ensure();
    await this.ensureCallerUid();
    const ref = fs.doc(db, 'rooms', roomId);
    return fs.onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) onData(null);
        else onData(snap.data());
      },
      (err) => onError?.(err)
    );
  }
}

export class OnlineRoomClient {
  constructor({ onRoomUpdate, onStatusChange, adapter = null } = {}) {
    this.onRoomUpdate = onRoomUpdate;
    this.onStatusChange = onStatusChange;
    this._customAdapter = adapter;
    this._adapter = adapter || new FirestoreRoomAdapter();

    this.clientToken = getOrCreateClientToken();
    this.authUid = null;
    this.roomId = null;
    this.myColor = null; // 'w' | 'b'
    this.room = null;
    this.status = 'idle'; // idle | connecting | waiting | playing | finished | reconnecting | error
    this._unsub = null;
  }

  setAdapter(adapter) {
    this.leave();
    this._customAdapter = adapter;
    this._adapter = adapter || new FirestoreRoomAdapter();
  }

  async _resolveCallerUid() {
    if (typeof this._adapter.ensureCallerUid === 'function') {
      const uid = await this._adapter.ensureCallerUid();
      if (uid) this.authUid = uid;
      return uid;
    }
    this.authUid = this.clientToken;
    return this.clientToken;
  }

  isAvailable() {
    if (this._customAdapter) return true;
    return isFirebaseConfigured() && isSyncHostAllowed();
  }

  get isActive() {
    return Boolean(this.roomId && this.myColor);
  }

  _setStatus(status, detail = '') {
    this.status = status;
    this.onStatusChange?.({ status, detail, roomId: this.roomId, myColor: this.myColor, room: this.room });
  }

  _seatMatchesMe(seat) {
    if (!seat) return false;
    if (this.authUid && seat.uid) return seat.uid === this.authUid;
    return seat.token === this.clientToken;
  }

  getMySeat(room = this.room) {
    if (!room) return null;
    if (this._seatMatchesMe(room.white)) return 'w';
    if (this._seatMatchesMe(room.black)) return 'b';
    return null;
  }

  getOpponentInfo(room = this.room, myColor = this.myColor) {
    if (!room || !myColor) return null;
    return myColor === 'w' ? (room.black || null) : (room.white || null);
  }

  getMyInfo(room = this.room, myColor = this.myColor) {
    if (!room || !myColor) return null;
    return myColor === 'w' ? (room.white || null) : (room.black || null);
  }

  async peekRoom(rawRoomId) {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId) throw new Error('room-not-found');
    await this._resolveCallerUid();
    const data = await this._adapter.getDocData(roomId);
    if (!data) throw new Error('room-not-found');
    if (isRoomExpired(data)) {
      if (typeof this._adapter.deleteDoc === 'function') {
        try { await this._adapter.deleteDoc(roomId); } catch {}
      }
      const err = new Error('room-expired');
      err.code = 'room-expired';
      throw err;
    }
    return { roomId, room: data, myExistingColor: this.getMySeat(data) };
  }

  async createRoom({ hostName = 'Jogador', hostColor = 'w', themeId = 'faroeste', allowHints = false } = {}) {
    this.leave();
    this._setStatus('connecting');
    const safeColor = hostColor === 'b' ? 'b' : (hostColor === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : 'w');
    const safeName = sanitizePlayerName(hostName, 'Jogador');
    const roomId = generateRoomId();

    try {
      const uid = await this._resolveCallerUid();
      const seat = { uid, token: this.clientToken, name: safeName };
      const initialDoc = {
        schemaVersion: 1,
        status: 'waiting',
        themeId: String(themeId || 'faroeste').slice(0, 40),
        allowHints: Boolean(allowHints),
        hostColor: safeColor,
        white: safeColor === 'w' ? seat : null,
        black: safeColor === 'b' ? seat : null,
        turn: 'w',
        ply: 0,
        pgn: '',
        lastMove: null,
        undoRequest: null,
        pendingOutcome: null,
        result: null,
        rematch: { w: false, b: false },
        matchRound: 1,
      };

      await this._adapter.createDoc(roomId, initialDoc);
      this.roomId = roomId;
      this.myColor = safeColor;
      this.room = initialDoc;
      await this._subscribe(roomId);
      this._setStatus('waiting');
      return { roomId, myColor: safeColor, room: initialDoc, url: buildRoomUrl(roomId) };
    } catch (err) {
      const code = classifyError(err);
      this._setStatus('error', code);
      const wrapped = new Error(code);
      wrapped.code = code;
      wrapped.cause = err;
      throw wrapped;
    }
  }

  async joinRoom(rawRoomId, { guestName = 'Jogador' } = {}) {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId) {
      const e = new Error('room-not-found');
      e.code = 'room-not-found';
      throw e;
    }
    this.leave();
    this._setStatus('connecting');
    const safeName = sanitizePlayerName(guestName, 'Jogador');

    try {
      const uid = await this._resolveCallerUid();
      const joined = await this._adapter.runTx(roomId, (cur) => {
        // Reconnecting to an already-claimed seat on the same authenticated user/device?
        if (this._seatMatchesMe(cur.white)) {
          const patch = safeName && safeName !== cur.white.name
            ? { white: { uid: cur.white.uid || uid, token: cur.white.token || this.clientToken, name: safeName } }
            : null;
          return {
            patch,
            result: { myColor: 'w', room: patch ? { ...cur, ...patch } : cur, reconnected: true },
          };
        }
        if (this._seatMatchesMe(cur.black)) {
          const patch = safeName && safeName !== cur.black.name
            ? { black: { uid: cur.black.uid || uid, token: cur.black.token || this.clientToken, name: safeName } }
            : null;
          return {
            patch,
            result: { myColor: 'b', room: patch ? { ...cur, ...patch } : cur, reconnected: true },
          };
        }

        // Claim the open seat
        const seat = { uid, token: this.clientToken, name: safeName };
        if (!cur.white) {
          const nextStatus = cur.black ? (cur.status === 'finished' ? 'finished' : 'playing') : 'waiting';
          const patch = { white: seat, status: nextStatus };
          return { patch, result: { myColor: 'w', room: { ...cur, ...patch }, reconnected: false } };
        }
        if (!cur.black) {
          const nextStatus = cur.white ? (cur.status === 'finished' ? 'finished' : 'playing') : 'waiting';
          const patch = { black: seat, status: nextStatus };
          return { patch, result: { myColor: 'b', room: { ...cur, ...patch }, reconnected: false } };
        }
        throw new Error('room-full');
      });

      this.roomId = roomId;
      this.myColor = joined.myColor;
      this.room = joined.room;
      await this._subscribe(roomId);
      this._setStatus(joined.room.status || 'playing');
      return { roomId, myColor: joined.myColor, room: joined.room, reconnected: joined.reconnected, url: buildRoomUrl(roomId) };
    } catch (err) {
      const code = classifyError(err);
      this._setStatus('error', code);
      const wrapped = new Error(code);
      wrapped.code = code;
      wrapped.cause = err;
      throw wrapped;
    }
  }

  async _subscribe(roomId) {
    if (this._unsub) {
      try { this._unsub(); } catch {}
      this._unsub = null;
    }
    this._unsub = await this._adapter.subscribe(
      roomId,
      (data) => {
        if (!data || this.roomId !== roomId) return;
        const prev = this.room;
        this.room = data;
        // Keep myColor synced in case a rematch swapped white <-> black!
        const seat = this.getMySeat(data);
        if (seat) this.myColor = seat;
        const nextStatus = data.status || 'playing';
        if (this.status !== nextStatus) this._setStatus(nextStatus);
        this.onRoomUpdate?.(data, prev, this.myColor);
      },
      (err) => {
        const code = classifyError(err);
        this._setStatus(code === 'offline' ? 'reconnecting' : 'error', code);
      }
    );
  }

  async submitMove({ expectedPly, expectedRound, nextPgn, nextTurn, lastMove, gameResult = null }) {
    if (!this.roomId || !this.myColor) throw new Error('not-in-room');
    return this._adapter.runTx(this.roomId, (cur) => {
      const mySeat = this.getMySeat(cur);
      if (!mySeat) throw new Error('not-in-room');
      if (cur.status !== 'playing' || cur.pendingOutcome) throw new Error('stale-turn');
      if (cur.matchRound !== expectedRound) throw new Error('stale-turn');
      if (cur.ply !== expectedPly || cur.turn !== mySeat) throw new Error('stale-turn');

      const nextPly = expectedPly + 1;
      const patch = {
        pgn: nextPgn,
        ply: nextPly,
        turn: nextTurn,
        lastMove: {
          from: lastMove.from,
          to: lastMove.to,
          promotion: lastMove.promotion || null,
          san: lastMove.san || '',
          color: mySeat,
          ply: nextPly,
        },
        undoRequest: null,
        pendingOutcome: gameResult
          ? {
              winner: gameResult.winner,
              reason: gameResult.reason,
              proposedBy: mySeat,
              atPly: nextPly,
            }
          : null,
      };
      return { patch, result: { ...cur, ...patch } };
    });
  }

  async confirmOutcome({ accept, expectedRound }) {
    if (!this.roomId || !this.myColor) throw new Error('not-in-room');
    return this._adapter.runTx(this.roomId, (cur) => {
      const mySeat = this.getMySeat(cur);
      if (!mySeat || cur.status !== 'playing' || cur.matchRound !== expectedRound || !cur.pendingOutcome) {
        return { patch: null, result: cur };
      }
      if (cur.pendingOutcome.proposedBy === mySeat || cur.pendingOutcome.atPly !== cur.ply) {
        return { patch: null, result: cur };
      }
      if (!accept) {
        return { patch: { pendingOutcome: null }, result: { ...cur, pendingOutcome: null } };
      }
      const patch = {
        status: 'finished',
        undoRequest: null,
        pendingOutcome: null,
        result: {
          winner: cur.pendingOutcome.winner,
          reason: cur.pendingOutcome.reason,
        },
      };
      return { patch, result: { ...cur, ...patch } };
    });
  }

  async requestUndo({ atPly, expectedRound }) {
    if (!this.roomId || !this.myColor) throw new Error('not-in-room');
    return this._adapter.runTx(this.roomId, (cur) => {
      const mySeat = this.getMySeat(cur);
      if (!mySeat || cur.status !== 'playing' || cur.matchRound !== expectedRound) return { patch: null, result: cur };
      if (cur.undoRequest || cur.pendingOutcome) return { patch: null, result: cur };
      if (cur.ply !== atPly || cur.ply <= 0) return { patch: null, result: cur };
      const patch = { undoRequest: { by: mySeat, atPly } };
      return { patch, result: { ...cur, ...patch } };
    });
  }

  async cancelUndo({ expectedRound }) {
    if (!this.roomId || !this.myColor) throw new Error('not-in-room');
    return this._adapter.runTx(this.roomId, (cur) => {
      const mySeat = this.getMySeat(cur);
      if (!mySeat || cur.matchRound !== expectedRound || !cur.undoRequest) return { patch: null, result: cur };
      if (cur.undoRequest.by !== mySeat) return { patch: null, result: cur };
      return { patch: { undoRequest: null }, result: { ...cur, undoRequest: null } };
    });
  }

  async respondUndo({ accept, nextPgn = '', nextTurn = 'w', nextPly = 0, nextLastMove = null, expectedRound }) {
    if (!this.roomId || !this.myColor) throw new Error('not-in-room');
    return this._adapter.runTx(this.roomId, (cur) => {
      const mySeat = this.getMySeat(cur);
      if (!mySeat || cur.matchRound !== expectedRound || !cur.undoRequest) return { patch: null, result: cur };
      if (cur.undoRequest.by === mySeat) return { patch: null, result: cur };
      if (!accept) {
        return { patch: { undoRequest: null }, result: { ...cur, undoRequest: null } };
      }
      if (cur.status !== 'playing' || cur.ply !== cur.undoRequest.atPly) {
        return { patch: { undoRequest: null }, result: { ...cur, undoRequest: null } };
      }
      const patch = {
        pgn: nextPgn,
        turn: nextTurn,
        ply: nextPly,
        lastMove: nextLastMove,
        undoRequest: null,
      };
      return { patch, result: { ...cur, ...patch } };
    });
  }

  async resign({ expectedRound }) {
    if (!this.roomId || !this.myColor) throw new Error('not-in-room');
    return this._adapter.runTx(this.roomId, (cur) => {
      const mySeat = this.getMySeat(cur);
      if (!mySeat || cur.matchRound !== expectedRound || cur.status !== 'playing') return { patch: null, result: cur };
      const winner = mySeat === 'w' ? 'b' : 'w';
      const patch = {
        status: 'finished',
        undoRequest: null,
        pendingOutcome: null,
        result: { winner, reason: 'resign', resignedBy: mySeat },
      };
      return { patch, result: { ...cur, ...patch } };
    });
  }

  async requestRematch({ expectedRound }) {
    if (!this.roomId || !this.myColor) throw new Error('not-in-room');
    return this._adapter.runTx(this.roomId, (cur) => {
      const mySeat = this.getMySeat(cur);
      if (!mySeat || cur.matchRound !== expectedRound || cur.status !== 'finished') return { patch: null, result: cur };
      const nextRematch = {
        w: Boolean(cur.rematch?.w) || mySeat === 'w',
        b: Boolean(cur.rematch?.b) || mySeat === 'b',
      };
      if (nextRematch.w && nextRematch.b) {
        // Both players accepted: swap colors & start the next round in the same room!
        const patch = {
          status: 'playing',
          white: cur.black,
          black: cur.white,
          turn: 'w',
          ply: 0,
          pgn: '',
          lastMove: null,
          undoRequest: null,
          pendingOutcome: null,
          result: null,
          rematch: { w: false, b: false },
          matchRound: (cur.matchRound || 1) + 1,
        };
        return { patch, result: { ...cur, ...patch } };
      }
      const patch = { rematch: nextRematch };
      return { patch, result: { ...cur, ...patch } };
    });
  }

  async listRooms(maxRooms = 20) {
    if (typeof this._adapter.listDocs !== 'function') return [];
    await this._resolveCallerUid();
    const raw = await this._adapter.listDocs(maxRooms);
    const active = [];
    for (const item of raw) {
      if (isRoomExpired(item.room)) {
        // Silently sweep any >7d expired room encountered by an authorized family member!
        if (typeof this._adapter.deleteDoc === 'function') {
          this._adapter.deleteDoc(item.roomId).catch(() => {});
        }
      } else {
        active.push(item);
      }
    }
    return active;
  }

  async deleteRoom(rawRoomId) {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId) throw new Error('room-not-found');
    if (typeof this._adapter.deleteDoc !== 'function') throw new Error('unsupported');
    await this._resolveCallerUid();
    await this._adapter.deleteDoc(roomId);
    if (this.roomId === roomId) {
      this.leave();
    }
  }

  leave() {
    if (this._unsub) {
      try { this._unsub(); } catch {}
      this._unsub = null;
    }
    this.roomId = null;
    this.myColor = null;
    this.room = null;
    this._setStatus('idle');
  }
}
