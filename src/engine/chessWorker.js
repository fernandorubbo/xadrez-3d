import { Chess } from 'chess.js';

const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

// Classic PeSTO-inspired piece-square tables (from White's perspective, a8..h1)
const PST_P = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 27, 27, 10,  5,  5,
   0,  0,  0, 24, 24,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-22,-22, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const PST_N = [
 -50,-40,-30,-30,-30,-30,-40,-50,
 -40,-20,  0,  0,  0,  0,-20,-40,
 -30,  0, 10, 15, 15, 10,  0,-30,
 -30,  5, 15, 20, 20, 15,  5,-30,
 -30,  0, 15, 20, 20, 15,  0,-30,
 -30,  5, 10, 15, 15, 10,  5,-30,
 -40,-20,  0,  5,  5,  0,-20,-40,
 -50,-40,-30,-30,-30,-30,-40,-50,
];

const PST_B = [
 -20,-10,-10,-10,-10,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  5, 10, 10,  5,  0,-10,
 -10,  5,  5, 10, 10,  5,  5,-10,
 -10,  0, 10, 10, 10, 10,  0,-10,
 -10, 10, 10, 10, 10, 10, 10,-10,
 -10,  5,  0,  0,  0,  0,  5,-10,
 -20,-10,-10,-10,-10,-10,-10,-20,
];

const PST_R = [
   0,  0,  0,  0,  0,  0,  0,  0,
   5, 10, 10, 10, 10, 10, 10,  5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  0,  6,  6,  0,  0,  0,
];

const PST_Q = [
 -20,-10,-10, -5, -5,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  5,  5,  5,  5,  0,-10,
  -5,  0,  5,  5,  5,  5,  0, -5,
   0,  0,  5,  5,  5,  5,  0, -5,
 -10,  5,  5,  5,  5,  5,  0,-10,
 -10,  0,  5,  0,  0,  0,  0,-10,
 -20,-10,-10, -5, -5,-10,-10,-20,
];

const PST_K_MID = [
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -20,-30,-30,-40,-40,-30,-30,-20,
 -10,-20,-20,-20,-20,-20,-20,-10,
  20, 20,  0,  0,  0,  0, 20, 20,
  20, 30, 10,  0,  0, 10, 30, 20,
];

const PST_K_END = [
 -50,-40,-30,-20,-20,-30,-40,-50,
 -30,-20,-10,  0,  0,-10,-20,-30,
 -30,-10, 20, 30, 30, 20,-10,-30,
 -30,-10, 30, 40, 40, 30,-10,-30,
 -30,-10, 30, 40, 40, 30,-10,-30,
 -30,-10, 20, 30, 30, 20,-10,-30,
 -30,-30,  0,  0,  0,  0,-30,-30,
 -50,-30,-30,-30,-30,-30,-30,-50,
];

const PST = { p: PST_P, n: PST_N, b: PST_B, r: PST_R, q: PST_Q };

export const DIFFICULTY_PRESETS = {
  1: { name: 'Aprendiz', elo: '~450', depth: 1, timeMs: 120, noise: 240, blunderChance: 0.34, topPool: 7 },
  2: { name: 'Casual', elo: '~700', depth: 1, timeMs: 160, noise: 130, blunderChance: 0.16, topPool: 4 },
  3: { name: 'Clube', elo: '~1000', depth: 2, timeMs: 260, noise: 65, blunderChance: 0.06, topPool: 3 },
  4: { name: 'Estrategista', elo: '~1300', depth: 3, timeMs: 420, noise: 22, blunderChance: 0.015, topPool: 2 },
  5: { name: 'Mestre', elo: '~1650', depth: 3, timeMs: 750, noise: 6, blunderChance: 0, topPool: 1 },
  6: { name: 'Grão-Mestre', elo: '~1950', depth: 4, timeMs: 1400, noise: 0, blunderChance: 0, topPool: 1 },
};

function evaluate(chess) {
  const board = chess.board();
  let score = 0;
  let phase = 0;
  let wBishops = 0;
  let bBishops = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      if (sq.type === 'n' || sq.type === 'b') phase += 1;
      else if (sq.type === 'r') phase += 2;
      else if (sq.type === 'q') phase += 4;
    }
  }
  const endWeight = 1 - Math.min(1, phase / 24);

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const idx = sq.color === 'w' ? r * 8 + c : (7 - r) * 8 + c;
      let val = VAL[sq.type];
      if (sq.type === 'k') {
        val += PST_K_MID[idx] * (1 - endWeight) + PST_K_END[idx] * endWeight;
      } else {
        val += PST[sq.type][idx];
      }
      if (sq.type === 'b') {
        if (sq.color === 'w') wBishops++;
        else bBishops++;
      }
      score += sq.color === 'w' ? val : -val;
    }
  }
  if (wBishops >= 2) score += 28;
  if (bBishops >= 2) score -= 28;
  return chess.turn() === 'w' ? score : -score;
}

