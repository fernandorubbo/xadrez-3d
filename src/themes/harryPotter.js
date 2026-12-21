export const PIECE_ORDER = ['k', 'q', 'b', 'n', 'r', 'p'];

export const PIECE_GLYPHS = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

export const PIECE_NAMES_PT = {
  k: 'Rei',
  q: 'Rainha',
  r: 'Torre',
  b: 'Bispo',
  n: 'Cavalo',
  p: 'Peão',
};

export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const PIECE_HEIGHTS = {
  k: 1.86,
  q: 1.66,
  b: 1.44,
  n: 1.38,
  r: 1.26,
  p: 0.96,
};

export const harryPotterTheme = {
  id: 'harry-potter',
  name: 'Harry Potter',
  subtitle: 'Xadrez de Bruxo',
  description: 'A câmara gótica iluminada por tochas e velas flutuantes: estátuas encantadas de alabastro e ouro contra basalto e prata esmeralda.',
  boardPreview: './themes/harry-potter/board-and-environment.jpg',
  actionPreviews: [
    {
      title: 'Ataque Físico: Cavalo × Peão',
      src: './themes/harry-potter/action-capture-melee.jpg',
    },
    {
      title: 'Ataque Mágico: Rainha × Bispo',
      src: './themes/harry-potter/action-capture-magic.jpg',
    },
  ],
  ui: {
    accent: '#d8a956',
    accentSoft: 'rgba(216, 169, 86, 0.22)',
    accentDark: '#2ee59d',
    surface: 'rgba(18, 17, 22, 0.80)',
    surfaceSolid: '#15141a',
    border: 'rgba(216, 169, 86, 0.24)',
    text: '#f4efe4',
    muted: '#b9b09f',
    bgGlow: 'radial-gradient(circle at 50% 0%, rgba(216,169,86,0.16), transparent 60%)',
  },
  factions: {
    w: {
      name: 'Ordem de Hogwarts',
      shortName: 'Brancas',
      palette: {
        primary: 0xe6decb,
        secondary: 0xd4c8ae,
        metal: 0xc29a49,
        accent: 0xffb347,
        emissive: 0xff9d2e,
        debris: 0xdcd2bc,
        pedestal: 0xd9cfb9,
        ring: 0xc29a49,
      },
      roughness: 0.42,
      metalness: 0.08,
      textureStyle: 'alabaster',
      vfxColor: 0xffbd59,
      vfxSecondary: 0xfff0c4,
      selectColor: 0xffc663,
    },
    b: {
      name: 'Legião das Trevas',
      shortName: 'Pretas',
      palette: {
        primary: 0x454c58,
        secondary: 0x313640,
        metal: 0xb8c2ce,
        accent: 0x2ee59d,
        emissive: 0x18c781,
        debris: 0x3d434d,
        pedestal: 0x323740,
        ring: 0xa4aeb9,
      },
      roughness: 0.38,
      metalness: 0.28,
      textureStyle: 'basalt',
      vfxColor: 0x2ee59d,
      vfxSecondary: 0xb0ffdf,
      selectColor: 0x2ee59d,
    },
  },
  environment: {
    type: 'gothic-chamber',
    background: 0x141824,
    fogColor: 0x141824,
    fogDensity: 0.0075,
    lightTile: 0xe3dac7,
    darkTile: 0x313640,
    frameColor: 0x463e34,
    frameMetal: 0xc29b50,
    coordColor: '#ecd08b',
    ambientColor: 0xcad4ee,
    ambientIntensity: 0.92,
    hemiSky: 0x8fa9df,
    hemiGround: 0x5c462e,
    hemiIntensity: 0.85,
    keyColor: 0xffe8c2,
    keyIntensity: 2.35,
    rimColor: 0x89b4f8,
    rimIntensity: 1.45,
  },
  audioProfile: 'magical',
  options: [
    {
      id: 'whiteRook',
      label: 'Torre Branca (♖)',
      hint: 'A Torre do Grifo facilita identificar a peça de longe; o Hagrid é a versão personagem.',
      default: 'tower',
      target: { color: 'w', type: 'r' },
      choices: [
        {
          value: 'tower',
          label: 'Torre do Grifo',
          spec: {
            title: 'Torre do Grifo',
            archetype: 'hp_w_rook_tower',
            moveStyle: 'rook_rumble',
            attackStyle: 'beacon_beam',
            damageType: 'crush',
            img: './themes/harry-potter/white/rook-tower-v2.jpg',
            glbUrl: './themes/harry-potter/models/w_r_tower.glb',
            cutoutKey: 'w_r_tower',
            anchorKey: 'hp:w:r_tower',
          },
        },
        {
          value: 'hagrid',
          label: 'Rúbeo Hagrid',
          spec: {
            title: 'Rúbeo Hagrid',
            archetype: 'hp_w_rook',
            moveStyle: 'rook_rumble',
            attackStyle: 'griffin_dive',
            damageType: 'crush',
            img: './themes/harry-potter/white/rook-hagrid-v2.jpg',
            glbUrl: './themes/harry-potter/models/w_r.glb',
          },
        },
      ],
    },
  ],
  pieces: {
    w: {
      k: { title: 'Alvo Dumbledore', archetype: 'hp_w_king', moveStyle: 'king_stride', attackStyle: 'beam_cast', damageType: 'sovereign', img: './themes/harry-potter/white/king-dumbledore-v2.jpg', glbUrl: './themes/harry-potter/models/w_k.glb' },
      q: { title: 'Hermione Granger', archetype: 'hp_w_queen', moveStyle: 'queen_glide', attackStyle: 'beam_cast', damageType: 'arcane_slash', img: './themes/harry-potter/white/queen-hermione-v2.jpg', glbUrl: './themes/harry-potter/models/w_q.glb' },
      r: { title: 'Rúbeo Hagrid', archetype: 'hp_w_rook', moveStyle: 'rook_rumble', attackStyle: 'griffin_dive', damageType: 'crush', img: './themes/harry-potter/white/rook-hagrid-v2.jpg', glbUrl: './themes/harry-potter/models/w_r.glb' },
      b: { title: 'Harry Potter', archetype: 'hp_w_bishop', moveStyle: 'bishop_float', attackStyle: 'beam_cast', damageType: 'arcane', img: './themes/harry-potter/white/bishop-harry-v2.jpg', glbUrl: './themes/harry-potter/models/w_b.glb' },
      n: { title: 'Rony no Bicuço', archetype: 'hp_w_knight', moveStyle: 'knight_leap', attackStyle: 'horse_cleave', damageType: 'impact_slash', img: './themes/harry-potter/white/knight-ron-buckbeak-v2.jpg', glbUrl: './themes/harry-potter/models/w_n.glb' },
      p: { title: 'Armadura de Hogwarts', archetype: 'hp_w_pawn', moveStyle: 'pawn_march', attackStyle: 'dual_slash', damageType: 'slash', img: './themes/harry-potter/white/pawn-armor-v2.jpg', glbUrl: './themes/harry-potter/models/w_p.glb' },
    },
    b: {
      k: { title: 'Lorde Voldemort', archetype: 'hp_b_king', moveStyle: 'king_stride', attackStyle: 'staff_pulse', damageType: 'sovereign', img: './themes/harry-potter/black/king-voldemort-v2.jpg', glbUrl: './themes/harry-potter/models/b_k.glb' },
      q: { title: 'Bellatrix Lestrange', archetype: 'hp_b_queen', moveStyle: 'queen_glide', attackStyle: 'staff_pulse', damageType: 'arcane_slash', img: './themes/harry-potter/black/queen-bellatrix-v2.jpg', glbUrl: './themes/harry-potter/models/b_q.glb' },
      r: { title: 'Torre de Azkaban', archetype: 'hp_b_rook', moveStyle: 'rook_rumble', attackStyle: 'serpent_lunge', damageType: 'crush', img: './themes/harry-potter/black/rook.jpg', glbUrl: './themes/harry-potter/models/b_r.glb' },
      b: { title: 'Lúcio Malfoy', archetype: 'hp_b_bishop', moveStyle: 'bishop_float', attackStyle: 'beam_cast', damageType: 'arcane', img: './themes/harry-potter/black/bishop-lucius-v2.jpg', glbUrl: './themes/harry-potter/models/b_b.glb' },
      n: { title: 'Cavaleiro em Testrálio', archetype: 'hp_b_knight', moveStyle: 'knight_leap', attackStyle: 'horse_cleave', damageType: 'impact_slash', img: './themes/harry-potter/black/knight.jpg', glbUrl: './themes/harry-potter/models/b_n.glb' },
      p: { title: 'Dementador', archetype: 'hp_b_pawn', moveStyle: 'bishop_float', attackStyle: 'dual_slash', damageType: 'slash', img: './themes/harry-potter/black/pawn-dementor.jpg', glbUrl: './themes/harry-potter/models/b_p.glb' },
    },
  },
  // Maps attacker damageType -> victim piece -> fracture style
  destructionMatrix: {
    slash:        { p: 'split_three', n: 'dismount', b: 'split_waist', r: 'topple_blocks', q: 'spin_shatter', k: 'kneel_crown' },
    impact_slash: { p: 'fan_burst',   n: 'dismount', b: 'cleave_open', r: 'cascade_tower', q: 'heavy_shatter', k: 'kneel_crown' },
    arcane:       { p: 'levitate_pop', n: 'levitate_pop', b: 'spiral_dust', r: 'implode', q: 'levitate_pop', k: 'rune_collapse' },
    crush:        { p: 'flatten_pop', n: 'knockback', b: 'domino_shatter', r: 'cascade_tower', q: 'knockback', k: 'shatter_base' },
    arcane_slash: { p: 'clean_slide', n: 'clean_slide', b: 'levitate_pop', r: 'clean_slide', q: 'heavy_shatter', k: 'spiral_dust' },
    sovereign:    { p: 'radial_blast', n: 'radial_blast', b: 'collapse_in', r: 'four_pillars', q: 'radial_blast', k: 'rune_collapse' },
  },
};
