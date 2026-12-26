import { DIFFICULTY_LEVELS } from './aiClient.js';
import { LESSONS } from './lessons.js';

export const MAX_RECENT_GAMES = 150;
export const MAX_ONLINE_GAMES = 30;

function posInt(v, max = 1e7) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0;
}

function minPositive(a, b) {
  if (a > 0 && b > 0) return Math.min(a, b);
  return a > 0 ? a : (b > 0 ? b : null);
}

export function sanitizeDeviceLabel(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 32);
}

export function sanitizePlayerName(raw, fallback = 'Jogador') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
  return cleaned || fallback;
}

export function detectDeviceLabel(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  const s = String(ua || '');
  if (/iPad|Macintosh.*Mobile/i.test(s)) return 'iPad';
  if (/iPhone/i.test(s)) return 'iPhone';
  if (/Android/i.test(s)) return /Mobile/i.test(s) ? 'Celular Android' : 'Tablet Android';
  if (/Windows/i.test(s)) return 'PC Windows';
  if (/Macintosh|Mac OS X/i.test(s)) return 'Mac';
  if (/CrOS/i.test(s)) return 'Chromebook';
  if (/Linux/i.test(s)) return 'PC Linux';
  return 'Navegador';
}

function makeGameId(ts) {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${ts}-${rand}`;
}

function emptyByLevel() {
  const byLevel = {};
  for (const d of DIFFICULTY_LEVELS) {
    byLevel[d.level] = { wins: 0, losses: 0, draws: 0, resigns: 0, fastestWinMoves: null };
  }
  return byLevel;
}

function createEmptyOnline() {
  return { wins: 0, losses: 0, draws: 0, resigns: 0, games: [] };
}

function sanitizeOnline(raw, resetAt = 0) {
  const out = createEmptyOnline();
  if (!raw || typeof raw !== 'object') return out;
  const validResults = new Set(['win', 'loss', 'draw', 'resign']);
  const validReasons = new Set(['checkmate', 'stalemate', 'repetition', 'insufficient', 'fifty', 'draw', 'resign']);
  const seen = new Set();
  const list = [];
  if (Array.isArray(raw.games)) {
    for (const g of raw.games.slice(0, MAX_ONLINE_GAMES * 2)) {
      if (!g || typeof g !== 'object' || !validResults.has(g.result)) continue;
      const ts = posInt(g.ts, 9e15) || Date.now();
      if (resetAt > 0 && ts <= resetAt) continue;
      const moves = posInt(g.moves, 999);
      const id = typeof g.id === 'string' && g.id.trim()
        ? g.id.trim().slice(0, 48)
        : `online-${ts}-${moves}-${g.result}`;
      if (seen.has(id)) continue;
      seen.add(id);
      list.push({
        id,
        ts,
        opponent: sanitizePlayerName(g.opponent, 'Adversário'),
        result: g.result,
        reason: validReasons.has(g.reason) ? g.reason : (g.result === 'resign' ? 'resign' : 'draw'),
        playerColor: g.playerColor === 'b' ? 'b' : 'w',
        moves,
        themeId: typeof g.themeId === 'string' ? g.themeId.slice(0, 40) : 'faroeste',
        durationSec: posInt(g.durationSec, 86400),
      });
    }
  }
  list.sort((a, b) => (b.ts - a.ts) || b.id.localeCompare(a.id));
  const kept = list.slice(0, MAX_ONLINE_GAMES);
  let w = 0, l = 0, d = 0, r = 0;
  for (const g of list) {
    if (g.result === 'win') w += 1;
    else if (g.result === 'loss') l += 1;
    else if (g.result === 'resign') r += 1;
    else d += 1;
  }
  out.wins = Math.max(w, posInt(raw.wins));
  out.losses = Math.max(l, posInt(raw.losses));
  out.draws = Math.max(d, posInt(raw.draws));
  out.resigns = Math.max(r, posInt(raw.resigns));
  out.games = kept;
  return out;
}

function mergeOnline(aRaw, bRaw, resetAt = 0) {
  const a = sanitizeOnline(aRaw, resetAt);
  const b = sanitizeOnline(bRaw, resetAt);
  const map = new Map();
  for (const g of [...a.games, ...b.games]) {
    if (g.ts <= resetAt) continue;
    if (!map.has(g.id)) map.set(g.id, g);
  }
  const merged = Array.from(map.values()).sort((x, y) => (y.ts - x.ts) || y.id.localeCompare(x.id));
  let w = 0, l = 0, d = 0, r = 0;
  for (const g of merged) {
    if (g.result === 'win') w += 1;
    else if (g.result === 'loss') l += 1;
    else if (g.result === 'resign') r += 1;
    else d += 1;
  }
  return {
    wins: Math.max(w, a.wins, b.wins),
    losses: Math.max(l, a.losses, b.losses),
    draws: Math.max(d, a.draws, b.draws),
    resigns: Math.max(r, a.resigns, b.resigns),
    games: merged.slice(0, MAX_ONLINE_GAMES),
  };
}

function emptyOverflow() {
  return {
    wins: 0,
    losses: 0,
    draws: 0,
    resigns: 0,
    bestStreak: 0,
    totalMoves: 0,
    totalCaptures: 0,
    totalBlunders: 0,
    totalHints: 0,
    totalUndos: 0,
    totalTimeSec: 0,
    lastEvictedTs: 0,
    byLevel: emptyByLevel(),
  };
}

function sanitizeByLevel(raw) {
  const out = emptyByLevel();
  if (!raw || typeof raw !== 'object') return out;
  for (const d of DIFFICULTY_LEVELS) {
    const src = raw[d.level] || raw[String(d.level)];
    if (!src || typeof src !== 'object') continue;
    const fw = posInt(src.fastestWinMoves, 999);
    out[d.level] = {
      wins: posInt(src.wins),
      losses: posInt(src.losses),
      draws: posInt(src.draws),
      resigns: posInt(src.resigns),
      fastestWinMoves: fw > 0 ? fw : null,
    };
  }
  return out;
}

function sanitizeOverflow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const o = emptyOverflow();
  for (const k of ['wins', 'losses', 'draws', 'resigns', 'bestStreak', 'totalMoves', 'totalCaptures', 'totalBlunders', 'totalHints', 'totalUndos', 'totalTimeSec']) {
    o[k] = posInt(raw[k]);
  }
  o.lastEvictedTs = posInt(raw.lastEvictedTs, 9e15);
  o.byLevel = sanitizeByLevel(raw.byLevel);
  const hasAny = o.wins + o.losses + o.draws + o.resigns > 0 || o.lastEvictedTs > 0;
  return hasAny ? o : null;
}

function foldGameIntoOverflow(overflow, g) {
  const o = overflow ? sanitizeOverflow(overflow) || emptyOverflow() : emptyOverflow();
  if (g.ts <= o.lastEvictedTs) return o;
  if (g.result === 'win') {
    o.wins += 1;
    o.byLevel[g.level].wins += 1;
    if (g.moves > 0) o.byLevel[g.level].fastestWinMoves = minPositive(o.byLevel[g.level].fastestWinMoves, g.moves);
  } else if (g.result === 'loss') {
    o.losses += 1;
    o.byLevel[g.level].losses += 1;
  } else if (g.result === 'resign') {
    o.resigns += 1;
    o.byLevel[g.level].resigns += 1;
  } else {
    o.draws += 1;
    o.byLevel[g.level].draws += 1;
  }
  o.totalMoves += g.moves;
  o.totalCaptures += g.captures;
  o.totalBlunders += g.blunders;
  o.totalHints += g.hintsUsed;
  o.totalUndos += g.undosUsed;
  o.totalTimeSec += g.durationSec;
  o.lastEvictedTs = Math.max(o.lastEvictedTs, g.ts);
  return o;
}

function mergeOverflow(a, b) {
  const oa = sanitizeOverflow(a);
  const ob = sanitizeOverflow(b);
  if (!oa && !ob) return null;
  if (!oa) return ob;
  if (!ob) return oa;
  const out = emptyOverflow();
  for (const k of ['wins', 'losses', 'draws', 'resigns', 'bestStreak', 'totalMoves', 'totalCaptures', 'totalBlunders', 'totalHints', 'totalUndos', 'totalTimeSec']) {
    out[k] = Math.max(oa[k], ob[k]);
  }
  out.lastEvictedTs = Math.max(oa.lastEvictedTs, ob.lastEvictedTs);
  for (const d of DIFFICULTY_LEVELS) {
    out.byLevel[d.level] = {
      wins: Math.max(oa.byLevel[d.level].wins, ob.byLevel[d.level].wins),
      losses: Math.max(oa.byLevel[d.level].losses, ob.byLevel[d.level].losses),
      draws: Math.max(oa.byLevel[d.level].draws, ob.byLevel[d.level].draws),
      resigns: Math.max(oa.byLevel[d.level].resigns, ob.byLevel[d.level].resigns),
      fastestWinMoves: minPositive(oa.byLevel[d.level].fastestWinMoves, ob.byLevel[d.level].fastestWinMoves),
    };
  }
  return out;
}

export function createEmptyStats(resetAt = 0) {
  return {
    resetAt: posInt(resetAt, 9e15),
    overflow: null,
    totals: {
      wins: 0,
      losses: 0,
      draws: 0,
      resigns: 0,
      currentStreak: 0,
      bestStreak: 0,
      totalMoves: 0,
      totalCaptures: 0,
      totalBlunders: 0,
      totalHints: 0,
      totalUndos: 0,
      totalTimeSec: 0,
      pvpGames: 0,
    },
    byLevel: emptyByLevel(),
    games: [],
    online: createEmptyOnline(),
  };
}

function recomputeStats(games, resetAt, pvpGames, overflow, online = null) {
  const sorted = [...games].sort((a, b) => (b.ts - a.ts) || b.id.localeCompare(a.id));
  let ov = sanitizeOverflow(overflow);
  while (sorted.length > MAX_RECENT_GAMES) {
    const oldest = sorted.pop();
    ov = foldGameIntoOverflow(ov, oldest);
  }

  const out = createEmptyStats(resetAt);
  out.overflow = ov;
  out.totals.pvpGames = posInt(pvpGames);
  out.online = sanitizeOnline(online, resetAt);
  if (ov) {
    out.totals.wins = ov.wins;
    out.totals.losses = ov.losses;
    out.totals.draws = ov.draws;
    out.totals.resigns = ov.resigns;
    out.totals.bestStreak = ov.bestStreak;
    out.totals.totalMoves = ov.totalMoves;
    out.totals.totalCaptures = ov.totalCaptures;
    out.totals.totalBlunders = ov.totalBlunders;
    out.totals.totalHints = ov.totalHints;
    out.totals.totalUndos = ov.totalUndos;
    out.totals.totalTimeSec = ov.totalTimeSec;
    out.byLevel = sanitizeByLevel(ov.byLevel);
  }

  // Walk oldest -> newest to compute currentStreak and bestStreak deterministically
  let streak = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const g = sorted[i];
    if (g.result === 'win') {
      out.totals.wins += 1;
      streak += 1;
      if (streak > out.totals.bestStreak) out.totals.bestStreak = streak;
      out.byLevel[g.level].wins += 1;
      if (g.moves > 0) {
        out.byLevel[g.level].fastestWinMoves = minPositive(out.byLevel[g.level].fastestWinMoves, g.moves);
      }
    } else if (g.result === 'loss') {
      out.totals.losses += 1;
      streak = 0;
      out.byLevel[g.level].losses += 1;
    } else if (g.result === 'resign') {
      out.totals.resigns += 1;
      streak = 0;
      out.byLevel[g.level].resigns += 1;
    } else {
      out.totals.draws += 1;
      streak = 0;
      out.byLevel[g.level].draws += 1;
    }
    out.totals.totalMoves += g.moves;
    out.totals.totalCaptures += g.captures;
    out.totals.totalBlunders += g.blunders;
    out.totals.totalHints += g.hintsUsed;
    out.totals.totalUndos += g.undosUsed;
    out.totals.totalTimeSec += g.durationSec;
  }
  out.totals.currentStreak = streak;
  out.games = sorted;
  return out;
}

export function evictOldestGame(stats) {
  const s = sanitizeStats(stats);
  if (s.games.length > 0) {
    const copy = s.games.slice();
    const oldest = copy.pop();
    const ov = foldGameIntoOverflow(s.overflow, oldest);
    ov.bestStreak = Math.max(ov.bestStreak, s.totals.bestStreak);
    return recomputeStats(copy, s.resetAt, s.totals.pvpGames, ov, s.online);
  }
  if (s.online && s.online.games.length > 0) {
    const nextOnline = { ...s.online, games: s.online.games.slice(0, -1) };
    return recomputeStats(s.games, s.resetAt, s.totals.pvpGames, s.overflow, nextOnline);
  }
  return s;
}

export function sanitizeStats(raw) {
  const base = createEmptyStats();
  if (!raw || typeof raw !== 'object') return base;

  const t = raw.totals && typeof raw.totals === 'object' ? raw.totals : {};
  const resetAt = posInt(raw.resetAt, 9e15);
  const overflow = sanitizeOverflow(raw.overflow);
  const games = [];

  if (Array.isArray(raw.games)) {
    const validResults = new Set(['win', 'loss', 'draw', 'resign']);
    const validReasons = new Set(['checkmate', 'stalemate', 'repetition', 'insufficient', 'fifty', 'draw', 'resign']);
    const seen = new Set();
    for (const g of raw.games.slice(0, MAX_RECENT_GAMES * 2)) {
      if (!g || typeof g !== 'object' || !validResults.has(g.result)) continue;
      const ts = posInt(g.ts, 9e15) || Date.now();
      const lvl = Math.min(DIFFICULTY_LEVELS.length, Math.max(1, posInt(g.level, 20) || 1));
      const moves = posInt(g.moves, 999);
      const id = typeof g.id === 'string' && g.id.trim()
        ? g.id.trim().slice(0, 40)
        : `legacy-${ts}-${lvl}-${moves}-${g.result}`;
      if (seen.has(id)) continue;
      seen.add(id);
      games.push({
        id,
        ts,
        result: g.result,
        reason: validReasons.has(g.reason) ? g.reason : (g.result === 'resign' ? 'resign' : 'draw'),
        level: lvl,
        playerColor: g.playerColor === 'b' ? 'b' : 'w',
        moves,
        captures: posInt(g.captures, 16),
        blunders: posInt(g.blunders, 999),
        hintsUsed: posInt(g.hintsUsed, 999),
        undosUsed: posInt(g.undosUsed, 999),
        opening: typeof g.opening === 'string' && g.opening ? g.opening.slice(0, 80) : null,
        themeId: typeof g.themeId === 'string' ? g.themeId.slice(0, 40) : 'harry-potter',
        device: sanitizeDeviceLabel(g.device) || null,
        durationSec: posInt(g.durationSec, 86400),
      });
    }
  }

  // Recompute deterministically from games + overflow; preserve legacy aggregate totals if games was truncated before overflow existed
  const online = sanitizeOnline(raw.online, resetAt);
  const computed = recomputeStats(games, resetAt, posInt(t.pvpGames), overflow, online);
  const rawTotal = posInt(t.wins) + posInt(t.losses) + posInt(t.draws) + posInt(t.resigns);
  const compTotal = computed.totals.wins + computed.totals.losses + computed.totals.draws + computed.totals.resigns;
  if (!overflow && rawTotal > compTotal) {
    for (const k of Object.keys(base.totals)) {
      computed.totals[k] = posInt(t[k]);
    }
    if (computed.totals.bestStreak < computed.totals.currentStreak) {
      computed.totals.bestStreak = computed.totals.currentStreak;
    }
    computed.byLevel = sanitizeByLevel(raw.byLevel);
  }
  return computed;
}

export function recordGame(stats, entry) {
  const s = sanitizeStats(stats);
  if (entry.isPvP) {
    s.totals.pvpGames += 1;
    return s;
  }
  const ts = posInt(entry.ts, 9e15) || Date.now();
  const lvl = Math.min(DIFFICULTY_LEVELS.length, Math.max(1, posInt(entry.level, 20) || 1));
  const result = ['win', 'loss', 'draw', 'resign'].includes(entry.result) ? entry.result : 'draw';
  const game = {
    id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim().slice(0, 40) : makeGameId(ts),
    ts,
    result,
    reason: entry.reason || (result === 'resign' ? 'resign' : 'draw'),
    level: lvl,
    playerColor: entry.playerColor === 'b' ? 'b' : 'w',
    moves: posInt(entry.moves, 999),
    captures: posInt(entry.captures, 16),
    blunders: posInt(entry.blunders, 999),
    hintsUsed: posInt(entry.hintsUsed, 999),
    undosUsed: posInt(entry.undosUsed, 999),
    opening: typeof entry.opening === 'string' && entry.opening ? entry.opening.slice(0, 80) : null,
    themeId: entry.themeId || 'harry-potter',
    device: sanitizeDeviceLabel(entry.device) || detectDeviceLabel(),
    durationSec: posInt(entry.durationSec, 86400),
  };
  return recomputeStats([game, ...s.games], s.resetAt, s.totals.pvpGames, s.overflow, s.online);
}

/**
 * Records a completed online family match into the isolated `stats.online` bucket
 * without altering solo AI win-rate, level progression, or streaks.
 */
export function recordOnlineGame(stats, entry) {
  const s = sanitizeStats(stats);
  const ts = posInt(entry.ts, 9e15) || Date.now();
  const result = ['win', 'loss', 'draw', 'resign'].includes(entry.result) ? entry.result : 'draw';
  const id = typeof entry.id === 'string' && entry.id.trim()
    ? entry.id.trim().slice(0, 48)
    : `online-${makeGameId(ts)}`;
  if (s.online.games.some((g) => g.id === id)) return s;

  const game = {
    id,
    ts,
    opponent: sanitizePlayerName(entry.opponent, 'Adversário'),
    result,
    reason: entry.reason || (result === 'resign' ? 'resign' : 'draw'),
    playerColor: entry.playerColor === 'b' ? 'b' : 'w',
    moves: posInt(entry.moves, 999),
    themeId: typeof entry.themeId === 'string' ? entry.themeId.slice(0, 40) : 'faroeste',
    durationSec: posInt(entry.durationSec, 86400),
  };
  const nextOnline = {
    wins: s.online.wins + (result === 'win' ? 1 : 0),
    losses: s.online.losses + (result === 'loss' ? 1 : 0),
    draws: s.online.draws + (result === 'draw' ? 1 : 0),
    resigns: s.online.resigns + (result === 'resign' ? 1 : 0),
    games: [game, ...s.online.games].slice(0, MAX_ONLINE_GAMES),
  };
  return recomputeStats(s.games, s.resetAt, s.totals.pvpGames, s.overflow, nextOnline);
}

/**
 * Merges local and remote stats deterministically without double-counting games,
 * respecting the newest resetAt so cleared stats never come back as zombies.
 */
export function mergeStats(localRaw, remoteRaw) {
  const a = sanitizeStats(localRaw);
  const b = sanitizeStats(remoteRaw);
  const resetAt = Math.max(a.resetAt, b.resetAt);

  const map = new Map();
  for (const g of [...a.games, ...b.games]) {
    if (g.ts <= resetAt) continue;
    const prev = map.get(g.id);
    if (!prev || (!prev.device && g.device)) map.set(g.id, g);
  }

  const aKept = a.resetAt >= resetAt;
  const bKept = b.resetAt >= resetAt;
  const ov = mergeOverflow(aKept ? a.overflow : null, bKept ? b.overflow : null);
  const pvp = Math.max(aKept ? a.totals.pvpGames : 0, bKept ? b.totals.pvpGames : 0);
  const online = mergeOnline(aKept ? a.online : null, bKept ? b.online : null, resetAt);

  return recomputeStats(Array.from(map.values()), resetAt, pvp, ov, online);
}

function extractPgnMoves(pgn) {
  if (typeof pgn !== 'string') return [];
  return pgn
    .replace(/^\[.*\]$/gm, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\b\d+\.+/g, ' ')
    .replace(/\b(1-0|0-1|1\/2-1\/2)\b/g, ' ')
    .replace(/\*/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Picks the winning savedGame across two devices.
 * Uses a per-game monotonic `rev` counter (incremented on every move AND every undo)
 * so clock skew cannot roll back moves while undos are NEVER overwritten by stale longer PGNs.
 */
export function mergeSavedGame(localGame, localAt, remoteGame, remoteAt) {
  const lAt = posInt(localAt, 9e15);
  const rAt = posInt(remoteAt, 9e15);
  if (localGame?.pgn && remoteGame?.pgn && localGame.gameMode === remoteGame.gameMode) {
    if (localGame.gameId && remoteGame.gameId && localGame.gameId === remoteGame.gameId) {
      const lRev = posInt(localGame.rev);
      const rRev = posInt(remoteGame.rev);
      if (lRev !== rRev) {
        return lRev > rRev
          ? { savedGame: localGame, savedGameUpdatedAt: Math.max(lAt, rAt) }
          : { savedGame: remoteGame, savedGameUpdatedAt: Math.max(lAt, rAt) };
      }
    } else {
      const lm = extractPgnMoves(localGame.pgn);
      const rm = extractPgnMoves(remoteGame.pgn);
      const minLen = Math.min(lm.length, rm.length);
      let samePrefix = minLen > 0;
      for (let i = 0; i < minLen; i++) {
        if (lm[i] !== rm[i]) { samePrefix = false; break; }
      }
      if (samePrefix && lm.length !== rm.length) {
        const lUndos = posInt(localGame.matchStats?.undosUsed);
        const rUndos = posInt(remoteGame.matchStats?.undosUsed);
        // If the shorter PGN has strictly more undos, it is a newer undo — never revert it!
        if (lm.length < rm.length && lUndos > rUndos) {
          return { savedGame: localGame, savedGameUpdatedAt: Math.max(lAt, rAt) };
        }
        if (rm.length < lm.length && rUndos > lUndos) {
          return { savedGame: remoteGame, savedGameUpdatedAt: Math.max(lAt, rAt) };
        }
        return lm.length > rm.length
          ? { savedGame: localGame, savedGameUpdatedAt: Math.max(lAt, rAt) }
          : { savedGame: remoteGame, savedGameUpdatedAt: Math.max(lAt, rAt) };
      }
    }
  }
  if (rAt > lAt) return { savedGame: remoteGame || null, savedGameUpdatedAt: rAt };
  return { savedGame: localGame || null, savedGameUpdatedAt: lAt };
}

export function getDerivedMetrics(stats, completedLessons = []) {
  const s = sanitizeStats(stats);
  const t = s.totals;
  const totalGames = t.wins + t.losses + t.draws + t.resigns;
  const div = Math.max(1, totalGames);

  let highestLevelWon = 0;
  let fastestWinMoves = null;
  for (const d of DIFFICULTY_LEVELS) {
    const row = s.byLevel[d.level];
    if (row.wins > 0) highestLevelWon = Math.max(highestLevelWon, d.level);
    if (row.fastestWinMoves && (!fastestWinMoves || row.fastestWinMoves < fastestWinMoves)) {
      fastestWinMoves = row.fastestWinMoves;
    }
  }

  const openingCounts = new Map();
  const deviceMap = new Map();
  const white = { wins: 0, total: 0 };
  const black = { wins: 0, total: 0 };
  for (const g of s.games) {
    if (g.opening) openingCounts.set(g.opening, (openingCounts.get(g.opening) || 0) + 1);
    const side = g.playerColor === 'b' ? black : white;
    side.total += 1;
    if (g.result === 'win') side.wins += 1;

    const devName = g.device || 'Anterior / sem tag';
    let dev = deviceMap.get(devName);
    if (!dev) { dev = { device: devName, wins: 0, losses: 0, draws: 0, resigns: 0, total: 0 }; deviceMap.set(devName, dev); }
    dev.total += 1;
    if (g.result === 'win') dev.wins += 1;
    else if (g.result === 'loss') dev.losses += 1;
    else if (g.result === 'resign') dev.resigns += 1;
    else dev.draws += 1;
  }
  const byDevice = Array.from(deviceMap.values()).sort((a, b) => b.total - a.total || a.device.localeCompare(b.device));

  let topOpening = null;
  let topCount = 0;
  for (const [name, cnt] of openingCounts.entries()) {
    if (cnt > topCount) { topOpening = name; topCount = cnt; }
  }

  return {
    totalGames,
    winRate: totalGames ? Math.round((t.wins / totalGames) * 100) : 0,
    avgMoves: totalGames ? t.totalMoves / div : 0,
    avgCaptures: totalGames ? t.totalCaptures / div : 0,
    avgBlunders: totalGames ? t.totalBlunders / div : 0,
    avgHints: totalGames ? t.totalHints / div : 0,
    avgUndos: totalGames ? t.totalUndos / div : 0,
    avgDurationSec: totalGames ? Math.round(t.totalTimeSec / div) : 0,
    highestLevelWon,
    fastestWinMoves,
    topOpening: topOpening ? { name: topOpening, count: topCount } : null,
    white,
    black,
    byDevice,
    lessonsDone: Array.isArray(completedLessons) ? completedLessons.length : 0,
    lessonsTotal: LESSONS.length,
  };
}

export function generateStatsTips(stats, completedLessons = [], currentLevel = 2, coachMode = 'on') {
  const s = sanitizeStats(stats);
  const m = getDerivedMetrics(s, completedLessons);
  const tips = [];

  if (m.totalGames === 0) {
    tips.push({
      tone: 'accent',
      title: 'Comece sua primeira partida',
      body: 'Assim que você concluir uma partida contra o computador, este painel vai registrar vitórias por nível, precisão, aberturas favoritas e dicas personalizadas.',
    });
    if (m.lessonsDone < m.lessonsTotal) {
      tips.push({
        tone: 'info',
        title: `Explore as lições rápidas (${m.lessonsDone}/${m.lessonsTotal})`,
        body: 'Clique em “Aprender” no topo para treinar táticas como Garfo, Cravada e Mate do Corredor direto no tabuleiro 3D.',
      });
    }
    return tips;
  }

  const curRow = s.byLevel[currentLevel] || { wins: 0, losses: 0, draws: 0, resigns: 0 };
  const curTotal = curRow.wins + curRow.losses + curRow.draws + curRow.resigns;
  const curMeta = DIFFICULTY_LEVELS.find((d) => d.level === currentLevel);
  const nextMeta = DIFFICULTY_LEVELS.find((d) => d.level === currentLevel + 1);
  const prevMeta = DIFFICULTY_LEVELS.find((d) => d.level === currentLevel - 1);
  const recentSameLvl = s.games.filter((g) => g.level === currentLevel).slice(0, 3);

  if (curTotal >= 3 && curRow.wins / curTotal >= 0.7 && nextMeta) {
    tips.push({
      tone: 'success',
      title: `Pronto para o Nível ${nextMeta.level} (${nextMeta.name})!`,
      body: `Você venceu ${curRow.wins} de ${curTotal} partidas no Nível ${currentLevel} (${Math.round((curRow.wins / curTotal) * 100)}%). Experimente subir um degrau nas Configurações.`,
    });
  } else if (recentSameLvl.length === 3 && recentSameLvl.every((g) => g.result === 'loss' || g.result === 'resign') && prevMeta) {
    tips.push({
      tone: 'warning',
      title: `Que tal aquecer no Nível ${prevMeta.level} (${prevMeta.name})?`,
      body: `Foram 3 partidas seguidas sem vitória no Nível ${currentLevel} (${curMeta?.name || ''}). Voltar um nível por algumas partidas ajuda a consolidar o ritmo.`,
    });
  } else if (s.totals.currentStreak >= 3) {
    tips.push({
      tone: 'success',
      title: `Ótima fase: ${s.totals.currentStreak} vitórias seguidas!`,
      body: 'Continue desenvolvendo cavalos e bispos antes da rainha e faça o roque cedo para manter a sequência.',
    });
  }

  if (s.totals.resigns >= 2 && s.totals.resigns / m.totalGames >= 0.35) {
    tips.push({
      tone: 'info',
      title: 'Tente levar mais partidas até o fim',
      body: `Você desistiu de ${s.totals.resigns} de ${m.totalGames} partidas. Mesmo quando parece difícil, continuar jogando treina defesa e ajuda a virar jogos!`,
    });
  }

  if (m.avgBlunders >= 1.8) {
    tips.push({
      tone: 'warning',
      title: 'Atenção a peças sem proteção',
      body: `Sua média atual é de ${m.avgBlunders.toFixed(1).replace('.', ',')} peças deixadas desprotegidas por partida. Antes de confirmar o lance, pergunte: “alguma peça inimiga ataca essa casa?”.`,
    });
  } else if (m.totalGames >= 3 && m.avgBlunders <= 0.6) {
    tips.push({
      tone: 'success',
      title: 'Excelente cuidado com suas peças!',
      body: `Você deixou apenas ${m.avgBlunders.toFixed(1).replace('.', ',')} peças desprotegidas por partida — ótima segurança tática.`,
    });
  }

  if (m.totalGames >= 3 && m.winRate >= 55 && m.avgHints <= 0.5 && coachMode === 'on') {
    tips.push({
      tone: 'accent',
      title: 'Pronto para jogar sem avisos automáticos',
      body: 'Você está vencendo quase sem pedir dicas. Em Configurações -> Instrutor, experimente “Só Dica” ou “Desligado” para um desafio mais livre.',
    });
  } else if (m.totalGames >= 3 && m.avgHints >= 3) {
    tips.push({
      tone: 'info',
      title: 'Tente prever o lance antes da Dica',
      body: `Você usou em média ${m.avgHints.toFixed(1).replace('.', ',')} dicas por partida. Escolher 1 ou 2 lances candidatos mentalmente antes de clicar acelera muito o aprendizado.`,
    });
  }

  if (m.lessonsDone < m.lessonsTotal) {
    tips.push({
      tone: 'info',
      title: `Continue as lições (${m.lessonsDone}/${m.lessonsTotal} concluídas)`,
      body: 'Concluir as lições restantes em “Aprender” ajuda a reconhecer golpes táticos automaticamente nas partidas.',
    });
  }

  if (m.white.total >= 3 && m.black.total >= 3) {
    const wrW = m.white.wins / m.white.total;
    const wrB = m.black.wins / m.black.total;
    if (wrW - wrB >= 0.3) {
      tips.push({
        tone: 'info',
        title: 'Treine um pouco mais de Pretas',
        body: `Seu aproveitamento de Brancas (${Math.round(wrW * 100)}%) está bem acima do de Pretas (${Math.round(wrB * 100)}%). De Pretas, foque primeiro em empatar o controle do centro e proteger o rei.`,
      });
    }
  } else if (m.totalGames >= 4 && m.black.total === 0) {
    tips.push({
      tone: 'info',
      title: 'Experimente jogar de Pretas',
      body: 'Todas as suas partidas recentes foram de Brancas. Alternar o lado em Configurações -> Modo de jogo ajuda a enxergar melhor as ameaças do adversário.',
    });
  }

  return tips.slice(0, 4);
}
