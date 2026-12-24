import * as THREE from 'three';
import {
  getChamberFloorTexture,
  getClassicBoardTexture,
  getCoordTexture,
  getGlowTexture,
  getRingInscriptionTexture,
  getStoneMaps,
} from './textures.js';

export const TILE_SIZE = 1.0;
const FILES = 'abcdefgh';
const envTexLoader = new THREE.TextureLoader();

export function squareToWorld(square, y = 0) {
  const file = square.charCodeAt(0) - 97; // 0..7
  const rank = parseInt(square[1], 10);   // 1..8
  return new THREE.Vector3((file - 3.5) * TILE_SIZE, y, (4.5 - rank) * TILE_SIZE);
}

export function worldToSquare(x, z) {
  const file = Math.floor(x / TILE_SIZE + 4);
  const rank = 8 - Math.floor(z / TILE_SIZE + 4);
  if (file < 0 || file > 7 || rank < 1 || rank > 8) return null;
  return FILES[file] + rank;
}

function makeBrazier(scale, stoneMat, metalMat, flameHex, glowTex, phase) {
  const g = new THREE.Group();
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.24 * scale, 0.36 * scale, 8), stoneMat);
  ped.position.y = 0.18 * scale;
  g.add(ped);
  const bowl = new THREE.Mesh(new THREE.ConeGeometry(0.28 * scale, 0.22 * scale, 8), metalMat);
  bowl.rotation.x = Math.PI;
  bowl.position.y = 0.44 * scale;
  g.add(bowl);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27 * scale, 0.025 * scale, 6, 14), metalMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.54 * scale;
  g.add(rim);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16 * scale, 0.42 * scale, 6), new THREE.MeshBasicMaterial({ color: flameHex }));
  flame.position.y = 0.72 * scale;
  g.add(flame);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
  sprite.position.y = 0.76 * scale;
  sprite.scale.set(1.35 * scale, 1.55 * scale, 1);
  g.add(sprite);
  return { group: g, flame, sprite, scale, phase };
}

function makeWesternLantern(scale, brassMat, ironMat, glowTex, phase) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.21 * scale, 0.14 * scale, 10), brassMat);
  base.position.y = 0.07 * scale;
  g.add(base);
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12 * scale, 0.13 * scale, 0.28 * scale, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe49e, transparent: true, opacity: 0.72 })
  );
  glass.position.y = 0.28 * scale;
  g.add(glass);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.065 * scale, 0.18 * scale, 6), new THREE.MeshBasicMaterial({ color: 0xffd26a }));
  flame.position.y = 0.27 * scale;
  g.add(flame);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.19 * scale, 0.14 * scale, 10), ironMat);
  cap.position.y = 0.48 * scale;
  g.add(cap);
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.14 * scale, 0.015 * scale, 6, 12, Math.PI), ironMat);
  bail.position.y = 0.50 * scale;
  g.add(bail);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85 }));
  sprite.position.y = 0.28 * scale;
  sprite.scale.set(1.25 * scale, 1.35 * scale, 1);
  g.add(sprite);
  return { group: g, flame, sprite, scale, phase };
}

