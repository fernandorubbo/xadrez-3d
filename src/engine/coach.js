import { Chess } from 'chess.js';
import { PIECE_NAMES_PT, PIECE_VALUES } from '../themes/index.js';

const CENTER = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

function seu(type) {
  return type === 'q' || type === 'r' ? `sua ${PIECE_NAMES_PT[type]}` : `seu ${PIECE_NAMES_PT[type]}`;
}

function aoSeu(type) {
  return type === 'q' || type === 'r' ? `à sua ${PIECE_NAMES_PT[type]}` : `ao seu ${PIECE_NAMES_PT[type]}`;
}

function other(color) {
  return color === 'w' ? 'b' : 'w';
}

function getAllAttackedSquares(chess, byColor) {
  const attacked = new Set();
  const files = 'abcdefgh';
  for (let r = 1; r <= 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = files[f] + r;
      if (chess.isAttacked(sq, byColor)) attacked.add(sq);
    }
  }
  return attacked;
}

function countAttackedHighValue(chess, fromSq, byColor) {
  // Temporarily query pieces of enemy color that are attacked by the piece at fromSq
  const enemy = other(byColor);
  const targets = [];
  const piece = chess.get(fromSq);
  if (!piece || piece.color !== byColor) return targets;

  // Use a flipped-turn FEN copy to enumerate pseudo/legal attacks from `fromSq`
  const parts = chess.fen().split(' ');
  parts[1] = byColor;
  parts[3] = '-';
  let copy;
  try {
    copy = new Chess(parts.join(' '));
  } catch {
    return targets;
  }
  const moves = copy.moves({ square: fromSq, verbose: true });
  for (const m of moves) {
    const t = chess.get(m.to);
    if (t && t.color === enemy && (PIECE_VALUES[t.type] >= 3 || t.type === 'k')) {
      targets.push({ sq: m.to, type: t.type, val: t.type === 'k' ? 10 : PIECE_VALUES[t.type] });
    }
  }
  return targets;
}

function detectPinOrSkewer(chess, fromSq, byColor) {
  const piece = chess.get(fromSq);
  if (!piece || !['b', 'r', 'q'].includes(piece.type)) return null;
  const enemy = other(byColor);
  const dirs = [];
  if (piece.type === 'b' || piece.type === 'q') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  if (piece.type === 'r' || piece.type === 'q') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);

  const f0 = fromSq.charCodeAt(0) - 97;
  const r0 = parseInt(fromSq[1], 10);

  for (const [df, dr] of dirs) {
    let first = null;
    for (let step = 1; step < 8; step++) {
      const f = f0 + df * step;
      const r = r0 + dr * step;
      if (f < 0 || f > 7 || r < 1 || r > 8) break;
      const sq = String.fromCharCode(97 + f) + r;
      const p = chess.get(sq);
      if (!p) continue;
      if (p.color === byColor) break;
      if (!first) {
        first = { sq, type: p.type, val: p.type === 'k' ? 10 : PIECE_VALUES[p.type] };
      } else {
        const second = { sq, type: p.type, val: p.type === 'k' ? 10 : PIECE_VALUES[p.type] };
        if (second.type === 'k' || (second.val >= 5 && second.val > first.val)) {
          return { kind: 'pin', front: first, back: second };
        }
        if (first.type === 'k' && second.val >= 3) {
          return { kind: 'skewer', front: first, back: second };
        }
        break;
      }
    }
  }
  return null;
}

export function findHangingPieces(chess, color) {
  const enemy = other(color);
  const board = chess.board();
  const hanging = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.color !== color || p.type === 'k' || p.type === 'p') continue;
      if (chess.isAttacked(p.square, enemy) && !chess.isAttacked(p.square, color)) {
        hanging.push({ sq: p.square, type: p.type, val: PIECE_VALUES[p.type] });
      }
    }
  }
  return hanging.sort((a, b) => b.val - a.val);
}

/**
 * Generates a clear, warm Portuguese explanation of WHY a candidate move is strong.
 */
