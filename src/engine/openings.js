// Common openings indexed by UCI move prefixes, with beginner-friendly Portuguese explanations
const OPENINGS = [
  { uci: 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5', name: 'Giuoco Piano (Italiana)', tip: 'Desenvolvimento clássico e harmonioso: busque fazer o roque cedo e apoiar o avanço d4.' },
  { uci: 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6', name: 'Defesa dos Dois Cavalos', tip: 'As Pretas contra-atacam o peão de e4 imediatamente; atenção ao ponto fraco f7.' },
  { uci: 'e2e4 e7e5 g1f3 b8c6 f1c4', name: 'Abertura Italiana', tip: 'O Bispo em c4 mira direto no ponto mais sensível do início da partida: f7.' },
  { uci: 'e2e4 e7e5 g1f3 b8c6 f1b5', name: 'Abertura Espanhola (Ruy López)', tip: 'Pressiona o Cavalo que defende e5, preparando um controle longo e sólido do centro.' },
  { uci: 'e2e4 e7e5 g1f3 b8c6 d2d4', name: 'Abertura Escocesa', tip: 'Abre o centro cedo para ativar Bispos e Rainha rapidamente.' },
  { uci: 'e2e4 e7e5 g1f3 g8f6', name: 'Defesa Petrov', tip: 'Defesa sólida onde as Pretas espelham o ataque em vez de defender passivamente.' },
  { uci: 'e2e4 e7e5 g1f3', name: 'Abertura do Cavalo do Rei', tip: 'Ótimo começo: desenvolve o Cavalo atacando o peão central inimigo.' },
  { uci: 'e2e4 e7e5 f1c4', name: 'Abertura do Bispo', tip: 'Coloca o Bispo na diagonal forte rapidamente, mantendo opções flexíveis.' },
  { uci: 'e2e4 c7c5 g1f3 d7d6 d2d4', name: 'Defesa Siciliana Aberta', tip: 'Uma das aberturas mais lutadoras: jogo assimétrico com boas chances para ambos.' },
  { uci: 'e2e4 c7c5', name: 'Defesa Siciliana', tip: 'As Pretas lutam pelo centro pelo flanco, evitando posições simétricas.' },
  { uci: 'e2e4 e7e6', name: 'Defesa Francesa', tip: 'Estrutura bem resistente; as Pretas preparam d5 para desafiar o centro.' },
  { uci: 'e2e4 c7c6', name: 'Defesa Caro-Kann', tip: 'Muito sólida: prepara d5 sem prender o Bispo de casas claras.' },
  { uci: 'e2e4 d7d5', name: 'Defesa Escandinava', tip: 'Desafia o peão de e4 já no primeiro lance para simplificar o centro.' },
  { uci: 'd2d4 d7d5 c2c4', name: 'Gambito da Dama', tip: 'Oferece temporariamente um peão lateral para dominar o centro do tabuleiro.' },
  { uci: 'd2d4 g8f6 c2c4 g7g6', name: 'Defesa Índia do Rei', tip: 'As Pretas cedem o centro no começo para depois contra-atacar com força.' },
  { uci: 'd2d4 d7d5 c1f4', name: 'Sistema Londres', tip: 'Abertura muito fácil de aprender: sólida, segura e com plano claro em quase toda partida.' },
  { uci: 'd2d4 d7d5', name: 'Jogo Fechado (Peão da Dama)', tip: 'Posição mais estratégica e calma; foco em espaço e coordenação das peças.' },
  { uci: 'c2c4', name: 'Abertura Inglesa', tip: 'Controla a casa central d5 a partir da lateral.' },
  { uci: 'g1f3', name: 'Abertura Réti', tip: 'Começo flexível que desenvolve uma peça antes de comprometer os peões.' },
].sort((a, b) => b.uci.length - a.uci.length);

export function detectOpening(uciHistory) {
  if (!uciHistory || uciHistory.length === 0) return null;
  const line = uciHistory.slice(0, 12).join(' ');
  for (const op of OPENINGS) {
    if (line === op.uci || line.startsWith(op.uci + ' ')) {
      return op;
    }
  }
  return null;
}