function buildBoard(theme) {
  const env = theme.environment;
  const isHP = theme.id === 'harry-potter';
  const isWestern = theme.id === 'faroeste';
  const group = new THREE.Group();
  group.name = 'chess-board';

  const lightMaps = getStoneMaps(isWestern ? 'sandstone' : theme.factions.w.textureStyle, 11);
  const darkMaps = getStoneMaps(theme.factions.b.textureStyle === 'forged-iron' ? 'basalt' : theme.factions.b.textureStyle, 29);

  const lightMat = new THREE.MeshStandardMaterial({
    color: env.lightTile, map: lightMaps.map, bumpMap: lightMaps.bumpMap, bumpScale: 0.012, roughness: isWestern ? 0.46 : 0.34, metalness: 0.05,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: env.darkTile, map: darkMaps.map, bumpMap: darkMaps.bumpMap, bumpScale: 0.015, roughness: isWestern ? 0.5 : 0.4, metalness: isWestern ? 0.1 : 0.14,
  });

  const tileGeo = new THREE.BoxGeometry(TILE_SIZE * 0.988, 0.16, TILE_SIZE * 0.988);
  const tileMeshes = [];
  for (let r = 1; r <= 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = FILES[f] + r;
      const isLight = (f + r) % 2 === 1;
      const mesh = new THREE.Mesh(tileGeo, isLight ? lightMat : darkMat);
      mesh.position.copy(squareToWorld(sq, -0.08));
      mesh.receiveShadow = true;
      mesh.userData = { square: sq, isTile: true };
      group.add(mesh);
      tileMeshes.push(mesh);
    }
  }

  const grout = new THREE.Mesh(
    new THREE.BoxGeometry(8.08, 0.15, 8.08),
    new THREE.MeshStandardMaterial({ color: isWestern ? 0x26170e : 0x16161a, roughness: 0.9 })
  );
  grout.position.y = -0.085;
  grout.receiveShadow = true;
  group.add(grout);

  const frameMat = new THREE.MeshStandardMaterial({
    color: env.frameColor, bumpMap: darkMaps.bumpMap, bumpScale: 0.022, roughness: isWestern ? 0.64 : 0.56, metalness: isWestern ? 0.12 : 0.2,
  });
  const metalMat = new THREE.MeshStandardMaterial({ color: env.frameMetal, roughness: 0.3, metalness: 0.8 });

  const borderW = 0.68;
  const sideLen = 8 + borderW * 2;
  for (const s of [
    { w: sideLen, d: borderW, x: 0, z: 4 + borderW / 2 },
    { w: sideLen, d: borderW, x: 0, z: -(4 + borderW / 2) },
    { w: borderW, d: 8, x: -(4 + borderW / 2), z: 0 },
    { w: borderW, d: 8, x: 4 + borderW / 2, z: 0 },
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, 0.24, s.d), frameMat);
    m.position.set(s.x, -0.1, s.z);
    m.receiveShadow = true;
    m.castShadow = true;
    group.add(m);
  }

  const trimT = 0.05;
  for (const s of [
    { w: 8.14, d: trimT, x: 0, z: 4.04 },
    { w: 8.14, d: trimT, x: 0, z: -4.04 },
    { w: trimT, d: 8.14, x: -4.04, z: 0 },
    { w: trimT, d: 8.14, x: 4.04, z: 0 },
    { w: sideLen + 0.04, d: 0.04, x: 0, z: sideLen / 2 },
    { w: sideLen + 0.04, d: 0.04, x: 0, z: -sideLen / 2 },
    { w: 0.04, d: sideLen + 0.04, x: -sideLen / 2, z: 0 },
    { w: 0.04, d: sideLen + 0.04, x: sideLen / 2, z: 0 },
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, 0.035, s.d), metalMat);
    m.position.set(s.x, 0.02, s.z);
    group.add(m);
  }

  // Sculpted glowing corner accents (brass kerosene lanterns for Western; braziers for fantasy)
  const warmGlow = getGlowTexture('rgba(255,238,180,1)', 'rgba(255,155,40,0.45)');
  const darkGlow = isHP
    ? getGlowTexture('rgba(160,255,215,1)', 'rgba(30,220,145,0.45)')
    : getGlowTexture('rgba(255,190,110,1)', 'rgba(255,75,18,0.5)');
  const cornerFlames = [];
  let ci = 0;
  const westernBrass = isWestern ? new THREE.MeshStandardMaterial({ color: 0xc9964c, metalness: 0.84, roughness: 0.28 }) : null;
  const westernIron = isWestern ? new THREE.MeshStandardMaterial({ color: 0x2b2420, metalness: 0.78, roughness: 0.42 }) : null;
  for (const sx of [-4.4, 4.4]) {
    for (const sz of [-4.4, 4.4]) {
      const isDarkSide = sz < 0;
      const br = isWestern
        ? makeWesternLantern(0.82, westernBrass, westernIron, warmGlow, ci++ * 1.4)
        : makeBrazier(
          0.72, frameMat, metalMat,
          isDarkSide ? (isHP ? 0x3ef0a8 : 0xff7626) : 0xffcb66,
          isDarkSide ? darkGlow : warmGlow,
          ci++ * 1.4
        );
      br.group.position.set(sx, 0.02, sz);
      group.add(br.group);
      cornerFlames.push(br);
    }
  }

  // Coordinate labels A-H and 1-8
  const labelGeo = new THREE.PlaneGeometry(0.34, 0.34);
  for (let i = 0; i < 8; i++) {
    const fMat = new THREE.MeshBasicMaterial({ map: getCoordTexture(FILES[i].toUpperCase(), env.coordColor), transparent: true, depthWrite: false });
    const fSouth = new THREE.Mesh(labelGeo, fMat);
    fSouth.rotation.x = -Math.PI / 2; fSouth.position.set((i - 3.5) * TILE_SIZE, 0.028, 4.36); group.add(fSouth);
    const fNorth = new THREE.Mesh(labelGeo, fMat);
    fNorth.rotation.x = -Math.PI / 2; fNorth.rotation.z = Math.PI; fNorth.position.set((i - 3.5) * TILE_SIZE, 0.028, -4.36); group.add(fNorth);

    const rMat = new THREE.MeshBasicMaterial({ map: getCoordTexture(String(i + 1), env.coordColor), transparent: true, depthWrite: false });
    const rWest = new THREE.Mesh(labelGeo, rMat);
    rWest.rotation.x = -Math.PI / 2; rWest.position.set(-4.36, 0.028, (3.5 - i) * TILE_SIZE); group.add(rWest);
    const rEast = new THREE.Mesh(labelGeo, rMat);
    rEast.rotation.x = -Math.PI / 2; rEast.position.set(4.36, 0.028, (3.5 - i) * TILE_SIZE); group.add(rEast);
  }

  // Two-tier carved plinth (weathered frontier timber table for Western, carved stone dais for fantasy)
  const plinth1 = new THREE.Mesh(
    new THREE.BoxGeometry(10.1, 0.36, 10.1),
    new THREE.MeshStandardMaterial({ color: isWestern ? 0x3b2416 : 0x222026, roughness: 0.76, metalness: isWestern ? 0.06 : 0.14 })
  );
  plinth1.position.y = -0.39; plinth1.receiveShadow = true; group.add(plinth1);
  const plinth2 = new THREE.Mesh(
    new THREE.BoxGeometry(11.0, 0.24, 11.0),
    new THREE.MeshStandardMaterial({ color: isWestern ? 0x2c1a0f : 0x1a191e, roughness: 0.82 })
  );
  plinth2.position.y = -0.68; plinth2.receiveShadow = true; group.add(plinth2);

  return { group, tileMeshes, cornerFlames };
}

function addPanoramicCylinder(group, url, { radius = 34, height = 28, y = 7.5, repeatX = 2, mirror = true, rotY = 0, tint = 0xffffff, fallbackColor = 0x141824 } = {}) {
  const mat = new THREE.MeshBasicMaterial({
    color: fallbackColor,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 48, 1, true), mat);
  cyl.position.y = y;
  cyl.rotation.y = rotY;
  group.add(cyl);

  envTexLoader.load(url, (tex) => {
    if (mat.userData.disposed) {
      tex.dispose();
      return;
    }
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = mirror ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(repeatX, 1);
    tex.userData.ownedByEnv = true;
    mat.map = tex;
    mat.color.setHex(tint);
    mat.needsUpdate = true;
  });
  return cyl;
}

function buildClassicBoard(theme) {
  const env = theme.environment;
  const group = new THREE.Group();
  group.name = 'chess-board-classic';

  // Exact scale so the 428px inner grid inside the 512px texture aligns 1:1 with 8.0 world units
  const boardSpan = (8 * 512) / (512 - 42 * 2);
  const toHex = (n) => `#${n.toString(16).padStart(6, '0')}`;
  const topTex = getClassicBoardTexture(toHex(env.lightTile), toHex(env.darkTile), toHex(env.frameColor), env.coordColor);

  // 2 draw calls total for the entire board, frame, and A-H / 1-8 coordinates!
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(boardSpan, 0.28, boardSpan),
    new THREE.MeshLambertMaterial({ color: env.frameColor })
  );
  base.position.y = -0.145;
  base.receiveShadow = true;
  group.add(base);

  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(boardSpan, boardSpan),
    new THREE.MeshLambertMaterial({ map: topTex })
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.0;
  top.receiveShadow = true;
  group.add(top);

  return { group, tileMeshes: [top], cornerFlames: [] };
}

