import { DIFFICULTY_LEVELS } from './aiClient.js';
import { LESSONS } from './lessons.js';

const MAX_RECENT_GAMES = 100;

export function createEmptyStats() {
  const byLevel = {};
  for (const d of DIFFICULTY_LEVELS) {
    byLevel[d.level] = { wins: 0, losses: 0, draws: 0, fastestWinMoves: null };
  }
  return {
    totals: {
      wins: 0,
      losses: 0,
      draws: 0,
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
    byLevel,
    games: [],
  };
}

function posInt(v, max = 1e7) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0;
}

export function sanitizeStats(raw) {
  const base = createEmptyStats();
  if (!raw || typeof raw !== 'object') return base;

  const t = raw.totals && typeof raw.totals === 'object' ? raw.totals : {};
  for (const k of Object.keys(base.totals)) {
    base.totals[k] = posInt(t[k]);
  }
  if (base.totals.bestStreak < base.totals.currentStreak) {
    base.totals.bestStreak = base.totals.currentStreak;
  }

  const bl = raw.byLevel && typeof raw.byLevel === 'object' ? raw.byLevel : {};
  for (const d of DIFFICULTY_LEVELS) {
    const src = bl[d.level] || bl[String(d.level)];
    if (!src || typeof src !== 'object') continue;
    const fw = posInt(src.fastestWinMoves, 999);
    base.byLevel[d.level] = {
      wins: posInt(src.wins),
      losses: posInt(src.losses),
      draws: posInt(src.draws),
      fastestWinMoves: fw > 0 ? fw : null,
    };
  }

  if (Array.isArray(raw.games)) {
    const validResults = new Set(['win', 'loss', 'draw']);
    const validReasons = new Set(['checkmate', 'stalemate', 'repetition', 'insufficient', 'fifty', 'draw']);
    for (const g of raw.games.slice(0, MAX_RECENT_GAMES)) {
      if (!g || typeof g !== 'object') continue;
      if (!validResults.has(g.result)) continue;
      const lvl = Math.min(DIFFICULTY_LEVELS.length, Math.max(1, posInt(g.level, 20) || 1));
      base.games.push({
        ts: posInt(g.ts, 9e15) || Date.now(),
        result: g.result,
        reason: validReasons.has(g.reason) ? g.reason : 'draw',
        level: lvl,
        playerColor: g.playerColor === 'b' ? 'b' : 'w',
        moves: posInt(g.moves, 999),
        captures: posInt(g.captures, 16),
        blunders: posInt(g.blunders, 999),
        hintsUsed: posInt(g.hintsUsed, 999),
        undosUsed: posInt(g.undosUsed, 999),
        opening: typeof g.opening === 'string' && g.opening ? g.opening.slice(0, 80) : null,
        themeId: typeof g.themeId === 'string' ? g.themeId.slice(0, 40) : 'harry-potter',
        durationSec: posInt(g.durationSec, 86400),
      });
    }
  }
  return base;
}

export function recordGame(stats, entry) {
  const s = sanitizeStats(stats);
  if (entry.isPvP) {
    s.totals.pvpGames += 1;
    return s;
  }
  const lvl = Math.min(DIFFICULTY_LEVELS.length, Math.max(1, posInt(entry.level, 20) || 1));
  const moves = posInt(entry.moves, 999);
  const captures = posInt(entry.captures, 16);
  const blunders = posInt(entry.blunders, 999);
  const hintsUsed = posInt(entry.hintsUsed, 999);
  const undosUsed = posInt(entry.undosUsed, 999);
  const durationSec = posInt(entry.durationSec, 86400);

  if (entry.result === 'win') {
    s.totals.wins += 1;
    s.totals.currentStreak += 1;
    if (s.totals.currentStreak > s.totals.bestStreak) s.totals.bestStreak = s.totals.currentStreak;
    s.byLevel[lvl].wins += 1;
    if (moves > 0 && (!s.byLevel[lvl].fastestWinMoves || moves < s.byLevel[lvl].fastestWinMoves)) {
      s.byLevel[lvl].fastestWinMoves = moves;
    }
  } else if (entry.result === 'loss') {
    s.totals.losses += 1;
    s.totals.currentStreak = 0;
    s.byLevel[lvl].losses += 1;
  } else {
    s.totals.draws += 1;
    s.totals.currentStreak = 0;
    s.byLevel[lvl].draws += 1;
  }

  s.totals.totalMoves += moves;
  s.totals.totalCaptures += captures;
  s.totals.totalBlunders += blunders;
  s.totals.totalHints += hintsUsed;
  s.totals.totalUndos += undosUsed;
  s.totals.totalTimeSec += durationSec;

  s.games.unshift({
    ts: Date.now(),
    result: entry.result,
    reason: entry.reason || 'draw',
    level: lvl,
    playerColor: entry.playerColor === 'b' ? 'b' : 'w',
    moves,
    captures,
    blunders,
    hintsUsed,
    undosUsed,
    opening: typeof entry.opening === 'string' && entry.opening ? entry.opening.slice(0, 80) : null,
    themeId: entry.themeId || 'harry-potter',
    durationSec,
  });
  if (s.games.length > MAX_RECENT_GAMES) s.games.length = MAX_RECENT_GAMES;
  return s;
}

export function getDerivedMetrics(stats, completedLessons = []) {
  const s = sanitizeStats(stats);
  const t = s.totals;
  const totalGames = t.wins + t.losses + t.draws;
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
  const white = { wins: 0, total: 0 };
  const black = { wins: 0, total: 0 };
  for (const g of s.games) {
    if (g.opening) openingCounts.set(g.opening, (openingCounts.get(g.opening) || 0) + 1);
    const side = g.playerColor === 'b' ? black : white;
    side.total += 1;
    if (g.result === 'win') side.wins += 1;
  }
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

  // 1. Level progression / comfort tip
  const curRow = s.byLevel[currentLevel] || { wins: 0, losses: 0, draws: 0 };
  const curTotal = curRow.wins + curRow.losses + curRow.draws;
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
  } else if (recentSameLvl.length === 3 && recentSameLvl.every((g) => g.result === 'loss') && prevMeta) {
    tips.push({
      tone: 'warning',
      title: `Que tal aquecer no Nível ${prevMeta.level} (${prevMeta.name})?`,
      body: `Foram 3 derrotas seguidas no Nível ${currentLevel} (${curMeta?.name || ''}). Voltar um nível por algumas partidas ajuda a consolidar o ritmo.`,
    });
  } else if (s.totals.currentStreak >= 3) {
    tips.push({
      tone: 'success',
      title: `Ótima fase: ${s.totals.currentStreak} vitórias seguidas!`,
      body: 'Continue desenvolvendo cavalos e bispos antes da rainha e faça o roque cedo para manter a sequência.',
    });
  }

  // 2. Hanging pieces / blunder rate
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

  // 3. Hints / coach independence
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

  // 4. Lessons progress
  if (m.lessonsDone < m.lessonsTotal) {
    tips.push({
      tone: 'info',
      title: `Continue as lições (${m.lessonsDone}/${m.lessonsTotal} concluídas)`,
      body: 'Concluir as lições restantes em “Aprender” ajuda a reconhecer golpes táticos automaticamente nas partidas.',
    });
  }

  // 5. Color balance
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