export function explainMove(fen, moveObj, score = 0) {
  const before = new Chess(fen);
  const moverColor = before.turn();
  const enemy = other(moverColor);
  const wasInCheck = before.inCheck();
  const hangingBefore = findHangingPieces(before, moverColor);

  const after = new Chess(fen);
  const move = after.move({ from: moveObj.from, to: moveObj.to, promotion: moveObj.promotion || undefined });
  if (!move) {
    return { title: 'Dica', reasons: ['Tente este lance para melhorar sua posição.'], san: moveObj.san || '' };
  }

  const pieceName = PIECE_NAMES_PT[move.piece];
  const reasons = [];
  let tag = 'Lance recomendado';

  if (after.isCheckmate()) {
    return {
      title: `Xeque-Mate! (${pieceName} para ${move.to})`,
      tag: 'Mate',
      reasons: [`Este lance encerra a partida imediatamente — o Rei adversário não tem escapatória!`],
      san: move.san,
    };
  }

  if (wasInCheck) {
    reasons.push('Tira seu Rei do xeque com segurança.');
    tag = 'Defesa do Rei';
  }

  if (move.flags?.includes('k') || move.flags?.includes('q') || move.san?.startsWith('O-O')) {
    reasons.push('Faz o Roque: protege seu Rei atrás dos peões e traz a Torre para o jogo.');
    tag = 'Segurança';
  }

  if (move.promotion) {
    reasons.push(`Promove o Peão a ${PIECE_NAMES_PT[move.promotion]}, ganhando muito poder no tabuleiro!`);
    tag = 'Promoção';
  }

  if (move.captured) {
    const capName = PIECE_NAMES_PT[move.captured];
    const gain = PIECE_VALUES[move.captured];
    const defended = before.isAttacked(move.to, enemy);
    if (!defended) {
      reasons.push(`Captura ${capName} sem proteção em ${move.to} (+${gain} ponto${gain > 1 ? 's' : ''}).`);
      tag = 'Captura grátis';
    } else if (PIECE_VALUES[move.captured] > PIECE_VALUES[move.piece]) {
      reasons.push(`Troca vantajosa: ${seu(move.piece)} captura ${capName} em ${move.to}.`);
      tag = 'Troca vantajosa';
    } else {
      reasons.push(`Captura ${capName} em ${move.to} para simplificar ou abrir caminho.`);
    }
  }

  // Fork detection
  const targets = countAttackedHighValue(after, move.to, moverColor);
  if (targets.length >= 2) {
    const names = targets.slice(0, 2).map((t) => `${PIECE_NAMES_PT[t.type]} (${t.sq})`).join(' e ');
    reasons.push(`Garfo! Ataca ${names} ao mesmo tempo — o adversário só consegue salvar um.`);
    tag = 'Tática: Garfo';
  }

  // Pin / Skewer detection
  const lineTactic = detectPinOrSkewer(after, move.to, moverColor);
  if (lineTactic && lineTactic.kind === 'pin') {
    reasons.push(`Cravada! Prende ${PIECE_NAMES_PT[lineTactic.front.type]} (${lineTactic.front.sq}) na frente de ${PIECE_NAMES_PT[lineTactic.back.type]} (${lineTactic.back.sq}).`);
    tag = 'Tática: Cravada';
  } else if (lineTactic && lineTactic.kind === 'skewer') {
    reasons.push(`Espeto (Raio-X)! Dá xeque no Rei e ataca ${PIECE_NAMES_PT[lineTactic.back.type]} logo atrás em ${lineTactic.back.sq}.`);
    tag = 'Tática: Espeto';
  } else if (after.inCheck()) {
    reasons.push('Coloca o Rei adversário em xeque, forçando uma resposta imediata.');
    if (tag === 'Lance recomendado') tag = 'Xeque';
  }

  // Saved a hanging piece
  const saved = hangingBefore.find((h) => h.sq === move.from);
  if (saved) {
    reasons.push(`Salva ${seu(saved.type)} que estava sem proteção em ${move.from}.`);
    if (tag === 'Lance recomendado') tag = 'Defesa';
  } else {
    const hangingAfter = new Set(findHangingPieces(after, moverColor).map((h) => h.sq));
    const newlyProtected = hangingBefore.find((h) => !hangingAfter.has(h.sq));
    if (newlyProtected && !saved) {
      reasons.push(`Passa a defender ${seu(newlyProtected.type)} em ${newlyProtected.sq}.`);
      if (tag === 'Lance recomendado') tag = 'Defesa';
    }
  }

  // Center & development
  const startRank = moverColor === 'w' ? '1' : '8';
  if ((move.piece === 'n' || move.piece === 'b') && move.from[1] === startRank) {
    reasons.push(`Desenvolve o ${pieceName} para uma casa ativa no jogo.`);
    if (tag === 'Lance recomendado') tag = 'Desenvolvimento';
  }
  if (CENTER.has(move.to) && reasons.length < 2) {
    reasons.push(`Ajuda a dominar o centro do tabuleiro (${move.to}).`);
    if (tag === 'Lance recomendado') tag = 'Centro';
  } else if (EXTENDED_CENTER.has(move.to) && reasons.length === 0) {
    reasons.push(`Melhora o posicionamento de ${seu(move.piece)} próximo ao centro.`);
  }

  if (reasons.length === 0) {
    if (score > 200) reasons.push('Mantém a pressão e consolida sua vantagem na posição.');
    else if (score < -200) reasons.push('É a defesa mais resistente nesta posição difícil.');
    else reasons.push(`Organiza melhor ${seu(move.piece)} e prepara novas opções.`);
  }

  return {
    title: `${pieceName}: ${move.from} → ${move.to}`,
    tag,
    reasons: reasons.slice(0, 2),
    san: move.san,
  };
}

/**
 * Checks if the player's just-played move left a piece hanging or dropped huge material.
 */
export function evaluatePlayerBlunder(fenAfterPlayerMove, lastMove, playerColor) {
  const chess = new Chess(fenAfterPlayerMove);
  if (chess.isGameOver()) return null;

  const hanging = findHangingPieces(chess, playerColor);
  const movedHanging = hanging.find((h) => h.sq === lastMove.to);
  if (movedHanging) {
    return {
      severity: 'warning',
      title: `Cuidado: ${PIECE_NAMES_PT[movedHanging.type]} sem proteção!`,
      message: `Em ${movedHanging.sq}, ${seu(movedHanging.type)} pode ser capturado sem que você consiga recapturar. Quer desfazer e tentar outra casa?`,
    };
  }
  if (hanging.length > 0 && hanging[0].val >= 3) {
    const h = hanging[0];
    return {
      severity: 'info',
      title: `Atenção ${aoSeu(h.type)} em ${h.sq}`,
      message: `Ele está atacado e sem proteção no momento.`,
    };
  }
  return null;
}