function buildGothicChamber(group) {
  // 1. 360-degree painted Hogwarts Great Hall / Wizard Chess Chamber panoramic backdrop
  // Centered vertically (y=5.6) so the arched moonlit Gothic windows, banners & torches shine right in the gameplay view!
  addPanoramicCylinder(group, './themes/harry-potter/backdrop-hall.jpg', {
    radius: 32, height: 26, y: 5.6, repeatX: 2, mirror: true, tint: 0xe8e0d6, fallbackColor: 0x151926,
  });

  // Enchanted starry vaulted ceiling cap overhead
  const ceilMat = new THREE.MeshBasicMaterial({ color: 0x0d1222, side: THREE.BackSide, fog: false });
  const ceil = new THREE.Mesh(new THREE.SphereGeometry(35, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), ceilMat);
  ceil.position.y = 6.5;
  group.add(ceil);

  // Twinkling stars on enchanted ceiling
  const starCount = 160;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 4 + Math.random() * 26;
    starPos[i * 3] = Math.cos(a) * r;
    starPos[i * 3 + 1] = 17 + Math.random() * 9;
    starPos[i * 3 + 2] = Math.sin(a) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  group.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffecc2, size: 0.22, transparent: true, opacity: 0.85, fog: false })));

  // 2. Rich radial flagstone & bronze compass 3D chamber floor (with baked golden torchlight pools!)
  const wallMaps = getStoneMaps('gothic-wall', 77);
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x3b3e48, map: wallMaps.map, bumpMap: wallMaps.bumpMap, bumpScale: 0.03, roughness: 0.82,
  });
  const trimStoneMat = new THREE.MeshStandardMaterial({ color: 0x524e48, roughness: 0.68, metalness: 0.16 });
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(35, 48),
    new THREE.MeshBasicMaterial({ map: getChamberFloorTexture('harry-potter') })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.8;
  group.add(floor);

  const flameGlow = getGlowTexture('rgba(255,238,175,1)', 'rgba(255,142,32,0.48)');
  const braziers = [];
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x202227, metalness: 0.82, roughness: 0.4 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffcc66 });

  // 3. 4 slender Gothic stone pillars positioned strictly on the outer left/right flanks
  // (leaves the central painted Hogwarts arches, moonlit windows & banners 100% unobstructed!)
  for (const angle of [-Math.PI * 0.14, Math.PI * 0.14, Math.PI * 0.86, Math.PI * 1.14]) {
    const dist = 16.5;
    const pGroup = new THREE.Group();
    pGroup.position.set(Math.cos(angle) * dist, -0.8, Math.sin(angle) * dist);
    const base1 = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.55, 1.9), trimStoneMat);
    base1.position.y = 0.27; pGroup.add(base1);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.66, 15.5, 12), stoneMat);
    shaft.position.y = 8.2; pGroup.add(shaft);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.09, 6, 14), trimStoneMat);
    collar.rotation.x = Math.PI / 2; collar.position.y = 15.6; pGroup.add(collar);
    group.add(pGroup);
  }

  // 4. 8 sculpted standing stone fire braziers ringing the chamber floor
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const dist = 10.6;
    const br = makeBrazier(1.4, trimStoneMat, ironMat, 0xffc65c, flameGlow, i * 1.15);
    br.group.position.set(Math.cos(angle) * dist, -0.8, Math.sin(angle) * dist);
    group.add(br.group);
    braziers.push(br);
  }

  // Warm flickering torch bounce lights (auto-disabled in Low/no-GPU mode)
  const torchLightA = new THREE.PointLight(0xffa447, 26, 24, 1.4);
  torchLightA.position.set(-8.0, 4.2, -5.5); group.add(torchLightA);
  const torchLightB = new THREE.PointLight(0xffa447, 26, 24, 1.4);
  torchLightB.position.set(8.0, 4.2, 4.5); group.add(torchLightB);

  // 5. 42 high floating glowing wax candles
  const candles = [];
  const waxMat = new THREE.MeshStandardMaterial({ color: 0xf7efdc, roughness: 0.6 });
  const candleGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.44, 7);
  const cFlameGeo = new THREE.ConeGeometry(0.04, 0.16, 5);
  for (let i = 0; i < 42; i++) {
    const ang = (i / 42) * Math.PI * 2 + (i % 5) * 0.13;
    const rad = 9.4 + (i % 5) * 1.55;
    const baseY = 6.5 + (i % 5) * 1.25;
    const cg = new THREE.Group();
    cg.position.set(Math.cos(ang) * rad, baseY, Math.sin(ang) * rad);
    cg.add(new THREE.Mesh(candleGeo, waxMat));
    const fl = new THREE.Mesh(cFlameGeo, flameMat);
    fl.position.y = 0.31; cg.add(fl);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameGlow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.88 }));
    sp.position.y = 0.32; sp.scale.set(0.82, 0.98, 1); cg.add(sp);
    group.add(cg);
    candles.push({ cg, sp, baseY, phase: i * 0.77, speed: 0.6 + (i % 5) * 0.14 });
  }

  // 6. Floating golden magical motes
  const moteCount = 140;
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (Math.random() - 0.5) * 24;
    motePos[i * 3 + 1] = 0.5 + Math.random() * 11;
    motePos[i * 3 + 2] = (Math.random() - 0.5) * 24;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  group.add(new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({ color: 0xffd888, size: 0.085, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })
  ));

  return (time, dt, { inCheck = false } = {}) => {
    const boost = inCheck ? 1.35 : 1.0;
    for (const b of braziers) {
      const flick = 0.88 + Math.sin(time * 7.2 + b.phase) * 0.09 + Math.sin(time * 13.7 + b.phase) * 0.05;
      b.flame.scale.set(1, flick * boost, 1);
      b.sprite.scale.set(1.35 * b.scale * flick * boost, 1.55 * b.scale * flick * boost, 1);
    }
    torchLightA.intensity = (26 + Math.sin(time * 6.5) * 3.5) * boost;
    torchLightB.intensity = (26 + Math.cos(time * 7.1) * 3.5) * boost;
    torchLightA.color.setHex(inCheck ? 0xff5a3d : 0xffa447);
    torchLightB.color.setHex(inCheck ? 0xff5a3d : 0xffa447);

    for (const c of candles) {
      c.cg.position.y = c.baseY + Math.sin(time * c.speed + c.phase) * 0.24;
      const f = 0.92 + Math.sin(time * 9 + c.phase) * 0.08;
      c.sp.scale.set(0.82 * f, 0.98 * f, 1);
    }
    const pos = moteGeo.attributes.position.array;
    for (let i = 0; i < moteCount; i++) {
      pos[i * 3 + 1] += dt * 0.14;
      pos[i * 3] += Math.sin(time * 0.6 + i) * dt * 0.06;
      if (pos[i * 3 + 1] > 12) pos[i * 3 + 1] = 0.5;
    }
    moteGeo.attributes.position.needsUpdate = true;
  };
}