function orderMoves(moves) {
  return moves.sort((a, b) => {
    const scoreOf = (m) => {
      let s = 0;
      if (m.captured) s += 10 * VAL[m.captured] - VAL[m.piece];
      if (m.promotion) s += VAL[m.promotion];
      if (m.san && m.san.includes('+')) s += 45;
      if (m.san === 'O-O' || m.san === 'O-O-O') s += 35;
      return s;
    };
    return scoreOf(b) - scoreOf(a);
  });
}

let deadline = 0;
let aborted = false;
let nodes = 0;

function checkTime() {
  nodes++;
  if ((nodes & 255) === 0 && performance.now() > deadline) {
    aborted = true;
  }
}

function quiescence(chess, alpha, beta, qDepth) {
  checkTime();
  if (aborted) return 0;

  const standPat = evaluate(chess);
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  if (qDepth >= 4) return alpha;

  const captures = orderMoves(
    chess.moves({ verbose: true }).filter((m) => m.captured || m.promotion)
  );

  for (const m of captures) {
    chess.move(m);
    const score = -quiescence(chess, -beta, -alpha, qDepth + 1);
    chess.undo();
    if (aborted) return 0;
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(chess, depth, alpha, beta, ply) {
  checkTime();
  if (aborted) return 0;

  if (chess.isDraw()) return 0;
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) {
    return chess.inCheck() ? -30000 + ply : 0;
  }
  if (depth <= 0) {
    return quiescence(chess, alpha, beta, 0);
  }

  orderMoves(moves);
  for (const m of moves) {
    chess.move(m);
    const score = -negamax(chess, depth - 1, -beta, -alpha, ply + 1);
    chess.undo();
    if (aborted) return 0;
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function scoreRootMoves(fen, maxDepth, timeMs) {
  const chess = new Chess(fen);
  const moves = orderMoves(chess.moves({ verbose: true }));
  if (moves.length === 0) return [];
  if (moves.length === 1) return [{ move: moves[0], score: 0 }];

  deadline = performance.now() + timeMs;
  aborted = false;
  nodes = 0;

  let bestScored = moves.map((move) => ({ move, score: 0 }));

  for (let d = 1; d <= maxDepth; d++) {
    const current = [];
    let alpha = -40000;
    const beta = 40000;

    for (const entry of bestScored) {
      chess.move(entry.move);
      const score = -negamax(chess, d - 1, -beta, -alpha, 1);
      chess.undo();
      if (aborted) break;
      current.push({ move: entry.move, score });
      if (score > alpha && d >= 3) {
        // Keep a wide window for top candidates so MultiPV stays accurate for coaching
        alpha = Math.max(alpha, score - 600);
      }
    }

    if (!aborted && current.length === bestScored.length) {
      current.sort((a, b) => b.score - a.score);
      bestScored = current;
      if (Math.abs(bestScored[0].score) > 29000) break;
    } else {
      break;
    }
  }
  return bestScored;
}

function pickMoveForLevel(fen, level) {
  const preset = DIFFICULTY_PRESETS[level] || DIFFICULTY_PRESETS[3];
  const scored = scoreRootMoves(fen, preset.depth, preset.timeMs);
  if (scored.length === 0) return null;
  if (scored.length === 1) return scored[0];

  // Occasional natural human-like mistake on low levels (never blindly illegal)
  if (Math.random() < preset.blunderChance && scored.length > 3) {
    const safeCap = Math.min(scored.length - 1, preset.topPool + 4);
    const minIdx = Math.min(2, safeCap);
    const pick = minIdx + Math.floor(Math.random() * (safeCap - minIdx + 1));
    return scored[pick];
  }

  // Slight Gaussian-like noise among top candidate moves
  const pool = scored.slice(0, Math.min(scored.length, preset.topPool));
  let chosen = pool[0];
  let bestNoisy = -Infinity;
  for (const item of pool) {
    const jitter = (Math.random() + Math.random() - 1) * preset.noise;
    const v = item.score + jitter;
    if (v > bestNoisy) {
      bestNoisy = v;
      chosen = item;
    }
  }
  return chosen;
}

self.onmessage = (event) => {
  const { id, type, fen, level, topN = 3, depth = 3, timeMs = 550 } = event.data;
  try {
    if (type === 'bestMove') {
      const res = pickMoveForLevel(fen, level);
      self.postMessage({
        id,
        ok: true,
        move: res ? { from: res.move.from, to: res.move.to, promotion: res.move.promotion, san: res.move.san } : null,
        score: res ? res.score : 0,
      });
    } else if (type === 'analyze') {
      const scored = scoreRootMoves(fen, depth, timeMs);
      self.postMessage({
        id,
        ok: true,
        candidates: scored.slice(0, topN).map((s) => ({
          from: s.move.from,
          to: s.move.to,
          promotion: s.move.promotion,
          san: s.move.san,
          score: Math.round(s.score),
        })),
        bestScore: scored[0] ? Math.round(scored[0].score) : 0,
      });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err?.message || err) });
  }
};
