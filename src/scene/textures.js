import * as THREE from 'three';

const cache = new Map();

/** Releases all cached procedural CanvasTextures from GPU memory (called on theme switch). */
export function disposeTextureCache() {
  for (const val of cache.values()) {
    if (!val) continue;
    if (typeof val.dispose === 'function') {
      val.dispose();
    } else if (typeof val === 'object') {
      for (const sub of Object.values(val)) {
        if (sub && typeof sub.dispose === 'function') sub.dispose();
      }
    }
  }
  cache.clear();
}

/** Single 512x512 top texture for the ultra-light Classic board (64 squares + frame + A-H / 1-8 coords). */
export function getClassicBoardTexture(lightHex = '#f0dfb8', darkHex = '#8b5a34', frameHex = '#4a2c17', coordHex = '#f0d8a3') {
  const key = `classic-board:${lightHex}:${darkHex}:${frameHex}:${coordHex}`;
  if (cache.has(key)) return cache.get(key);
  const size = 512;
  const pad = 42;
  const boardPx = size - pad * 2;
  const tile = boardPx / 8;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');

  ctx.fillStyle = frameHex;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(216, 180, 108, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(pad - 3, pad - 3, boardPx + 6, boardPx + 6);

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      ctx.fillStyle = (r + f) % 2 === 0 ? lightHex : darkHex;
      ctx.fillRect(pad + f * tile, pad + r * tile, tile, tile);
    }
  }

  ctx.fillStyle = coordHex;
  ctx.font = 'bold 17px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const files = 'ABCDEFGH';
  for (let i = 0; i < 8; i++) {
    const cx = pad + (i + 0.5) * tile;
    ctx.fillText(files[i], cx, size - pad / 2);
    ctx.fillText(files[i], cx, pad / 2);
    const cy = pad + (i + 0.5) * tile;
    const rank = String(8 - i);
    ctx.fillText(rank, pad / 2, cy);
    ctx.fillText(rank, size - pad / 2, cy);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

export function getStoneMaps(style, seed = 42) {
  const key = `stone:${style}:${seed}`;
  if (cache.has(key)) return cache.get(key);

  const size = 256;
  const colCanvas = makeCanvas(size);
  const bumpCanvas = makeCanvas(size);
  const c = colCanvas.getContext('2d');
  const b = bumpCanvas.getContext('2d');
  const rand = seededRandom(seed);

  const presets = {
    alabaster:     { base: '#e8e0cf', vein: 'rgba(130, 114, 86, 0.22)', speck: 'rgba(110,95,70,0.08)', dark: false, embers: false },
    'pearl-marble':{ base: '#f2eee4', vein: 'rgba(195, 170, 108, 0.24)', speck: 'rgba(150,145,135,0.07)', dark: false, embers: false },
    'desert-bone': { base: '#f0e4cc', vein: 'rgba(165, 125, 76, 0.20)', speck: 'rgba(145,108,65,0.08)', dark: false, embers: false },
    sandstone:     { base: '#e2c596', vein: 'rgba(148, 92, 46, 0.24)', speck: 'rgba(160,104,54,0.10)', dark: false, embers: false },
    basalt:        { base: '#30343b', vein: 'rgba(12, 14, 18, 0.42)', speck: 'rgba(160,170,185,0.07)', dark: true, embers: false },
    'forged-iron': { base: '#282a2f', vein: 'rgba(10, 10, 12, 0.5)', speck: 'rgba(180,185,195,0.09)', dark: true, embers: true },
    'gothic-wall': { base: '#2a2d34', vein: 'rgba(10, 12, 16, 0.45)', speck: 'rgba(140,145,155,0.06)', dark: true, embers: false },
  };
  const p = presets[style] || presets.alabaster;

  c.fillStyle = p.base;
  c.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);

  // Soft mineral mottling
  for (let i = 0; i < 180; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 32;
    const grad = c.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, p.speck);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = grad;
    c.fillRect(x - r, y - r, r * 2, r * 2);

    const v = Math.floor(112 + rand() * 32);
    const bg = b.createRadialGradient(x, y, 0, x, y, r);
    bg.addColorStop(0, `rgba(${v},${v},${v},0.35)`);
    bg.addColorStop(1, 'rgba(128,128,128,0)');
    b.fillStyle = bg;
    b.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Organic veins / forged hammer seams
  const veinCount = p.dark ? 22 : 16;
  for (let i = 0; i < veinCount; i++) {
    c.beginPath();
    b.beginPath();
    let x = rand() * size;
    let y = rand() * size;
    c.moveTo(x, y);
    b.moveTo(x, y);
    let angle = rand() * Math.PI * 2;
    const steps = 10 + Math.floor(rand() * 14);
    for (let s = 0; s < steps; s++) {
      angle += (rand() - 0.5) * 0.9;
      x += Math.cos(angle) * (8 + rand() * 12);
      y += Math.sin(angle) * (8 + rand() * 12);
      c.lineTo(x, y);
      b.lineTo(x, y);
    }
    c.strokeStyle = p.vein;
    c.lineWidth = 0.6 + rand() * 2.0;
    c.stroke();

    b.strokeStyle = 'rgba(65,65,65,0.45)';
    b.lineWidth = 1.0 + rand() * 1.4;
    b.stroke();
  }

  // Fine hairline sparks/chisel grain
  for (let i = 0; i < 600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const g = p.dark ? 55 + Math.floor(rand() * 45) : 185 + Math.floor(rand() * 45);
    c.fillStyle = `rgba(${g},${g},${g},0.08)`;
    c.fillRect(x, y, 2, 1);
  }

  // Optional tiny hairline ember cracks for forged iron
  let emissiveMap = null;
  if (p.embers) {
    const emCanvas = makeCanvas(size);
    const e = emCanvas.getContext('2d');
    e.fillStyle = '#000000';
    e.fillRect(0, 0, size, size);
    for (let i = 0; i < 8; i++) {
      e.beginPath();
      let x = rand() * size;
      let y = rand() * size;
      e.moveTo(x, y);
      let angle = rand() * Math.PI * 2;
      for (let s = 0; s < 7; s++) {
        angle += (rand() - 0.5) * 1.2;
        x += Math.cos(angle) * 10;
        y += Math.sin(angle) * 10;
        e.lineTo(x, y);
      }
      e.strokeStyle = 'rgba(255, 95, 20, 0.55)';
      e.lineWidth = 1.0;
      e.stroke();
    }
    emissiveMap = new THREE.CanvasTexture(emCanvas);
    emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  const res = { map, bumpMap, emissiveMap };
  cache.set(key, res);
  return res;
}

export function getCoordTexture(text, color = '#e2c179') {
  const key = `coord:${text}:${color}`;
  if (cache.has(key)) return cache.get(key);
  const c = makeCanvas(64);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = color;
  ctx.font = '600 34px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 32, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getGlowTexture(inner = 'rgba(255, 230, 160, 1)', mid = 'rgba(255, 160, 50, 0.35)') {
  const key = `glow:${inner}:${mid}`;
  if (cache.has(key)) return cache.get(key);
  const c = makeCanvas(128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, mid);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getChamberFloorTexture(themeId = 'harry-potter') {
  const key = `floor:${themeId}`;
  if (cache.has(key)) return cache.get(key);
  const size = 512;
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const rand = seededRandom(themeId === 'harry-potter' ? 303 : themeId === 'senhor-dos-aneis' ? 505 : 404);

  if (themeId === 'harry-potter') {
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(0, 0, size, size);
    // Concentric Gothic stone flagstone rings
    for (let r = 36; r < 260; r += 26) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(10, 11, 15, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      const segs = Math.max(8, Math.floor(r / 9));
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2 + (r % 52 === 0 ? 0.12 : 0);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.lineTo(cx + Math.cos(a) * (r + 26), cy + Math.sin(a) * (r + 26));
        ctx.strokeStyle = 'rgba(10, 11, 15, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    // Subtle stone variation patches
    for (let i = 0; i < 220; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 10 + rand() * 28;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rand() > 0.5 ? 'rgba(95,90,82,0.08)' : 'rgba(8,10,14,0.12)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Engraved antique bronze outer compass circle & ticks
    for (const rr of [98, 108, 168, 174]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.strokeStyle = rr === 108 || rr === 168 ? 'rgba(196, 156, 82, 0.65)' : 'rgba(140, 108, 52, 0.35)';
      ctx.lineWidth = rr === 108 ? 3.5 : 1.8;
      ctx.stroke();
    }
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 100, cy + Math.sin(a) * 100);
      ctx.lineTo(cx + Math.cos(a) * (i % 4 === 0 ? 114 : 107), cy + Math.sin(a) * (i % 4 === 0 ? 114 : 107));
      ctx.strokeStyle = 'rgba(218, 178, 98, 0.55)';
      ctx.lineWidth = i % 4 === 0 ? 2.4 : 1.1;
      ctx.stroke();
    }
    // 8 baked warm golden torchlight pools (visible even with PointLights off in Low mode!)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * 126;
      const py = cy + Math.sin(a) * 126;
      const tg = ctx.createRadialGradient(px, py, 2, px, py, 68);
      tg.addColorStop(0, 'rgba(255, 176, 76, 0.28)');
      tg.addColorStop(0.5, 'rgba(255, 130, 35, 0.09)');
      tg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = tg;
      ctx.fillRect(px - 68, py - 68, 136, 136);
    }
  } else if (themeId === 'senhor-dos-aneis') {
    // Pelennor golden-meadow & Gondor stone (+Y = South/White) vs stormy Isengard slate (-Y = North/Black)
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0.0, '#1e1c24');
    grad.addColorStop(0.32, '#222630');
    grad.addColorStop(0.68, '#283238');
    grad.addColorStop(1.0, '#3a3b2c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    for (let r = 68; r < 260; r += 22) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(218, 228, 240, 0.06)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    const og = ctx.createRadialGradient(cx, 54, 10, cx, 74, 200);
    og.addColorStop(0, 'rgba(255, 118, 42, 0.30)');
    og.addColorStop(0.55, 'rgba(92, 112, 178, 0.14)');
    og.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = og;
    ctx.fillRect(0, 0, size, size);

    const gg = ctx.createRadialGradient(cx, size - 54, 10, cx, size - 74, 210);
    gg.addColorStop(0, 'rgba(235, 226, 182, 0.36)');
    gg.addColorStop(0.55, 'rgba(176, 206, 232, 0.12)');
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(0, 0, size, size);
  } else if (themeId === 'faroeste') {
    // Monument Valley warm terracotta red desert earth & canyon floor
    const rg = ctx.createRadialGradient(cx, cy, 45, cx, cy, 256);
    rg.addColorStop(0.0, '#784628');
    rg.addColorStop(0.42, '#6c3b20');
    rg.addColorStop(0.75, '#4d2616');
    rg.addColorStop(1.0, '#2e160d');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, size, size);

    // Organic terracotta desert earth variation & dry scrub shadows
    for (let i = 0; i < 320; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 6 + rand() * 24;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rand() > 0.45 ? 'rgba(222, 146, 82, 0.14)' : 'rgba(34, 14, 7, 0.18)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Finely scaled weathered frontier wooden veranda deck (matches r ~ 11.2 in world space)
    const deckR = 88;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, deckR, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#4a2e1d';
    ctx.fillRect(cx - deckR, cy - deckR, deckR * 2, deckR * 2);
    for (let y = cy - deckR; y < cy + deckR; y += 7) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(102, 65, 38, 0.34)' : 'rgba(36, 20, 11, 0.28)';
      ctx.fillRect(cx - deckR, y, deckR * 2, 6);
      ctx.strokeStyle = 'rgba(20, 10, 5, 0.75)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(cx - deckR, y);
      ctx.lineTo(cx + deckR, y);
      ctx.stroke();
    }
    ctx.restore();

    // Decorative aged brass compass ring around veranda edge
    for (const rr of [deckR, deckR + 4]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.strokeStyle = rr === deckR ? 'rgba(218, 162, 86, 0.65)' : 'rgba(42, 24, 14, 0.7)';
      ctx.lineWidth = rr === deckR ? 2.6 : 2.0;
      ctx.stroke();
    }

    // 8 baked warm golden kerosene lantern light pools ringing the veranda
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * 86;
      const py = cy + Math.sin(a) * 86;
      const lg = ctx.createRadialGradient(px, py, 2, px, py, 52);
      lg.addColorStop(0, 'rgba(255, 194, 92, 0.34)');
      lg.addColorStop(0.5, 'rgba(240, 130, 42, 0.12)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.fillRect(px - 52, py - 52, 104, 104);
    }
  } else {
    // RoP: split golden-sunlit water (+Y = South/White) vs dark obsidian lava-lit water (-Y = North/Black)
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0.0, '#2a120a');
    grad.addColorStop(0.32, '#1d1c24');
    grad.addColorStop(0.68, '#1f2e3a');
    grad.addColorStop(1.0, '#3a3426');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric water ripples
    for (let r = 64; r < 260; r += 18) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 225, 170, 0.05)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    // Baked fiery Mordor glow on North (top of UV) & warm Valinor gold glow on South (bottom of UV)
    const mg = ctx.createRadialGradient(cx, 50, 10, cx, 70, 210);
    mg.addColorStop(0, 'rgba(255, 92, 22, 0.42)');
    mg.addColorStop(0.55, 'rgba(220, 60, 12, 0.14)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, size, size);

    const eg = ctx.createRadialGradient(cx, size - 50, 10, cx, size - 70, 210);
    eg.addColorStop(0, 'rgba(255, 214, 128, 0.38)');
    eg.addColorStop(0.55, 'rgba(218, 176, 86, 0.12)');
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = eg;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getStainedGlassTexture() {
  const key = 'hp:stained-glass';
  if (cache.has(key)) return cache.get(key);
  const w = 256, h = 512;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#101d3b');
  grad.addColorStop(0.45, '#254378');
  grad.addColorStop(0.85, '#3b5d92');
  grad.addColorStop(1, '#263858');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soft glowing moon halo in upper half
  const mg = ctx.createRadialGradient(w * 0.5, h * 0.24, 6, w * 0.5, h * 0.24, 125);
  mg.addColorStop(0, 'rgba(230, 242, 255, 0.85)');
  mg.addColorStop(0.35, 'rgba(130, 175, 235, 0.35)');
  mg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = mg;
  ctx.fillRect(0, 0, w, h);

  // Diamond leaded-glass lattice
  ctx.strokeStyle = 'rgba(12, 16, 26, 0.62)';
  ctx.lineWidth = 2;
  for (let y = -w; y < h + w; y += 28) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y + w); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w, y); ctx.lineTo(0, y + w); ctx.stroke();
  }
  // Ornate rose medallion near top
  ctx.beginPath(); ctx.arc(w / 2, h * 0.24, 68, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(218, 178, 92, 0.8)'; ctx.lineWidth = 5; ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.24);
    ctx.lineTo(w / 2 + Math.cos(a) * 68, h * 0.24 + Math.sin(a) * 68);
    ctx.strokeStyle = 'rgba(24, 28, 38, 0.85)'; ctx.lineWidth = 3; ctx.stroke();
  }
  // Subtle stained amber/crimson/emerald border panels
  const borderCols = ['rgba(215,155,55,0.45)', 'rgba(165,45,55,0.4)', 'rgba(45,155,105,0.38)'];
  for (let y = 0; y < h; y += 42) {
    ctx.fillStyle = borderCols[(y / 42) % 3 | 0];
    ctx.fillRect(6, y + 4, 18, 34);
    ctx.fillRect(w - 24, y + 4, 18, 34);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getBannerTexture(variant = 'crimson') {
  const key = `banner:${variant}`;
  if (cache.has(key)) return cache.get(key);
  const w = 128, h = 256;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const isCrimson = variant === 'crimson';
  ctx.fillStyle = isCrimson ? '#5e141c' : '#123d2d';
  ctx.fillRect(0, 0, w, h);
  const trim = isCrimson ? '#d4a64a' : '#aeb9c4';
  // Vertical double stripes
  ctx.fillStyle = isCrimson ? 'rgba(212,166,74,0.22)' : 'rgba(174,185,196,0.22)';
  ctx.fillRect(14, 0, 12, h);
  ctx.fillRect(w - 26, 0, 12, h);
  // Gold/silver border
  ctx.strokeStyle = trim; ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  // Stylized diamond emblem crest in center
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.moveTo(w / 2, 64); ctx.lineTo(w / 2 + 28, 118); ctx.lineTo(w / 2, 172); ctx.lineTo(w / 2 - 28, 118);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = isCrimson ? '#5e141c' : '#123d2d';
  ctx.beginPath();
  ctx.arc(w / 2, 118, 14, 0, Math.PI * 2); ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getRingInscriptionTexture() {
  const key = 'rop:ring-inscription';
  if (cache.has(key)) return cache.get(key);
  const w = 1024, h = 96;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1b1817';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(235, 165, 58, 0.7)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(w, 10); ctx.moveTo(0, h - 10); ctx.lineTo(w, h - 10); ctx.stroke();
  // Stylized flowing calligraphic elven-like glyph strokes
  const rand = seededRandom(777);
  ctx.strokeStyle = '#ffae42';
  ctx.shadowColor = '#ff5e14';
  ctx.shadowBlur = 10;
  ctx.lineWidth = 2.6;
  for (let x = 18; x < w - 18; x += 22) {
    ctx.beginPath();
    const top = 26 + rand() * 14;
    const bot = 54 + rand() * 18;
    ctx.moveTo(x - 4, bot);
    ctx.bezierCurveTo(x - 2, top, x + 12, top, x + 10, bot - 8);
    if (rand() > 0.45) {
      ctx.moveTo(x + 1, top - 2);
      ctx.quadraticCurveTo(x + 10, top - 12, x + 15, top + 6);
    }
    if (rand() > 0.6) {
      ctx.moveTo(x - 3, bot - 14);
      ctx.lineTo(x + 11, bot - 10);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}