function buildSplitHorizon(group) {
  // 1. Seamless 360-degree blended Middle-earth panorama (-Z = Mordor/Mount Doom behind Black, +Z = Eregion/Númenor behind White)
  // rotY=0 aligns u=0.5 (Mordor) directly behind Black (-Z) and u=0/1 (Eregion) directly behind White (+Z)!
  addPanoramicCylinder(group, './themes/aneis-do-poder/backdrop-pano.jpg', {
    radius: 36, height: 28, y: 5.4, repeatX: 1, mirror: false, rotY: 0, tint: 0xf0e9e0, fallbackColor: 0x1f1e27,
  });

  // Upper twilight sky cap
  const skyCap = new THREE.Mesh(
    new THREE.SphereGeometry(39, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
    new THREE.MeshBasicMaterial({ color: 0x1b1d2b, side: THREE.BackSide, fog: false })
  );
  skyCap.position.y = 7.5;
  group.add(skyCap);

  const marbleMaps = getStoneMaps('pearl-marble', 51);
  const basaltMaps = getStoneMaps('basalt', 63);

  // 2. Grand circular altar platform with glowing inscribed Ring-verse rim
  const altar = new THREE.Mesh(
    new THREE.CylinderGeometry(7.9, 8.3, 0.65, 56),
    new THREE.MeshStandardMaterial({ color: 0x3a3631, bumpMap: basaltMaps.bumpMap, bumpScale: 0.02, roughness: 0.62 })
  );
  altar.position.y = -0.82; altar.receiveShadow = true; group.add(altar);

  const ringBand = new THREE.Mesh(
    new THREE.CylinderGeometry(8.02, 8.08, 0.28, 64, 1, true),
    new THREE.MeshBasicMaterial({ map: getRingInscriptionTexture(), side: THREE.DoubleSide })
  );
  ringBand.position.y = -0.66; group.add(ringBand);

  const goldArc = new THREE.Mesh(
    new THREE.TorusGeometry(7.92, 0.08, 8, 44, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0xe0b95a, metalness: 0.84, roughness: 0.25, emissive: 0x5c4210, emissiveIntensity: 0.5 })
  );
  goldArc.rotation.x = Math.PI / 2; goldArc.position.y = -0.48; group.add(goldArc);

  const emberArc = new THREE.Mesh(
    new THREE.TorusGeometry(7.92, 0.08, 8, 44, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x2b2828, metalness: 0.72, roughness: 0.38, emissive: 0xff5a14, emissiveIntensity: 1.0 })
  );
  emberArc.rotation.x = Math.PI / 2; emberArc.rotation.z = Math.PI; emberArc.position.y = -0.48; group.add(emberArc);

  // 3. Baked split golden/lava reflective water moat floor
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(39, 56),
    new THREE.MeshBasicMaterial({ map: getChamberFloorTexture('aneis-do-poder') })
  );
  water.rotation.x = -Math.PI / 2; water.position.y = -1.16; group.add(water);

  // 4. SOUTH / WHITE SIDE (+Z): Flanking slender Elven marble & gold columns + marble braziers
  // (keeps the breathtaking Eregion towers & waterfalls panorama wide open right behind White!)
  const elvenMat = new THREE.MeshStandardMaterial({ color: 0xf2ecde, map: marbleMaps.map, roughness: 0.36, metalness: 0.08 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xe2bc5c, metalness: 0.84, roughness: 0.24 });
  const warmGlow = getGlowTexture('rgba(255,238,180,1)', 'rgba(255,165,45,0.48)');
  const lavaGlow = getGlowTexture('rgba(255,180,95,1)', 'rgba(255,60,12,0.52)');
  const braziers = [];

  for (const a of [Math.PI * 0.1, Math.PI * 0.24, Math.PI * 0.76, Math.PI * 0.9]) {
    const r = 15.8;
    const col = new THREE.Group();
    col.position.set(Math.cos(a) * r, -1.12, Math.sin(a) * r);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.82, 0.65, 12), elvenMat);
    base.position.y = 0.32; col.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.46, 11.2, 12), elvenMat);
    shaft.position.y = 5.9; col.add(shaft);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.07, 8, 16), goldMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = 11.2; col.add(ring);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.38, 0.6, 12), elvenMat);
    cap.position.y = 11.75; col.add(cap);
    group.add(col);
  }
  for (const [bx, bz, idx] of [[-9.2, 5.8, 0], [-4.4, 9.6, 1], [4.4, 9.6, 2], [9.2, 5.8, 3]]) {
    const br = makeBrazier(1.3, elvenMat, goldMat, 0xffd270, warmGlow, idx * 1.1);
    br.group.position.set(bx, -1.1, bz); group.add(br.group); braziers.push(br);
  }

  // 5. NORTH / BLACK SIDE (-Z): Forged iron volcanic braziers + subtle Mount Doom atmospheric glow
  // (lets the photorealistic painted Mount Doom & Barad-dûr panorama shine unobstructed behind Sauron!)
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x201d22, bumpMap: basaltMaps.bumpMap, bumpScale: 0.04, roughness: 0.9 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x242124, metalness: 0.8, roughness: 0.4 });
  for (const [bx, bz, idx] of [[-9.2, -5.8, 4], [-4.4, -9.6, 5], [4.4, -9.6, 6], [9.2, -5.8, 7]]) {
    const br = makeBrazier(1.35, rockMat, ironMat, 0xff6e1e, lavaGlow, idx * 1.3);
    br.group.position.set(bx, -1.1, bz); group.add(br.group); braziers.push(br);
  }
  const volcanoGlow = getGlowTexture('rgba(255,148,42,0.55)', 'rgba(255,52,10,0.18)');
  const vSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: volcanoGlow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  vSprite.position.set(4.5, 7.8, -26.0); vSprite.scale.set(20, 13, 1); group.add(vSprite);

  const sunLight = new THREE.PointLight(0xffd78a, 34, 30, 1.3);
  sunLight.position.set(0, 6.5, 12); group.add(sunLight);
  const lavaLight = new THREE.PointLight(0xff5a1a, 30, 30, 1.3);
  lavaLight.position.set(4, 5.5, -12); group.add(lavaLight);

  // 6. Golden mallorn leaves (South) & rising volcanic embers (North)
  const leafCount = 75;
  const leafPos = new Float32Array(leafCount * 3);
  for (let i = 0; i < leafCount; i++) {
    leafPos[i * 3] = (Math.random() - 0.5) * 26;
    leafPos[i * 3 + 1] = 0.5 + Math.random() * 10;
    leafPos[i * 3 + 2] = 2 + Math.random() * 15;
  }
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.BufferAttribute(leafPos, 3));
  group.add(new THREE.Points(leafGeo, new THREE.PointsMaterial({ color: 0xf7c552, size: 0.14, transparent: true, opacity: 0.85, depthWrite: false })));

  const emberCount = 100;
  const emberPos = new Float32Array(emberCount * 3);
  for (let i = 0; i < emberCount; i++) {
    emberPos[i * 3] = (Math.random() - 0.5) * 24;
    emberPos[i * 3 + 1] = Math.random() * 10;
    emberPos[i * 3 + 2] = -18 + Math.random() * 16;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  group.add(new THREE.Points(emberGeo, new THREE.PointsMaterial({ color: 0xff7722, size: 0.11, transparent: true, opacity: 0.88, depthWrite: false, blending: THREE.AdditiveBlending })));

  return (time, dt, { advantage = 0, inCheck = false } = {}) => {
    const bias = Math.max(-1, Math.min(1, advantage / 9));
    sunLight.intensity = 34 + bias * 12;
    lavaLight.intensity = (30 - bias * 12) * (inCheck ? 1.45 : 1.0) + Math.sin(time * 4.5) * 2.5;
    emberArc.material.emissiveIntensity = 0.85 + Math.sin(time * 3.1) * 0.25 + (inCheck ? 0.6 : 0);
    ringBand.material.map.offset.x = (time * 0.012) % 1;
    const vg = 1 + Math.sin(time * 2.3) * 0.08 + (inCheck ? 0.22 : 0);
    vSprite.scale.set(16 * vg, 11 * vg, 1);

    for (const b of braziers) {
      const flick = 0.88 + Math.sin(time * 6.8 + b.phase) * 0.1;
      b.flame.scale.set(1, flick, 1);
      b.sprite.scale.set(1.35 * b.scale * flick, 1.55 * b.scale * flick, 1);
    }
    const lp = leafGeo.attributes.position.array;
    for (let i = 0; i < leafCount; i++) {
      lp[i * 3 + 1] -= dt * 0.34;
      lp[i * 3] += Math.sin(time * 1.1 + i) * dt * 0.28;
      if (lp[i * 3 + 1] < 0) lp[i * 3 + 1] = 10 + Math.random() * 2;
    }
    leafGeo.attributes.position.needsUpdate = true;

    const ep = emberGeo.attributes.position.array;
    for (let i = 0; i < emberCount; i++) {
      ep[i * 3 + 1] += dt * (0.55 + (i % 4) * 0.14);
      ep[i * 3] += Math.cos(time * 1.4 + i) * dt * 0.2;
      if (ep[i * 3 + 1] > 11.5) ep[i * 3 + 1] = -0.2;
    }
    emberGeo.attributes.position.needsUpdate = true;
  };
}

