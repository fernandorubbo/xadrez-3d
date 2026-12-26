import { FIREBASE_CONFIG, isFirebaseConfigured } from './firebaseConfig.js';
import { isSyncHostAllowed } from './cloudSync.js';
import { sanitizePlayerName } from './stats.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_ID_RE = /^[A-Z2-9]{8}$/;
const CLIENT_TOKEN_KEY = 'xadrez3d_online_token_v1';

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
  if (code.includes('room-not-found')) return 'room-not-found';
  if (code.includes('room-full')) return 'room-full';
  if (code.includes('stale-turn') || code.includes('not-your-turn')) return 'stale-turn';
  if (code.includes('unavailable') || code.includes('network') || code.includes('offline')) return 'offline';
  return code || 'unknown';
}

/**
 * Default Firestore Realtime adapter — lazily imports `firebase/firestore` ONLY when
 * an online room is created or joined, so solo/offline players pay zero bundle cost.
 */
class FirestoreRoomAdapter {
  constructor() {
    this._ready = null;
    this._db = null;
    this._fs = null;
  }

  async _ensure() {
    if (this._ready) return this._ready;
    this._ready = Promise.all([
      import('firebase/app'),
      import('firebase/firestore'),
    ]).then(([appMod, fsMod]) => {
      const app = appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp(FIREBASE_CONFIG);
      this._db = fsMod.getFirestore(app);
      this._fs = fsMod;
      return { db: this._db, fs: this._fs };
    }).catch((err) => {
      this._ready = null;
      throw err;
    });
    return this._ready;
  }

  async createDoc(roomId, data) {
    const { db, fs } = await this._ensure();
    const ref = fs.doc(db, 'rooms', roomId);
    const now = fs.serverTimestamp();
    await fs.setDoc(ref, { ...data, createdAt: now, updatedAt: now });
  }

  async getDocData(roomId) {
    const { db, fs } = await this._ensure();
    const snap = await fs.getDoc(fs.doc(db, 'rooms', roomId));
    return snap.exists() ? snap.data() : null;
  }

  async runTx(roomId, updater) {
    const { db, fs } = await this._ensure();
    const ref = fs.doc(db, 'rooms', roomId);
    return fs.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('room-not-found');
      const cur = snap.data();
      const res = updater(cur);
      if (!res || !res.patch) return res?.result ?? cur;
      tx.update(ref, { ...res.patch, updatedAt: fs.serverTimestamp() });
      return res.result ?? { ...cur, ...res.patch };
    });
  }

  async subscribe(roomId, onData, onError) {
    const { db, fs } = await this._ensure();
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

  getMySeat(room = this.room) {
    if (!room) return null;
    if (room.white?.token === this.clientToken) return 'w';
    if (room.black?.token === this.clientToken) return 'b';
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
    const data = await this._adapter.getDocData(roomId);
    if (!data) throw new Error('room-not-found');
    return { roomId, room: data, myExistingColor: this.getMySeat(data) };
  }

  async createRoom({ hostName = 'Jogador', hostColor = 'w', themeId = 'faroeste', allowHints = false } = {}) {
    this.leave();
    this._setStatus('connecting');
    const safeColor = hostColor === 'b' ? 'b' : (hostColor === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : 'w');
    const safeName = sanitizePlayerName(hostName, 'Jogador');
    const roomId = generateRoomId();
    const seat = { token: this.clientToken, name: safeName };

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
      result: null,
      rematch: { w: false, b: false },
      matchRound: 1,
    };

    try {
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
      const joined = await this._adapter.runTx(roomId, (cur) => {
        // Reconnecting to an already-claimed seat on the same device?
        if (cur.white?.token === this.clientToken) {
          const patch = safeName && safeName !== cur.white.name
            ? { white: { token: this.clientToken, name: safeName } }
            : null;
          return {
            patch,
            result: { myColor: 'w', room: patch ? { ...cur, ...patch } : cur, reconnected: true },
          };
        }
        if (cur.black?.token === this.clientToken) {
          const patch = safeName && safeName !== cur.black.name
            ? { black: { token: this.clientToken, name: safeName } }
            : null;
          return {
            patch,
            result: { myColor: 'b', room: patch ? { ...cur, ...patch } : cur, reconnected: true },
          };
        }

        // Claim the open seat
        const seat = { token: this.clientToken, name: safeName };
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
      if (cur.status !== 'playing') throw new Error('stale-turn');
      if (cur.matchRound !== expectedRound) throw new Error('stale-turn');
      if (cur.ply !== expectedPly || cur.turn !== mySeat) throw new Error('stale-turn');

      const patch = {
        pgn: nextPgn,
        ply: expectedPly + 1,
        turn: nextTurn,
        lastMove: {
          from: lastMove.from,
          to: lastMove.to,
          promotion: lastMove.promotion || null,
          san: lastMove.san || '',
          color: mySeat,
          ply: expectedPly + 1,
        },
        undoRequest: null,
      };
      if (gameResult) {
        patch.status = 'finished';
        patch.result = gameResult;
      }
      return { patch, result: { ...cur, ...patch } };
    });
  }

  async requestUndo({ atPly, expectedRound }) {
    if (!this.roomId || !this.myColor) throw new Error('not-in-room');
    return this._adapter.runTx(this.roomId, (cur) => {
      const mySeat = this.getMySeat(cur);
      if (!mySeat || cur.status !== 'playing' || cur.matchRound !== expectedRound) return { patch: null, result: cur };
      if (cur.ply !== atPly || cur.ply <= 0) return { patch: null, result: cur };
      const patch = { undoRequest: { by: mySeat, atPly } };
      return { patch, result: { ...cur, ...patch } };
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