function buildPelennorHorizon(group) {
  // 1. Seamless 360-degree panorama: u=0/1 (+Z, behind White) = Minas Tirith / Pelennor; u=0.5 (-Z, behind Black) = Orthanc / storm
  addPanoramicCylinder(group, './themes/senhor-dos-aneis/backdrop-pano.jpg', {
    radius: 36, height: 28, y: 3.8, repeatX: 1, mirror: false, rotY: 0, tint: 0xf4f2ec, fallbackColor: 0x1a202c,
  });

  const skyCap = new THREE.Mesh(
    new THREE.SphereGeometry(39, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
    new THREE.MeshBasicMaterial({ color: 0x1c2333, side: THREE.BackSide, fog: false })
  );
  skyCap.position.y = 7.5;
  group.add(skyCap);

  const marbleMaps = getStoneMaps('pearl-marble', 71);
  const basaltMaps = getStoneMaps('basalt', 83);

  // 2. Elevated Gondor stone circular terrace with silver (South) and stormy ember (North) arcs
  const altar = new THREE.Mesh(
    new THREE.CylinderGeometry(7.9, 8.35, 0.65, 56),
    new THREE.MeshStandardMaterial({ color: 0x3a3f4a, bumpMap: basaltMaps.bumpMap, bumpScale: 0.02, roughness: 0.58 })
  );
  altar.position.y = -0.82; altar.receiveShadow = true; group.add(altar);

  const silverArc = new THREE.Mesh(
    new THREE.TorusGeometry(7.92, 0.085, 8, 44, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0xe6edf5, metalness: 0.85, roughness: 0.22, emissive: 0x4b6382, emissiveIntensity: 0.45 })
  );
  silverArc.rotation.x = Math.PI / 2; silverArc.position.y = -0.48; group.add(silverArc);

  const stormArc = new THREE.Mesh(
    new THREE.TorusGeometry(7.92, 0.085, 8, 44, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x262930, metalness: 0.76, roughness: 0.34, emissive: 0xff6a24, emissiveIntensity: 0.85 })
  );
  stormArc.rotation.x = Math.PI / 2; stormArc.rotation.z = Math.PI; stormArc.position.y = -0.48; group.add(stormArc);

  const lowerBand = new THREE.Mesh(
    new THREE.TorusGeometry(8.16, 0.045, 8, 64),
    new THREE.MeshStandardMaterial({ color: 0xd9c07e, metalness: 0.82, roughness: 0.26 })
  );
  lowerBand.rotation.x = Math.PI / 2; lowerBand.position.y = -0.78; group.add(lowerBand);

  // 3. Baked Pelennor / Isengard ground plane
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(39, 56),
    new THREE.MeshBasicMaterial({ map: getChamberFloorTexture('senhor-dos-aneis') })
  );
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.16; group.add(floor);

  // 4. Flanking Gondor white-marble pillars (South/+Z) & sharp obsidian Orthanc monoliths (North/-Z)
  const gondorMat = new THREE.MeshStandardMaterial({ color: 0xf4f2ec, map: marbleMaps.map, roughness: 0.32, metalness: 0.08 });
  const silverMat = new THREE.MeshStandardMaterial({ color: 0xdce4ee, metalness: 0.86, roughness: 0.22 });
  const obsidianMat = new THREE.MeshStandardMaterial({ color: 0x1e2028, bumpMap: basaltMaps.bumpMap, bumpScale: 0.03, roughness: 0.42, metalness: 0.48 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x252830, metalness: 0.8, roughness: 0.38 });
  const warmGlow = getGlowTexture('rgba(255,244,204,1)', 'rgba(182,216,255,0.42)');
  const fireGlow = getGlowTexture('rgba(255,176,92,1)', 'rgba(255,68,18,0.48)');
  const braziers = [];

  for (const a of [Math.PI * 0.09, Math.PI * 0.22, Math.PI * 0.78, Math.PI * 0.91]) {
    const r = 16.0;
    const col = new THREE.Group();
    col.position.set(Math.cos(a) * r, -1.12, Math.sin(a) * r);
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.7, 1.3), gondorMat);
    base.position.y = 0.35; col.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 10.6, 8), gondorMat);
    shaft.position.y = 5.95; col.add(shaft);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.44, 0.65, 8), silverMat);
    cap.position.y = 11.45; col.add(cap);
    group.add(col);
  }
  for (const a of [-Math.PI * 0.09, -Math.PI * 0.21, -Math.PI * 0.79, -Math.PI * 0.91]) {
    const r = 16.4;
    const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.78, 12.2, 4), obsidianMat);
    ob.position.set(Math.cos(a) * r, 4.9, Math.sin(a) * r);
    ob.rotation.y = Math.PI / 4;
    group.add(ob);
  }

  for (const [bx, bz, idx] of [[-9.2, 5.8, 0], [-4.4, 9.6, 1], [4.4, 9.6, 2], [9.2, 5.8, 3]]) {
    const br = makeBrazier(1.3, gondorMat, silverMat, 0xffe49c, warmGlow, idx * 1.1);
    br.group.position.set(bx, -1.1, bz); group.add(br.group); braziers.push(br);
  }
  for (const [bx, bz, idx] of [[-9.2, -5.8, 4], [-4.4, -9.6, 5], [4.4, -9.6, 6], [9.2, -5.8, 7]]) {
    const br = makeBrazier(1.35, obsidianMat, ironMat, 0xff6b1e, fireGlow, idx * 1.3);
    br.group.position.set(bx, -1.1, bz); group.add(br.group); braziers.push(br);
  }

  const sunLight = new THREE.PointLight(0xffe9b8, 34, 30, 1.3);
  sunLight.position.set(0, 6.8, 12); group.add(sunLight);
  const stormLight = new THREE.PointLight(0xff6b2b, 28, 30, 1.3);
  stormLight.position.set(0, 5.8, -12); group.add(stormLight);

  // 5. Drifting white-tree petals/pollen (South) & Isengard forge embers (North)
  const petalCount = 70;
  const petalPos = new Float32Array(petalCount * 3);
  for (let i = 0; i < petalCount; i++) {
    petalPos[i * 3] = (Math.random() - 0.5) * 26;
    petalPos[i * 3 + 1] = 0.5 + Math.random() * 10;
    petalPos[i * 3 + 2] = 2 + Math.random() * 15;
  }
  const petalGeo = new THREE.BufferGeometry();
  petalGeo.setAttribute('position', new THREE.BufferAttribute(petalPos, 3));
  group.add(new THREE.Points(petalGeo, new THREE.PointsMaterial({ color: 0xfff4d6, size: 0.13, transparent: true, opacity: 0.85, depthWrite: false })));

  const emberCount = 85;
  const emberPos = new Float32Array(emberCount * 3);
  for (let i = 0; i < emberCount; i++) {
    emberPos[i * 3] = (Math.random() - 0.5) * 24;
    emberPos[i * 3 + 1] = Math.random() * 10;
    emberPos[i * 3 + 2] = -18 + Math.random() * 16;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  group.add(new THREE.Points(emberGeo, new THREE.PointsMaterial({ color: 0xff7c2e, size: 0.11, transparent: true, opacity: 0.82, depthWrite: false, blending: THREE.AdditiveBlending })));

  return (time, dt, { advantage = 0, inCheck = false } = {}) => {
    const bias = Math.max(-1, Math.min(1, advantage / 9));
    sunLight.intensity = 34 + bias * 12;
    stormLight.intensity = (28 - bias * 12) * (inCheck ? 1.45 : 1.0) + Math.sin(time * 4.2) * 2.2;
    stormArc.material.emissiveIntensity = 0.78 + Math.sin(time * 2.9) * 0.22 + (inCheck ? 0.55 : 0);

    for (const b of braziers) {
      const flick = 0.88 + Math.sin(time * 6.5 + b.phase) * 0.1;
      b.flame.scale.set(1, flick, 1);
      b.sprite.scale.set(1.35 * b.scale * flick, 1.55 * b.scale * flick, 1);
    }
    const pp = petalGeo.attributes.position.array;
    for (let i = 0; i < petalCount; i++) {
      pp[i * 3 + 1] -= dt * 0.26;
      pp[i * 3] += Math.sin(time * 0.9 + i) * dt * 0.25;
      if (pp[i * 3 + 1] < 0) pp[i * 3 + 1] = 10 + Math.random() * 2;
    }
    petalGeo.attributes.position.needsUpdate = true;

    const ep = emberGeo.attributes.position.array;
    for (let i = 0; i < emberCount; i++) {
      ep[i * 3 + 1] += dt * (0.48 + (i % 4) * 0.12);
      ep[i * 3] += Math.cos(time * 1.3 + i) * dt * 0.18;
      if (ep[i * 3 + 1] > 11.5) ep[i * 3 + 1] = -0.2;
    }
    emberGeo.attributes.position.needsUpdate = true;
  };
}

function buildMonumentValley(group) {
  // 1. Seamless 360-degree Monument Valley golden-sunset canyon panorama
  // Framed at y=1.4 so the iconic red-rock mesas and sunset sky sit cleanly behind the board even from the elevated camera!
  addPanoramicCylinder(group, './themes/faroeste/backdrop-pano.jpg', {
    radius: 32, height: 24, y: 1.4, repeatX: 2, mirror: true, rotY: Math.PI * 0.5, tint: 0xffefe0, fallbackColor: 0x3b2016,
  });

  // Warm sunset-twilight dome overhead
  const skyCap = new THREE.Mesh(
    new THREE.SphereGeometry(36, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.44),
    new THREE.MeshBasicMaterial({ color: 0x522d31, side: THREE.BackSide, fog: false })
  );
  skyCap.position.y = 7.2;
  group.add(skyCap);

  const woodMaps = getStoneMaps('sandstone', 91);
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x4b2f1d, map: woodMaps.map, bumpMap: woodMaps.bumpMap, bumpScale: 0.03, roughness: 0.78, metalness: 0.04 });
  const railWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3a23, bumpMap: woodMaps.bumpMap, bumpScale: 0.025, roughness: 0.74, metalness: 0.04 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9964c, metalness: 0.84, roughness: 0.28 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x2b2420, metalness: 0.78, roughness: 0.42 });
  const cactusMat = new THREE.MeshStandardMaterial({ color: 0x384d2d, roughness: 0.86, metalness: 0.02 });
  const warmGlow = getGlowTexture('rgba(255,238,185,1)', 'rgba(255,152,48,0.48)');

  // 2. Elevated weathered frontier wooden veranda deck beneath the board table
  const deck = new THREE.Mesh(
    new THREE.CylinderGeometry(7.9, 8.35, 0.65, 48),
    darkWoodMat
  );
  deck.position.y = -0.82;
  deck.receiveShadow = true;
  group.add(deck);

  const deckRim = new THREE.Mesh(
    new THREE.TorusGeometry(7.94, 0.075, 8, 56),
    ironMat
  );
  deckRim.rotation.x = Math.PI / 2;
  deckRim.position.y = -0.5;
  group.add(deckRim);

  const brassBand = new THREE.Mesh(
    new THREE.TorusGeometry(8.16, 0.042, 8, 56),
    brassMat
  );
  brassBand.rotation.x = Math.PI / 2;
  brassBand.position.y = -0.78;
  group.add(brassBand);

  // 3. Desert floor & veranda planks plane
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(36, 56),
    new THREE.MeshBasicMaterial({ map: getChamberFloorTexture('faroeste') })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.16;
  group.add(floor);

  // 4. 4 weathered timber veranda posts on the outer left/right flanks with gently swaying brass kerosene lanterns
  // (leaves the central Monument Valley sunset mesas completely unobstructed!)
  const hangingLanterns = [];
  let li = 0;
  for (const angle of [-Math.PI * 0.14, Math.PI * 0.14, Math.PI * 0.86, Math.PI * 1.14]) {
    const r = 15.0;
    const px = Math.cos(angle) * r;
    const pz = Math.sin(angle) * r;
    const post = new THREE.Group();
    post.position.set(px, -1.12, pz);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.5, 0.95), ironMat);
    base.position.y = 0.25; post.add(base);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.56, 11.2, 0.56), darkWoodMat);
    beam.position.y = 5.8; post.add(beam);

    // Horizontal bracket arm pointing inward toward the veranda
    const inwardYaw = Math.atan2(-px, -pz);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.85), railWoodMat);
    arm.position.set(Math.sin(inwardYaw) * 0.9, 5.2, Math.cos(inwardYaw) * 0.9);
    arm.rotation.y = inwardYaw;
    post.add(arm);

    const pivot = new THREE.Group();
    pivot.position.set(Math.sin(inwardYaw) * 1.55, 5.1, Math.cos(inwardYaw) * 1.55);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 6), ironMat);
    chain.position.y = -0.28; pivot.add(chain);

    const lan = makeWesternLantern(1.45, brassMat, ironMat, warmGlow, li++ * 1.3);
    lan.group.position.y = -1.2;
    pivot.add(lan.group);
    post.add(pivot);
    hangingLanterns.push({ pivot, lan, phase: li * 1.1 });

    group.add(post);
  }

  // 4b. 8 weathered frontier veranda railing posts with warm kerosene lanterns ringing the terrace (r=10.6)
  const deckLanterns = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 10.6;
    const pGroup = new THREE.Group();
    pGroup.position.set(Math.cos(a) * r, -1.12, Math.sin(a) * r);
    const stub = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.35, 0.32), darkWoodMat);
    stub.position.y = 0.68; pGroup.add(stub);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.10, 0.42), ironMat);
    cap.position.y = 1.38; pGroup.add(cap);
    const lan = makeWesternLantern(1.18, brassMat, ironMat, warmGlow, i * 1.15);
    lan.group.position.y = 1.43;
    pGroup.add(lan.group);
    group.add(pGroup);
    deckLanterns.push(lan);
  }

  // 5. Sculpted 3D saguaro cacti on the outer desert flanks for subtle 3D parallax
  const makeSaguaro = (x, z, scale = 1.0, rotY = 0) => {
    const c = new THREE.Group();
    c.position.set(x, -1.12, z);
    c.rotation.y = rotY;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * scale, 0.30 * scale, 4.4 * scale, 9), cactusMat);
    trunk.position.y = 2.2 * scale; c.add(trunk);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24 * scale, 8, 6), cactusMat);
    cap.position.y = 4.4 * scale; c.add(cap);
    const armL1 = new THREE.Mesh(new THREE.CylinderGeometry(0.17 * scale, 0.19 * scale, 0.95 * scale, 8), cactusMat);
    armL1.rotation.z = Math.PI / 2; armL1.position.set(-0.55 * scale, 2.3 * scale, 0); c.add(armL1);
    const armL2 = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.18 * scale, 1.65 * scale, 8), cactusMat);
    armL2.position.set(-0.95 * scale, 3.05 * scale, 0); c.add(armL2);
    const armR1 = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.18 * scale, 0.85 * scale, 8), cactusMat);
    armR1.rotation.z = Math.PI / 2; armR1.position.set(0.5 * scale, 1.75 * scale, 0); c.add(armR1);
    const armR2 = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * scale, 0.17 * scale, 1.35 * scale, 8), cactusMat);
    armR2.position.set(0.86 * scale, 2.38 * scale, 0); c.add(armR2);
    group.add(c);
  };
  makeSaguaro(-18.5, -10.5, 1.15, 0.4);
  makeSaguaro(19.2, -9.2, 1.0, -0.6);
  makeSaguaro(-17.8, 12.0, 0.95, 1.2);
  makeSaguaro(18.6, 11.4, 1.1, -1.4);

  // Warm golden desert sunset bounce lights (auto-disabled in Low mode)
  const sunsetLight = new THREE.PointLight(0xffa74d, 34, 34, 1.3);
  sunsetLight.position.set(-7.5, 6.2, -11.5);
  group.add(sunsetLight);
  const lanternFill = new THREE.PointLight(0xffcb78, 24, 28, 1.35);
  lanternFill.position.set(7.5, 5.2, 9.5);
  group.add(lanternFill);

  // 6. Golden sunlit desert dust motes drifting across the canyon breeze
  const dustCount = 95;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 28;
    dustPos[i * 3 + 1] = 0.2 + Math.random() * 9.5;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 26;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  group.add(new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0xf9cf80, size: 0.11, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending,
  })));

  return (time, dt, { inCheck = false } = {}) => {
    sunsetLight.intensity = (inCheck ? 42 : 34) + Math.sin(time * 2.1) * 2.5;
    lanternFill.intensity = 24 + Math.cos(time * 4.6) * 2.0;

    for (const h of hangingLanterns) {
      h.pivot.rotation.z = Math.sin(time * 1.15 + h.phase) * 0.045;
      h.pivot.rotation.x = Math.cos(time * 0.85 + h.phase) * 0.025;
      const flick = 0.9 + Math.sin(time * 7.2 + h.lan.phase) * 0.09;
      h.lan.flame.scale.set(1, flick, 1);
      h.lan.sprite.scale.set(1.25 * h.lan.scale * flick, 1.35 * h.lan.scale * flick, 1);
    }
    for (const dl of deckLanterns) {
      const flick = 0.9 + Math.sin(time * 6.8 + dl.phase) * 0.09;
      dl.flame.scale.set(1, flick, 1);
      dl.sprite.scale.set(1.25 * dl.scale * flick, 1.35 * dl.scale * flick, 1);
    }

    const dp = dustGeo.attributes.position.array;
    for (let i = 0; i < dustCount; i++) {
      dp[i * 3] += dt * (0.38 + (i % 4) * 0.08);
      dp[i * 3 + 1] += Math.sin(time * 0.8 + i) * dt * 0.12;
      if (dp[i * 3] > 14) dp[i * 3] = -14;
      if (dp[i * 3 + 1] < 0.2) dp[i * 3 + 1] = 9.0;
    }
    dustGeo.attributes.position.needsUpdate = true;
  };
}

export function createEnvironment(theme, { showEnvironment = true } = {}) {
  const root = new THREE.Group();
  root.name = `env-${theme.id}`;
  const isClassic = theme.environment.type === 'classic';

  const { group: boardGroup, tileMeshes, cornerFlames } = isClassic
    ? buildClassicBoard(theme)
    : buildBoard(theme);
  root.add(boardGroup);

  const worldGroup = new THREE.Group();
  worldGroup.name = 'env-world';
  root.add(worldGroup);

  let worldBuilt = false;
  let updateWorld = null;
  let envVisible = !isClassic && Boolean(showEnvironment);

  const ensureWorld = () => {
    if (worldBuilt || isClassic) return;
    worldBuilt = true;
    const envType = theme.environment.type;
    updateWorld = envType === 'split-horizon'
      ? buildSplitHorizon(worldGroup)
      : envType === 'pelennor-horizon'
        ? buildPelennorHorizon(worldGroup)
        : envType === 'monument-valley'
          ? buildMonumentValley(worldGroup)
          : buildGothicChamber(worldGroup);
  };

  const setEnvironmentVisible = (visible) => {
    envVisible = !isClassic && Boolean(visible);
    if (envVisible) ensureWorld();
    worldGroup.visible = envVisible;
    for (const b of cornerFlames) {
      b.group.visible = envVisible;
    }
  };

  setEnvironmentVisible(envVisible);

  const dispose = () => {
    const geoms = new Set();
    const mats = new Set();
    root.traverse((obj) => {
      if (obj.geometry) geoms.add(obj.geometry);
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else mats.add(obj.material);
      }
    });
    for (const m of mats) {
      m.userData.disposed = true;
      for (const k of ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
        if (m[k]?.userData?.ownedByEnv) m[k].dispose();
      }
      m.dispose();
    }
    for (const g of geoms) g.dispose();
  };

  return {
    root,
    tileMeshes,
    setEnvironmentVisible,
    dispose,
    update: (time, dt, state) => {
      if (!envVisible) return;
      for (const b of cornerFlames) {
        const flick = 0.88 + Math.sin(time * 8.1 + b.phase) * 0.1;
        b.flame.scale.set(1, flick, 1);
        b.sprite.scale.set(1.35 * b.scale * flick, 1.55 * b.scale * flick, 1);
      }
      updateWorld?.(time, dt, state);
    },
  };
}
