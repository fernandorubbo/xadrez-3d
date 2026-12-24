import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PIECE_HEIGHTS } from '../themes/index.js';
import { getStoneMaps } from './textures.js';
import { WEAPON_ANCHORS } from './weaponAnchors.js';

const materialCache = new Map();
const glbCache = new Map(); // glbUrl -> Promise<THREE.Group | null>
const glbResolved = new Map(); // glbUrl -> THREE.Group
const cutoutCache = new Map(); // key -> Promise<boolean>
const cutoutResolved = new Map(); // key -> { front: THREE.Texture, back: THREE.Texture }
const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

let activeThemeId = null;
let sharedContactGeo = null;
let sharedContactMat = null;
let classicAssets = null; // { geoms: { p,r,b,q,k,n }, mats: { w, b } }
const luxuryAssetsCache = new Map(); // themeId -> { geoms, mats }

function disposeMaterialWithMaps(mat, includeMaps = true) {
  if (!mat) return;
  if (includeMaps) {
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'bumpMap', 'alphaMap']) {
      if (mat[k] && typeof mat[k].dispose === 'function' && !mat[k].userData?.cachedInTextures) {
        mat[k].dispose();
      }
    }
  }
  mat.dispose();
}

function disposeObjectTree(root, includeMaps = true) {
  const geoms = new Set();
  const mats = new Set();
  root.traverse((child) => {
    if (child.isSkinnedMesh && child.skeleton) child.skeleton.dispose();
    if (child.geometry) geoms.add(child.geometry);
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => mats.add(m));
      else mats.add(child.material);
    }
  });
  for (const m of mats) disposeMaterialWithMaps(m, includeMaps);
  for (const g of geoms) g.dispose();
}

export function setActivePieceTheme(themeId) {
  activeThemeId = themeId;
}

/** Releases per-instance GPU resources (cloned Skeleton bone textures, non-shared standee/procedural meshes). */
export function disposePieceInstance(root) {
  if (!root) return;
  const geoms = new Set();
  const mats = new Set();
  const rig = root.userData?.rig;
  const sharesTemplate = Boolean(rig?.isGlb || rig?.isClassic || rig?.isLuxuryStaunton);
  root.traverse((child) => {
    if (child.isSkinnedMesh && child.skeleton) child.skeleton.dispose();
    if (child.userData?.shared) return;
    if (sharesTemplate) return;
    if (child.geometry) geoms.add(child.geometry);
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => mats.add(m));
      else mats.add(child.material);
    }
  });
  for (const m of mats) {
    if (!m.userData?.shared) m.dispose(); // Shared faction materials belong to materialCache
  }
  for (const g of geoms) g.dispose();
}

/** Releases only the GLB or cutout assets of `themeId` when switching between 3D and 2.5D. */
export function disposeStyleAssets(themeId, dropStyle) {
  if (!themeId) return;
  if (dropStyle === '3d') {
    const urlNeedle = `/themes/${themeId}/`;
    for (const [url, scene] of Array.from(glbResolved.entries())) {
      if (url.includes(urlNeedle)) {
        disposeObjectTree(scene, true);
        glbResolved.delete(url);
        glbCache.delete(url);
      }
    }
    for (const url of Array.from(glbCache.keys())) {
      if (url.includes(urlNeedle)) glbCache.delete(url);
    }
  } else if (dropStyle === 'standee') {
    const keyPrefix = `${themeId}:`;
    for (const [key, pair] of Array.from(cutoutResolved.entries())) {
      if (key.startsWith(keyPrefix)) {
        pair.front?.dispose();
        pair.back?.dispose();
        cutoutResolved.delete(key);
        cutoutCache.delete(key);
      }
    }
    for (const key of Array.from(cutoutCache.keys())) {
      if (key.startsWith(keyPrefix)) cutoutCache.delete(key);
    }
  }
}

/** Releases all cached GLB templates, textures, cutouts, and materials belonging to `themeId`. */
export function disposeThemeAssets(themeId) {
  if (!themeId) return;
  if (themeId === 'classico' && classicAssets) {
    Object.values(classicAssets.geoms).forEach((g) => g.dispose());
    Object.values(classicAssets.mats).forEach((m) => m.dispose());
    classicAssets = null;
  }
  if (luxuryAssetsCache.has(themeId)) {
    const bag = luxuryAssetsCache.get(themeId);
    Object.values(bag.geoms).forEach((g) => g?.dispose?.());
    Object.values(bag.mats).forEach((m) => m?.dispose?.());
    luxuryAssetsCache.delete(themeId);
  }
  const urlNeedle = `/themes/${themeId}/`;
  for (const [url, scene] of Array.from(glbResolved.entries())) {
    if (url.includes(urlNeedle)) {
      disposeObjectTree(scene, true);
      glbResolved.delete(url);
      glbCache.delete(url);
    }
  }
  for (const url of Array.from(glbCache.keys())) {
    if (url.includes(urlNeedle)) glbCache.delete(url);
  }
  const keyPrefix = `${themeId}:`;
  for (const [key, pair] of Array.from(cutoutResolved.entries())) {
    if (key.startsWith(keyPrefix)) {
      pair.front?.dispose();
      pair.back?.dispose();
      cutoutResolved.delete(key);
      cutoutCache.delete(key);
    }
  }
  for (const key of Array.from(cutoutCache.keys())) {
    if (key.startsWith(keyPrefix)) cutoutCache.delete(key);
  }
  for (const [key, matBag] of Array.from(materialCache.entries())) {
    if (key.startsWith(keyPrefix)) {
      for (const m of Object.values(matBag)) {
        if (m && typeof m.dispose === 'function') m.dispose(); // stone maps released by disposeTextureCache()
      }
      materialCache.delete(key);
    }
  }
}

export function preloadThemeCutouts(theme, onLoaded) {
  if (!theme || theme.isClassic || theme.pieceModel === 'luxury-staunton') return;
  for (const color of ['w', 'b']) {
    for (const type of ['k', 'q', 'r', 'b', 'n', 'p']) {
      const cutKey = theme.pieces[color]?.[type]?.cutoutKey || `${color}_${type}`;
      const key = `${theme.id}:${cutKey}`;
      if (cutoutCache.has(key)) continue;
      const frontUrl = `./themes/${theme.id}/cutouts/${cutKey}_front.webp`;
      const backUrl = `./themes/${theme.id}/cutouts/${cutKey}_back.webp`;
      const loadTex = (url) => new Promise((resolve) => {
        texLoader.load(
          url,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 4;
            resolve(tex);
          },
          undefined,
          () => resolve(null)
        );
      });
      const promise = Promise.all([loadTex(frontUrl), loadTex(backUrl)]).then(([front, back]) => {
        if (activeThemeId && activeThemeId !== theme.id) {
          front?.dispose();
          back?.dispose();
          return false;
        }
        if (front && back) {
          cutoutResolved.set(key, { front, back });
          if (onLoaded) onLoaded(theme.id, color, type);
          return true;
        }
        front?.dispose();
        back?.dispose();
        return false;
      });
      cutoutCache.set(key, promise);
    }
  }
}

export function preloadThemeModels(theme, onLoaded) {
  if (!theme || theme.isClassic || theme.pieceModel === 'luxury-staunton') return;
  for (const color of ['w', 'b']) {
    for (const type of ['k', 'q', 'r', 'b', 'n', 'p']) {
      const url = theme.pieces[color]?.[type]?.glbUrl;
      if (!url || glbCache.has(url)) continue;
      const promise = new Promise((resolve) => {
        gltfLoader.load(
          url,
          (gltf) => {
            const scene = gltf.scene || gltf.scenes?.[0];
            if (!scene) { resolve(null); return; }
            if (activeThemeId && activeThemeId !== theme.id) {
              disposeObjectTree(scene, true);
              resolve(null);
              return;
            }
            scene.traverse((child) => {
              if (child.isMesh && child.material) {
                child.castShadow = true;
                child.receiveShadow = true;
                const oldMat = child.material;
                const mat = oldMat.clone();
                oldMat.dispose();
                if (mat.isMeshStandardMaterial) {
                  // Keep baked PBR / hand-painted textures crisp and vivid without an HDRI
                  mat.roughness = THREE.MathUtils.clamp(mat.roughness ?? 0.62, 0.42, 0.68);
                  mat.metalness = Math.min(0.24, mat.metalness ?? 0.06);
                  if (color === 'b') {
                    mat.emissive = new THREE.Color(0x161a22);
                    mat.emissiveIntensity = 0.22;
                  }
                }
                child.material = mat;
              }
            });
            glbResolved.set(url, scene);
            if (onLoaded) onLoaded(theme.id, color, type);
            resolve(scene);
          },
          undefined,
          () => resolve(null) // Graceful fallback to procedural rig
        );
      });
      glbCache.set(url, promise);
    }
  }
}

function getFactionMaterials(theme, color) {
  const key = `${theme.id}:${color}`;
  if (materialCache.has(key)) return materialCache.get(key);

  const fac = theme.factions[color];
  const pal = fac.palette;
  const maps = getStoneMaps(fac.textureStyle, color === 'w' ? 101 : 202);

  const stone = new THREE.MeshStandardMaterial({
    color: pal.primary,
    map: maps.map,
    bumpMap: maps.bumpMap,
    bumpScale: 0.014,
    roughness: fac.roughness,
    metalness: fac.metalness,
    ...(maps.emissiveMap
      ? { emissive: pal.emissive, emissiveMap: maps.emissiveMap, emissiveIntensity: 0.45 }
      : (color === 'b' ? { emissive: 0x161a22, emissiveIntensity: 0.32 } : {})),
  });

  const secondary = new THREE.MeshStandardMaterial({
    color: pal.secondary,
    map: maps.map,
    bumpMap: maps.bumpMap,
    bumpScale: 0.01,
    roughness: Math.min(0.85, fac.roughness + 0.1),
    metalness: fac.metalness,
  });

  const metal = new THREE.MeshStandardMaterial({
    color: pal.metal,
    roughness: 0.28,
    metalness: 0.84,
  });

  const silver = new THREE.MeshStandardMaterial({
    color: pal.silver ?? (color === 'w' ? 0xd2d8e0 : 0x9aa2ab),
    roughness: 0.26,
    metalness: 0.86,
  });

  const bone = new THREE.MeshStandardMaterial({
    color: pal.bone ?? 0xd7d0c0,
    roughness: 0.62,
    metalness: 0.05,
  });

  const pedestal = new THREE.MeshStandardMaterial({
    color: pal.pedestal,
    map: maps.map,
    bumpMap: maps.bumpMap,
    bumpScale: 0.012,
    roughness: 0.44,
    metalness: fac.metalness * 0.7,
  });

  const ring = new THREE.MeshStandardMaterial({
    color: pal.ring,
    roughness: 0.26,
    metalness: 0.82,
    ...(theme.id === 'aneis-do-poder' && color === 'b' ? { emissive: pal.emissive, emissiveIntensity: 0.55 } : {}),
  });

  const glow = new THREE.MeshStandardMaterial({
    color: pal.accent,
    emissive: pal.emissive,
    emissiveIntensity: 1.8,
    roughness: 0.15,
    metalness: 0.1,
  });

  const gem = new THREE.MeshStandardMaterial({
    color: pal.gem ?? pal.accent,
    emissive: pal.gem ?? pal.emissive,
    emissiveIntensity: 1.9,
    roughness: 0.1,
    metalness: 0.1,
  });

  const mats = { stone, secondary, metal, silver, bone, pedestal, ring, glow, gem };
  for (const m of Object.values(mats)) {
    if (m) m.userData.shared = true;
  }
  materialCache.set(key, mats);
  return mats;
}

function addShadows(obj) {
  obj.traverse((child) => {
    if (child.isMesh && !child.material?.isMeshBasicMaterial) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function makeLathe(points, segments = 18) {
  return new THREE.LatheGeometry(
    points.map(([x, y]) => new THREE.Vector2(Math.max(0.002, x), y)),
    segments
  );
}

function buildPedestal(mats, radius = 0.37, height = 0.18, glowingCollar = false) {
  const g = new THREE.Group();
  const profile = [
    [radius, 0],
    [radius, 0.04],
    [radius * 0.94, 0.055],
    [radius * 0.9, 0.095],
    [radius * 0.82, 0.12],
    [radius * 0.82, 0.155],
    [radius * 0.74, height],
    [0.01, height],
  ];
  const base = new THREE.Mesh(makeLathe(profile, 22), mats.pedestal);
  g.add(base);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.86, 0.018, 8, 28),
    glowingCollar ? mats.glow : mats.ring
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.115;
  g.add(ring);

  return g;
}

function makeSword(mats, { length = 0.95, width = 0.042, curved = false, glowingEdge = false, silverBlade = true } = {}) {
  const g = new THREE.Group();
  // Grip & pommel
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.17, 6), mats.secondary);
  grip.position.y = -0.02;
  g.add(grip);
  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), mats.metal);
  pommel.position.y = -0.11;
  g.add(pommel);
  // Crossguard
  const guard = new THREE.Mesh(new THREE.BoxGeometry(width * 4.4, 0.032, 0.038), mats.metal);
  guard.position.y = 0.07;
  g.add(guard);

  // Blade
  const shape = new THREE.Shape();
  shape.moveTo(-width, 0);
  if (curved) {
    shape.quadraticCurveTo(-width * 0.9, length * 0.55, width * 0.85, length);
    shape.quadraticCurveTo(width * 1.4, length * 0.52, width, 0);
  } else {
    shape.lineTo(-width * 0.65, length * 0.82);
    shape.lineTo(0, length);
    shape.lineTo(width * 0.65, length * 0.82);
    shape.lineTo(width, 0);
  }
  shape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.016, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 });
  bladeGeo.translate(0, 0, -0.008);
  const blade = new THREE.Mesh(bladeGeo, silverBlade ? mats.silver : mats.metal);
  blade.position.y = 0.08;
  g.add(blade);

  if (glowingEdge) {
    const rune = new THREE.Mesh(new THREE.BoxGeometry(width * 0.25, length * 0.72, 0.032), mats.glow);
    rune.position.set(curved ? width * 0.25 : 0, 0.08 + length * 0.4, 0);
    g.add(rune);
  }
  return g;
}

function makeShield(mats, { style = 'heater', scale = 1.0, material = null } = {}) {
  const s = new THREE.Shape();
  if (style === 'leaf') {
    s.moveTo(0, 0.28);
    s.quadraticCurveTo(0.18, 0.14, 0.13, -0.08);
    s.quadraticCurveTo(0.06, -0.22, 0, -0.28);
    s.quadraticCurveTo(-0.06, -0.22, -0.13, -0.08);
    s.quadraticCurveTo(-0.18, 0.14, 0, 0.28);
  } else if (style === 'jagged') {
    s.moveTo(-0.15, 0.2);
    s.lineTo(0.0, 0.24);
    s.lineTo(0.17, 0.17);
    s.lineTo(0.14, -0.08);
    s.lineTo(0.02, -0.24);
    s.lineTo(-0.13, -0.1);
    s.closePath();
  } else {
    s.moveTo(-0.15, 0.2);
    s.lineTo(0.15, 0.2);
    s.lineTo(0.14, -0.02);
    s.quadraticCurveTo(0.1, -0.17, 0, -0.24);
    s.quadraticCurveTo(-0.1, -0.17, -0.14, -0.02);
    s.closePath();
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 });
  geo.translate(0, 0, -0.015);
  const g = new THREE.Group();
  const body = new THREE.Mesh(geo, material || mats.stone);
  g.add(body);
  const boss = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), mats.metal);
  boss.position.z = 0.028;
  g.add(boss);
  g.scale.setScalar(scale);
  return g;
}

function makeCrown(mats, { points = 5, radius = 0.125, height = 0.18, jagged = false, gemMat = null } = {}) {
  const g = new THREE.Group();
  const band = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.05, radius * 0.96, 0.06, 14, 1, false), mats.metal);
  g.add(band);
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const isFront = i === 0;
    const h = height * (isFront ? 1.25 : jagged ? 0.85 + (i % 2) * 0.35 : 0.92);
    const spike = new THREE.Mesh(
      new THREE.ConeGeometry(radius * (jagged ? 0.22 : 0.28), h, 4),
      mats.metal
    );
    spike.position.set(Math.sin(a) * radius * 0.92, 0.02 + h / 2, Math.cos(a) * radius * 0.92);
    spike.rotation.y = a;
    if (jagged) spike.rotation.x = 0.18;
    g.add(spike);
  }
  if (gemMat) {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), gemMat);
    gem.position.set(0, 0.035, radius * 1.05);
    g.add(gem);
  }
  return g;
}

function makeCape(mats, { width = 0.42, height = 0.92, flare = 0.14, jagged = false, mat = null } = {}) {
  const s = new THREE.Shape();
  s.moveTo(-width * 0.42, height);
  s.lineTo(width * 0.42, height);
  s.quadraticCurveTo(width * 0.54 + flare, height * 0.35, width * 0.52 + flare, 0);
  if (jagged) {
    s.lineTo(width * 0.2, 0.11);
    s.lineTo(0, -0.02);
    s.lineTo(-width * 0.2, 0.12);
    s.lineTo(-(width * 0.52 + flare), 0);
  } else {
    s.quadraticCurveTo(0, -0.04, -(width * 0.52 + flare), 0);
  }
  s.quadraticCurveTo(-(width * 0.54 + flare), height * 0.35, -width * 0.42, height);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.036, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 });
  geo.translate(0, 0, -0.018);
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(geo, mat || mats.secondary);
  g.add(mesh);
  // Regal embossed metallic back crest stripe (looks awesome from the player's camera behind their own pieces!)
  if (height > 0.6) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.036, height * 0.72, 0.016), mats.metal);
    stripe.position.set(0, height * 0.52, -0.028);
    g.add(stripe);
    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), mats.metal);
    diamond.scale.set(0.9, 1.35, 0.25);
    diamond.position.set(0, height * 0.68, -0.032);
    g.add(diamond);
  }
  g.rotation.x = -0.08;
  return g;
}

function makeMount(mats, { isWarg = false, winged = false, eyeGlow = false } = {}) {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  if (isWarg) {
    // Fierce crouching/leaping wolf-warg silhouette (oriented along +X, rotated later to +Z)
    s.moveTo(-0.34, 0.2);
    s.quadraticCurveTo(-0.18, 0.42, 0.08, 0.46); // muscular shoulders
    s.lineTo(0.24, 0.56); // ears/head
    s.lineTo(0.42, 0.44); // snout
    s.lineTo(0.32, 0.34); // jaw
    s.lineTo(0.18, 0.3);  // chest
    s.lineTo(0.34, 0.12); // foreleg forward
    s.lineTo(0.26, 0.06);
    s.lineTo(0.08, 0.22); // belly
    s.lineTo(-0.14, 0.2);
    s.lineTo(-0.28, 0.02); // hind leg
    s.lineTo(-0.36, 0.06);
    s.quadraticCurveTo(-0.46, 0.14, -0.34, 0.2); // tail root
  } else {
    // Noble rearing armored warhorse silhouette
    s.moveTo(-0.26, 0.02);
    s.lineTo(-0.14, 0.02);
    s.lineTo(-0.08, 0.24); // belly
    s.lineTo(0.14, 0.34);  // chest
    s.lineTo(0.32, 0.22);  // raised foreleg
    s.lineTo(0.36, 0.3);
    s.lineTo(0.22, 0.48);  // throat
    s.lineTo(0.35, 0.62);  // muzzle
    s.lineTo(0.29, 0.72);  // forehead
    s.lineTo(0.2, 0.79);   // ears
    s.quadraticCurveTo(0.04, 0.72, 0.02, 0.5); // arched neck & mane
    s.lineTo(-0.18, 0.44); // back
    s.quadraticCurveTo(-0.34, 0.38, -0.36, 0.18); // hindquarters
    s.lineTo(-0.26, 0.02);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelSize: 0.042, bevelThickness: 0.042, bevelSegments: 2 });
  geo.translate(0, 0, -0.11);
  // Rotate so +X (forward) points along +Z
  geo.rotateY(-Math.PI / 2);
  const body = new THREE.Mesh(geo, mats.stone);
  g.add(body);

  // Tail
  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.065, isWarg ? 0.3 : 0.38, 6),
    mats.secondary
  );
  tail.position.set(0, isWarg ? 0.2 : 0.22, -0.34);
  tail.rotation.x = isWarg ? -1.1 : -0.45;
  g.add(tail);

  // Armored chest barding plate
  const barding = new THREE.Mesh(
    new THREE.BoxGeometry(0.27, 0.16, 0.2),
    mats.metal
  );
  barding.position.set(0, isWarg ? 0.36 : 0.42, 0.16);
  barding.rotation.x = 0.35;
  g.add(barding);

  // Glowing eyes
  if (eyeGlow) {
    const eyeGeo = new THREE.SphereGeometry(0.018, 6, 6);
    for (const sx of [-0.075, 0.075]) {
      const eye = new THREE.Mesh(eyeGeo, mats.glow);
      eye.position.set(sx, isWarg ? 0.48 : 0.68, isWarg ? 0.3 : 0.28);
      g.add(eye);
    }
  }

  let leftWing = null;
  let rightWing = null;
  if (winged) {
    const makeWing = (side) => {
      const ws = new THREE.Shape();
      ws.moveTo(0, 0);
      ws.lineTo(-0.34, 0.24);
      ws.lineTo(-0.48, 0.08);
      ws.lineTo(-0.36, -0.06);
      ws.lineTo(-0.22, 0.02);
      ws.lineTo(-0.14, -0.1);
      ws.closePath();
      const wg = new THREE.ExtrudeGeometry(ws, { depth: 0.02, bevelEnabled: false });
      wg.rotateY(Math.PI / 2);
      const m = new THREE.Mesh(wg, mats.secondary);
      const pivot = new THREE.Group();
      pivot.add(m);
      pivot.position.set(side * 0.16, 0.46, 0.02);
      pivot.rotation.y = side * 0.38;
      pivot.rotation.z = side * -0.22;
      return pivot;
    };
    leftWing = makeWing(-1);
    rightWing = makeWing(1);
    g.add(leftWing, rightWing);
  }

  return { group: g, leftWing, rightWing };
}

function buildKing(theme, color, mats) {
  const isHP = theme.id === 'harry-potter';
  const isW = color === 'w';
  const body = new THREE.Group();

  // Flowing sculpted robe / layered armor torso
  const robe = new THREE.Mesh(
    makeLathe([
      [0.29, 0], [0.27, 0.28], [0.21, 0.68], [0.18, 0.92],
      [0.26, 1.08], [0.14, 1.18], [0.02, 1.18],
    ], 16),
    !isHP && isW ? mats.stone : mats.stone
  );
  body.add(robe);

  // Armored chest trim / stole
  const chest = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.68, 0.34),
    isHP ? (isW ? mats.metal : mats.secondary) : (isW ? mats.silver : mats.metal)
  );
  chest.position.set(0, 0.72, 0.08);
  body.add(chest);

  // Pauldrons
  for (const sx of [-0.24, 0.24]) {
    const p = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 10, 8),
      isW ? mats.metal : (!isHP ? mats.metal : mats.secondary)
    );
    p.scale.set(1.1, 0.85, 1.0);
    p.position.set(sx, 1.09, 0);
    body.add(p);
  }

  // Cape
  const cape = makeCape(mats, { width: 0.5, height: 1.08, flare: 0.16, jagged: !isW });
  cape.position.set(0, 0.02, -0.14);
  body.add(cape);

  // Head & Crown
  const head = new THREE.Group();
  head.position.set(0, 1.32, 0.01);
  if (!isHP && !isW) {
    // Sauron: iconic dark-iron tall spiked helm
    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.135, 0.24, 10), mats.metal);
    head.add(helm);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.16), mats.glow);
    visor.position.set(0, 0.01, 0.06);
    head.add(visor);
    const crown = makeCrown(mats, { points: 7, radius: 0.12, height: 0.28, jagged: true });
    crown.position.y = 0.12;
    head.add(crown);
    head.userData.crown = crown;
  } else {
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), mats.stone);
    skull.scale.set(0.92, 1.08, 0.96);
    head.add(skull);
    if (isHP && isW) {
      // Wizard beard
      const beard = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.24, 8), mats.secondary);
      beard.rotation.x = Math.PI;
      beard.position.set(0, -0.14, 0.06);
      head.add(beard);
    }
    const crown = makeCrown(mats, {
      points: isW ? 5 : 6,
      radius: 0.115,
      height: isHP ? 0.19 : 0.2,
      jagged: !isW,
      gemMat: isW ? mats.glow : null,
    });
    crown.position.y = 0.12;
    head.add(crown);
    head.userData.crown = crown;
  }
  body.add(head);

  // Weapon
  const weapon = new THREE.Group();
  if (!isHP && !isW) {
    // Sauron massive six-flanged war mace
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 1.15, 8), mats.metal);
    shaft.position.y = 0.45;
    weapon.add(shaft);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.28, 6), mats.metal);
    core.position.y = 0.96;
    weapon.add(core);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const flange = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.3, 0.14), mats.metal);
      flange.position.set(Math.sin(a) * 0.08, 0.98, Math.cos(a) * 0.08);
      flange.rotation.y = a;
      weapon.add(flange);
    }
    const spikeTop = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.16, 4), mats.metal);
    spikeTop.position.y = 1.18;
    weapon.add(spikeTop);
    weapon.position.set(0.18, 0.45, 0.22);
    weapon.rotation.z = 0.38;
  } else if (isHP && !isW) {
    // Dark Lord gnarled staff with glowing emerald crystal
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 1.32, 7), mats.secondary);
    shaft.position.y = 0.56;
    weapon.add(shaft);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), mats.glow);
    crystal.scale.set(0.75, 1.45, 0.75);
    crystal.position.y = 1.28;
    weapon.add(crystal);
    weapon.position.set(0, 0.18, 0.27);
  } else if (!isHP && isW) {
    // Elven High King tall spear (Aiglos)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 1.48, 8), mats.metal);
    shaft.position.y = 0.65;
    weapon.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 4), mats.silver);
    tip.position.y = 1.5;
    weapon.add(tip);
    weapon.position.set(0.26, 0.12, 0.18);
  } else {
    // HP White King runed broadsword centered
    const sword = makeSword(mats, { length: 0.92, width: 0.048, glowingEdge: true });
    sword.rotation.x = Math.PI;
    sword.position.set(0, 0.96, 0.27);
    weapon.add(sword);
  }
  body.add(weapon);

  return { body, head, weapon, crown: head.userData.crown };
}

function buildQueen(theme, color, mats) {
  const isHP = theme.id === 'harry-potter';
  const isW = color === 'w';
  const body = new THREE.Group();

  // Graceful slender gown / armor
  const gown = new THREE.Mesh(
    makeLathe([
      [0.27, 0], [0.24, 0.25], [0.16, 0.58], [0.14, 0.78],
      [0.2, 0.98], [0.12, 1.08], [0.02, 1.08],
    ], 16),
    !isHP && isW ? mats.silver : mats.stone
  );
  body.add(gown);

  // Waist belt & emblem
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.022, 6, 18), mats.metal);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.7;
  body.add(belt);

  if (!isHP && isW) {
    // Eight-pointed star on Galadriel's chest
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), mats.metal);
    star.scale.set(1, 1.25, 0.35);
    star.position.set(0, 0.92, 0.18);
    body.add(star);
  }

  // Dramatic high Gothic collar for dark queens
  if (!isW) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.14, 0.22, 7, 1, true, Math.PI * 0.65, Math.PI * 1.7), mats.secondary);
    collar.material.side = THREE.DoubleSide;
    collar.position.set(0, 1.09, -0.02);
    body.add(collar);
  }

  const cape = makeCape(mats, {
    width: 0.44,
    height: 1.02,
    flare: 0.22,
    jagged: !isW,
    mat: !isHP && isW ? mats.stone : mats.secondary,
  });
  cape.position.set(0, 0.02, -0.14);
  body.add(cape);

  // Head & coronet
  const head = new THREE.Group();
  head.position.set(0, 1.2, 0.01);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), !isHP && !isW ? mats.bone : mats.stone);
  face.scale.set(0.9, 1.08, 0.94);
  head.add(face);
  const crown = makeCrown(mats, {
    points: isW ? 7 : 6,
    radius: 0.108,
    height: 0.17,
    jagged: !isW,
    gemMat: isW ? mats.glow : null,
  });
  crown.position.y = 0.1;
  head.add(crown);
  body.add(head);

  // Weapon
  const weapon = new THREE.Group();
  weapon.position.set(-0.26, 0.62, 0.1);
  if (!isHP && !isW) {
    // Ash Sorceress staff with crackling ember orb
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.016, 1.22, 7), mats.metal);
    shaft.position.y = 0.36;
    weapon.add(shaft);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), mats.glow);
    orb.position.y = 1.02;
    weapon.add(orb);
  } else {
    const sword = makeSword(mats, {
      length: 0.88,
      width: 0.036,
      curved: isHP && !isW,
      glowingEdge: isHP,
      silverBlade: true,
    });
    sword.position.y = 0.1;
    weapon.add(sword);
  }
  body.add(weapon);

  // HP White Queen hip orb
  if (isHP && isW) {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), mats.glow);
    orb.position.set(0.2, 0.62, 0.1);
    body.add(orb);
  }

  return { body, head, weapon, crown };
}

function buildRook(theme, color, mats) {
  const isHP = theme.id === 'harry-potter';
  const isW = color === 'w';
  const body = new THREE.Group();

  // Turret shaft
  const sides = isW ? 12 : 6;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.27, 0.72, sides), mats.stone);
  shaft.position.y = 0.36;
  body.add(shaft);

  // Corner buttress ribs
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.62, 0.075), isW ? mats.stone : mats.metal);
    rib.position.set(Math.sin(a) * 0.24, 0.31, Math.cos(a) * 0.24);
    rib.rotation.y = a;
    body.add(rib);
  }

  // Upper battlement crown ring
  const parapet = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.25, 0.16, sides), mats.stone);
  parapet.position.y = 0.76;
  body.add(parapet);

  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.018, 6, 20), mats.metal);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.69;
  body.add(trim);

  // Crenellations
  const merlonCount = 6;
  for (let i = 0; i < merlonCount; i++) {
    const a = (i / merlonCount) * Math.PI * 2;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.09), mats.stone);
    m.position.set(Math.sin(a) * 0.235, 0.89, Math.cos(a) * 0.235);
    m.rotation.y = a;
    body.add(m);
  }

  // Front arched doorway
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.05), mats.metal);
  door.position.set(0, 0.13, 0.255);
  body.add(door);

  // Glowing narrow slit windows
  for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.18, 0.04), mats.glow);
    win.position.set(Math.sin(a) * 0.245, 0.48, Math.cos(a) * 0.245);
    win.rotation.y = a;
    body.add(win);
  }

  let guardian = null;
  let leftWing = null;
  let rightWing = null;
  let beacon = null;

  if (isHP && isW) {
    // Winged Griffin perched on top
    guardian = new THREE.Group();
    guardian.position.set(0, 0.88, 0.02);
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), mats.stone);
    torso.scale.set(0.9, 1.15, 1.1);
    torso.position.y = 0.08;
    guardian.add(torso);
    const gHead = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.15, 6), mats.stone);
    gHead.position.set(0, 0.22, 0.06);
    gHead.rotation.x = 0.5;
    guardian.add(gHead);
    const makeW = (side) => {
      const ws = new THREE.Shape();
      ws.moveTo(0, 0);
      ws.lineTo(side * 0.24, 0.22);
      ws.lineTo(side * 0.2, -0.02);
      ws.lineTo(0, -0.08);
      ws.closePath();
      const wg = new THREE.ExtrudeGeometry(ws, { depth: 0.025, bevelEnabled: false });
      const wm = new THREE.Mesh(wg, mats.stone);
      const pv = new THREE.Group();
      pv.add(wm);
      pv.position.set(side * 0.08, 0.12, -0.04);
      return pv;
    };
    leftWing = makeW(-1);
    rightWing = makeW(1);
    guardian.add(leftWing, rightWing);
    body.add(guardian);
  } else if (isHP && !isW) {
    // Coiled Basilisk serpent around the dark turret
    guardian = new THREE.Group();
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const ang = t * Math.PI * 3.1 - Math.PI * 0.4;
      const rad = 0.285 - t * 0.03;
      pts.push(new THREE.Vector3(Math.sin(ang) * rad, 0.1 + t * 0.58, Math.cos(ang) * rad));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const coil = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.048, 7, false), mats.secondary);
    guardian.add(coil);
    const sHead = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.18, 6), mats.silver);
    const last = pts[pts.length - 1];
    sHead.position.set(last.x, last.y + 0.02, last.z + 0.06);
    sHead.rotation.x = Math.PI * 0.42;
    guardian.add(sHead);
    body.add(guardian);
  } else if (!isHP && isW) {
    // Númenor Lighthouse glowing golden brazier flame
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.06, 0.09, 8), mats.metal);
    cup.position.y = 0.89;
    body.add(cup);
    beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 1), mats.glow);
    beacon.scale.set(0.85, 1.45, 0.85);
    beacon.position.y = 1.02;
    body.add(beacon);
  } else {
    // Barad-dûr twin curved jagged iron horns + fiery eye-brazier
    for (const side of [-1, 1]) {
      const hs = new THREE.Shape();
      hs.moveTo(0, 0);
      hs.quadraticCurveTo(side * 0.14, 0.18, side * 0.03, 0.36);
      hs.lineTo(side * -0.02, 0.2);
      hs.closePath();
      const hg = new THREE.ExtrudeGeometry(hs, { depth: 0.04, bevelEnabled: false });
      hg.translate(0, 0, -0.02);
      const horn = new THREE.Mesh(hg, mats.metal);
      horn.position.set(side * 0.11, 0.84, 0);
      body.add(horn);
    }
    beacon = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), mats.glow);
    beacon.scale.set(1.1, 0.8, 0.75);
    beacon.position.y = 1.05;
    body.add(beacon);
  }

  return { body, guardian, leftWing, rightWing, beacon };
}

function buildBishop(theme, color, mats) {
  const isHP = theme.id === 'harry-potter';
  const isW = color === 'w';
  const body = new THREE.Group();

  // Slender ceremonial robe
  const robe = new THREE.Mesh(
    makeLathe([
      [0.24, 0], [0.22, 0.25], [0.16, 0.62], [0.19, 0.82],
      [0.12, 0.9], [0.02, 0.9],
    ], 14),
    mats.stone
  );
  body.add(robe);

  // Stole front sash
  const stole = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.74, 0.29), mats.metal);
  stole.position.set(0, 0.45, 0.07);
  body.add(stole);

  const head = new THREE.Group();
  head.position.set(0, 1.02, 0);
  const face = new THREE.Mesh(
    new THREE.SphereGeometry(0.098, 10, 10),
    isHP && !isW ? mats.silver : mats.stone // silver mask for HP dark bishop!
  );
  face.scale.set(0.88, 1.06, 0.95);
  head.add(face);

  // Tall pointed mitre / cowl
  const mitre = new THREE.Mesh(new THREE.ConeGeometry(0.118, 0.3, 6), isW ? mats.stone : mats.secondary);
  mitre.position.y = 0.21;
  head.add(mitre);

  if (!isHP && isW) {
    // Celebrimbor astrolabe golden halo ring behind head
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.022, 6, 20), mats.metal);
    halo.position.set(0, 0.16, -0.05);
    head.add(halo);
  }
  body.add(head);

  // Weapon / Staff
  const weapon = new THREE.Group();
  weapon.position.set(-0.24, 0.45, 0.1);
  if (!isHP && !isW) {
    // Adar blackened longsword + ember relic in other hand
    const sword = makeSword(mats, { length: 0.72, width: 0.032, silverBlade: false });
    sword.rotation.x = Math.PI;
    sword.position.y = 0.35;
    weapon.add(sword);
    const relic = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), mats.glow);
    relic.position.set(0.48, 0.16, 0.1);
    weapon.add(relic);
  } else {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 1.12, 7), mats.metal);
    shaft.position.y = 0.26;
    weapon.add(shaft);
    if (!isHP && isW) {
      // Smithing hammer-staff
      const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.07), mats.silver);
      hammer.position.y = 0.84;
      weapon.add(hammer);
    } else {
      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), mats.glow);
      finial.position.y = 0.86;
      weapon.add(finial);
    }
  }
  body.add(weapon);

  // Off-hand relic (spellbook / censer / sapphire ring)
  if (isHP && isW) {
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.05), mats.metal);
    book.position.set(0.12, 0.72, 0.19);
    book.rotation.y = -0.25;
    body.add(book);
  } else if (!isHP && isW) {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), mats.gem);
    gem.position.set(0.1, 0.74, 0.22);
    body.add(gem);
  }

  return { body, head, weapon };
}

function buildKnight(theme, color, mats) {
  const isHP = theme.id === 'harry-potter';
  const isW = color === 'w';
  const body = new THREE.Group();

  const { group: mount, leftWing, rightWing } = makeMount(mats, {
    isWarg: !isHP && !isW,
    winged: isHP && !isW,
    eyeGlow: !isW,
  });
  body.add(mount);

  // Armored Rider seated in saddle
  const rider = new THREE.Group();
  rider.position.set(0, !isHP && !isW ? 0.42 : 0.46, -0.04);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.34, 8), !isHP && isW ? mats.silver : mats.stone);
  torso.position.y = 0.18;
  rider.add(torso);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 10, 8),
    !isHP && !isW ? mats.bone : mats.metal // bone skull helm for orc rider!
  );
  head.position.y = 0.43;
  rider.add(head);

  if (isW) {
    // Plume or seabird wings
    if (isHP) {
      const plume = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 6), mats.metal);
      plume.position.set(0, 0.54, -0.04);
      plume.rotation.x = -0.45;
      rider.add(plume);
    } else {
      for (const side of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.08), mats.silver);
        w.position.set(side * 0.09, 0.49, -0.02);
        w.rotation.z = side * -0.25;
        w.rotation.x = -0.35;
        rider.add(w);
      }
    }
  }

  const cape = makeCape(mats, { width: 0.28, height: 0.38, flare: 0.1, jagged: !isW });
  cape.position.set(0, 0.02, -0.1);
  cape.rotation.x = -0.42;
  rider.add(cape);

  const shield = makeShield(mats, {
    style: isW ? 'heater' : 'jagged',
    scale: 0.72,
    material: isW ? mats.stone : mats.metal,
  });
  shield.position.set(0.16, 0.22, 0.06);
  shield.rotation.y = Math.PI * 0.38;
  rider.add(shield);

  const weapon = new THREE.Group();
  weapon.position.set(-0.14, 0.34, 0.02);
  const sword = makeSword(mats, { length: 0.58, width: 0.032, curved: !isW });
  sword.rotation.x = -0.55;
  weapon.add(sword);
  rider.add(weapon);

  body.add(rider);

  return { body, mount, head, rider, shield, weapon, leftWing, rightWing };
}

function buildPawn(theme, color, mats) {
  const isHP = theme.id === 'harry-potter';
  const isW = color === 'w';
  const body = new THREE.Group();

  // Compact stout sentinel silhouette
  const torso = new THREE.Mesh(
    makeLathe([
      [0.2, 0], [0.21, 0.18], [0.17, 0.36], [0.21, 0.48], [0.11, 0.55], [0.02, 0.55],
    ], 12),
    !isHP && isW ? mats.silver : mats.stone
  );
  body.add(torso);

  // Rounded helmet (bone skull-plate for Uruk pawn!)
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 12, 10),
    !isHP && !isW ? mats.bone : mats.stone
  );
  head.scale.set(0.96, 1.05, 0.96);
  head.position.y = 0.67;
  body.add(head);

  if (isHP && !isW) {
    // Eerie smooth silver faceplate
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.06), mats.silver);
    mask.position.set(0, 0.66, 0.1);
    body.add(mask);
  } else if (!isHP && isW) {
    // Sleek golden leaf helmet crest
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.16, 4), mats.metal);
    crest.position.y = 0.8;
    body.add(crest);
  }

  // Pauldrons
  for (const sx of [-0.19, 0.19]) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), isW ? mats.metal : mats.secondary);
    p.position.set(sx, 0.5, 0);
    body.add(p);
  }

  // Shield
  const shield = makeShield(mats, {
    style: !isHP && isW ? 'leaf' : (isW ? 'heater' : 'jagged'),
    scale: 0.78,
    material: isW ? mats.stone : mats.metal,
  });
  shield.position.set(0.19, 0.34, 0.09);
  shield.rotation.y = Math.PI * 0.32;
  body.add(shield);

  // Weapons
  const weapon = new THREE.Group();
  weapon.position.set(-0.18, 0.34, 0.14);
  const weaponL = new THREE.Group();
  weaponL.position.set(0.16, 0.34, 0.16);

  if (isHP) {
    // Iconic dual crossed short blades!
    const s1 = makeSword(mats, { length: 0.42, width: 0.028, curved: !isW });
    s1.rotation.z = -0.68;
    s1.rotation.x = 0.25;
    weapon.add(s1);
    const s2 = makeSword(mats, { length: 0.42, width: 0.028, curved: !isW });
    s2.rotation.z = 0.68;
    s2.rotation.x = 0.25;
    weaponL.add(s2);
  } else if (isW) {
    // Short elven spear
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.014, 0.78, 6), mats.metal);
    shaft.position.y = 0.18;
    weapon.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.18, 4), mats.silver);
    tip.position.y = 0.64;
    weapon.add(tip);
  } else {
    // Curved notched Uruk cleaver
    const cleaver = makeSword(mats, { length: 0.44, width: 0.044, curved: true, silverBlade: false });
    cleaver.rotation.x = 0.35;
    weapon.add(cleaver);
  }
  body.add(weapon, weaponL);

  return { body, head, shield, weapon, weaponL };
}

function lathe(pts, segs = 16) {
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y)), segs);
}

/** Normalizes a geometry into non-indexed position+normal arrays and applies an optional transform. */
function makeClassicPart(rawGeo, { pos = null, rot = null, scale = null, role = 'body', outline = true } = {}) {
  if (!rawGeo.attributes.normal) rawGeo.computeVertexNormals();
  const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();
  if (scale) g.scale(scale[0], scale[1], scale[2]);
  if (rot) {
    if (rot[0]) g.rotateX(rot[0]);
    if (rot[1]) g.rotateY(rot[1]);
    if (rot[2]) g.rotateZ(rot[2]);
  }
  if (pos) g.translate(pos[0], pos[1], pos[2]);
  if (g.attributes.uv) g.deleteAttribute('uv');
  return { geo: g, role, outline };
}

/** Merges parts into a single vertex-colored BufferGeometry with subtle vertical shading. */
function mergeTintedParts(parts, palette, maxH) {
  const colored = parts.map((p) => {
    const g = p.geo.clone();
    const pos = g.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const c = new THREE.Color(palette[p.role] ?? palette.body);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const shade = p.role === 'body' ? 0.84 + 0.16 * THREE.MathUtils.clamp(y / maxH, 0, 1) : 1.0;
      cols[i * 3] = Math.min(1, c.r * shade);
      cols[i * 3 + 1] = Math.min(1, c.g * shade);
      cols[i * 3 + 2] = Math.min(1, c.b * shade);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return g;
  });
  const merged = mergeGeometries(colored, false);
  colored.forEach((g) => g.dispose());
  return merged;
}

/** Builds a smooth-normal inverted-hull outline geometry (zero cracks along hard edges). */
function buildOutlineGeo(parts, thickness = 0.019) {
  const src = parts.filter((p) => p.outline).map((p) => p.geo);
  const merged = mergeGeometries(src, false);
  const pos = merged.attributes.position;
  const norm = merged.attributes.normal;
  const acc = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    let v = acc.get(key);
    if (!v) { v = [0, 0, 0]; acc.set(key, v); }
    v[0] += norm.getX(i);
    v[1] += norm.getY(i);
    v[2] += norm.getZ(i);
  }
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    const v = acc.get(key);
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    pos.setXYZ(
      i,
      pos.getX(i) + (v[0] / len) * thickness,
      pos.getY(i) + (v[1] / len) * thickness,
      pos.getZ(i) + (v[2] / len) * thickness
    );
  }
  pos.needsUpdate = true;
  if (merged.attributes.normal) merged.deleteAttribute('normal');
  return merged;
}

function getClassicAssets() {
  if (classicAssets) return classicAssets;

  // Sculpted, unmistakable classic Staunton silhouettes (2 draw calls per piece: shaded body + smooth outline)
  const ring = (r, tube, y, role = 'accent') =>
    makeClassicPart(new THREE.TorusGeometry(r, tube, 4, 12), { rot: [Math.PI / 2, 0, 0], pos: [0, y, 0], role, outline: false });

  // 1. Pawn (0.72) — compact, round spherical head, unmistakable vs Bishop
  const pawnParts = [
    makeClassicPart(lathe([[0, 0], [0.27, 0], [0.28, 0.055], [0.21, 0.12], [0.155, 0.19], [0.105, 0.40], [0.155, 0.44], [0.095, 0.47], [0, 0.47]], 12)),
    ring(0.155, 0.020, 0.44),
    makeClassicPart(new THREE.SphereGeometry(0.145, 10, 7), { pos: [0, 0.57, 0] }),
  ];

  // 2. Rook (0.95) — stout fortress tower with 6 crisp crenellation merlons
  const rookParts = [
    makeClassicPart(lathe([[0, 0], [0.31, 0], [0.32, 0.065], [0.24, 0.15], [0.195, 0.24], [0.175, 0.68], [0.265, 0.74], [0.265, 0.82], [0.185, 0.82], [0.185, 0.79], [0, 0.79]], 12)),
    ring(0.20, 0.024, 0.68),
    makeClassicPart(new THREE.CylinderGeometry(0.19, 0.19, 0.022, 12), { pos: [0, 0.80, 0], role: 'slit', outline: false }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    rookParts.push(makeClassicPart(new THREE.BoxGeometry(0.12, 0.135, 0.09), {
      pos: [Math.sin(a) * 0.215, 0.88, Math.cos(a) * 0.215],
      rot: [0, a, 0],
    }));
  }

  // 3. Knight (1.06) — bold sculpted horse profile angled ~58 deg so its silhouette reads clearly from front & back!
  const knightShape = new THREE.Shape();
  knightShape.moveTo(-0.15, 0.0);
  knightShape.lineTo(0.17, 0.0);
  knightShape.lineTo(0.21, 0.18);
  knightShape.quadraticCurveTo(0.29, 0.44, 0.13, 0.70); // arched neck
  knightShape.lineTo(0.14, 0.86); // back ear
  knightShape.lineTo(0.06, 0.78);
  knightShape.lineTo(0.03, 0.86); // front ear
  knightShape.lineTo(-0.02, 0.77); // forehead
  knightShape.lineTo(-0.14, 0.70); // brow
  knightShape.lineTo(-0.29, 0.50); // muzzle tip
  knightShape.lineTo(-0.26, 0.41); // nose
  knightShape.lineTo(-0.18, 0.40); // chin
  knightShape.lineTo(-0.09, 0.49); // jaw notch
  knightShape.lineTo(-0.06, 0.41);
  knightShape.quadraticCurveTo(-0.18, 0.24, -0.15, 0.0); // chest
  const knightGeo = new THREE.ExtrudeGeometry(knightShape, {
    depth: 0.18, bevelEnabled: true, bevelThickness: 0.032, bevelSize: 0.022, bevelSegments: 1, curveSegments: 5,
  });
  knightGeo.translate(0, 0, -0.09);

  const maneShape = new THREE.Shape();
  maneShape.moveTo(0.15, 0.08);
  maneShape.lineTo(0.21, 0.14);
  maneShape.quadraticCurveTo(0.32, 0.43, 0.16, 0.70);
  maneShape.lineTo(0.11, 0.68);
  maneShape.quadraticCurveTo(0.23, 0.42, 0.15, 0.08);
  const maneGeo = new THREE.ExtrudeGeometry(maneShape, { depth: 0.065, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.008, bevelSegments: 1, curveSegments: 4 });
  maneGeo.translate(0, 0, -0.0325);

  const kYaw = 0.56; // ~85% side profile + ~52% forward toward opponent for both White and Black
  const rotY = (x, y, z, a) => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
  const knightParts = [
    makeClassicPart(lathe([[0, 0], [0.31, 0], [0.32, 0.065], [0.24, 0.15], [0.195, 0.22], [0, 0.22]], 12)),
    ring(0.20, 0.022, 0.21),
    makeClassicPart(knightGeo, { rot: [0, kYaw, 0], pos: [0, 0.19, 0] }),
    makeClassicPart(maneGeo, { rot: [0, kYaw, 0], pos: [0, 0.19, 0], role: 'accent' }),
    makeClassicPart(new THREE.SphereGeometry(0.028, 6, 5), { pos: rotY(-0.10, 0.84, 0.12, kYaw), role: 'slit', outline: false }),
    makeClassicPart(new THREE.SphereGeometry(0.028, 6, 5), { pos: rotY(-0.10, 0.84, -0.12, kYaw), role: 'slit', outline: false }),
    makeClassicPart(new THREE.BoxGeometry(0.038, 0.12, 0.245), { pos: rotY(-0.21, 0.69, 0, kYaw), rot: [0, kYaw, 0.58], role: 'accent', outline: false }),
  ];

  // 4. Bishop (1.22) — tall, slender, pointed mitre with contrasting diagonal slash & finial orb
  const bishopParts = [
    makeClassicPart(lathe([
      [0, 0], [0.30, 0], [0.31, 0.065], [0.22, 0.15], [0.15, 0.26],
      [0.105, 0.66], [0.195, 0.72], [0.11, 0.77],
      [0.175, 0.89], [0.155, 1.00], [0.095, 1.09], [0.035, 1.14], [0, 1.15],
    ], 12)),
    ring(0.195, 0.024, 0.72),
    // Bold diagonal mitre sash/slit wrapping cleanly outside the mitre, visible from every angle
    makeClassicPart(new THREE.TorusGeometry(0.158, 0.024, 5, 14), { pos: [0.015, 0.94, 0], rot: [Math.PI / 2, 0, -0.58], scale: [1.08, 1.0, 0.96], role: 'slit', outline: false }),
    makeClassicPart(new THREE.SphereGeometry(0.052, 8, 6), { pos: [0, 1.18, 0], role: 'accent' }),
  ];

  // 5. Queen (1.38) — tall, flared coronet ringed with 8 royal pearls + central orb
  const queenParts = [
    makeClassicPart(lathe([
      [0, 0], [0.33, 0], [0.34, 0.075], [0.25, 0.17], [0.17, 0.29],
      [0.12, 0.80], [0.215, 0.86], [0.135, 0.93],
      [0.25, 1.16], [0.19, 1.18], [0.12, 1.24], [0, 1.28],
    ], 14)),
    ring(0.215, 0.024, 0.86),
    ring(0.242, 0.020, 1.15),
    makeClassicPart(new THREE.SphereGeometry(0.052, 8, 6), { pos: [0, 1.32, 0], role: 'accent' }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rx = Math.cos(a) * 0.228;
    const rz = Math.sin(a) * 0.228;
    queenParts.push(makeClassicPart(new THREE.ConeGeometry(0.044, 0.10, 5), { pos: [rx, 1.21, rz] }));
    queenParts.push(makeClassicPart(new THREE.SphereGeometry(0.040, 6, 5), { pos: [rx, 1.265, rz], role: 'accent' }));
  }

  // 6. King (1.58) — tallest, broad imperial crown, bold unmistakable cross
  const kingParts = [
    makeClassicPart(lathe([
      [0, 0], [0.35, 0], [0.36, 0.08], [0.26, 0.18], [0.185, 0.31],
      [0.135, 0.90], [0.23, 0.97], [0.15, 1.04],
      [0.235, 1.25], [0.145, 1.31], [0.06, 1.34], [0, 1.35],
    ], 14)),
    ring(0.23, 0.026, 0.97),
    ring(0.228, 0.022, 1.23),
    ring(0.075, 0.022, 1.33),
    makeClassicPart(new THREE.BoxGeometry(0.09, 0.29, 0.082), { pos: [0, 1.46, 0] }),
    makeClassicPart(new THREE.BoxGeometry(0.25, 0.086, 0.082), { pos: [0, 1.50, 0] }),
  ];

  const defs = {
    p: { parts: pawnParts, maxH: 0.72 },
    r: { parts: rookParts, maxH: 0.95 },
    n: { parts: knightParts, maxH: 1.06 },
    b: { parts: bishopParts, maxH: 1.23 },
    q: { parts: queenParts, maxH: 1.38 },
    k: { parts: kingParts, maxH: 1.60 },
  };
  const palW = { body: 0xfaf2df, accent: 0x9c6e2c, slit: 0x24140a };
  const palB = { body: 0x3d2415, accent: 0xe2be72, slit: 0xf2d694 };

  const geoms = {};
  for (const [type, { parts, maxH }] of Object.entries(defs)) {
    geoms[`w_${type}`] = mergeTintedParts(parts, palW, maxH);
    geoms[`b_${type}`] = mergeTintedParts(parts, palB, maxH);
    geoms[`o_${type}`] = buildOutlineGeo(parts, 0.019);
    parts.forEach((p) => p.geo.dispose());
  }

  classicAssets = {
    geoms,
    mats: {
      w: new THREE.MeshPhongMaterial({ color: 0xffffff, vertexColors: true, shininess: 36, specular: 0x554736, emissive: 0x0a0805 }),
      b: new THREE.MeshPhongMaterial({ color: 0xffffff, vertexColors: true, shininess: 46, specular: 0x8f714a, emissive: 0x0e0804 }),
      ow: new THREE.MeshBasicMaterial({ color: 0x1b1008, side: THREE.BackSide }),
      ob: new THREE.MeshBasicMaterial({ color: 0xcfa962, side: THREE.BackSide }),
    },
  };
  return classicAssets;
}

function buildClassicStauntonRig(color, type) {
  const { geoms, mats } = getClassicAssets();
  const body = new THREE.Group();
  const mesh = new THREE.Mesh(geoms[`${color}_${type}`], mats[color]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const outline = new THREE.Mesh(geoms[`o_${type}`], mats[`o${color}`]);
  body.add(mesh, outline);
  return { body, isClassic: true };
}

function makeLuxuryPart(geo, { pos, rot, scale, role = 'body', outline = true } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (scale) g.scale(scale[0], scale[1], scale[2]);
  if (rot) {
    if (rot[0]) g.rotateX(rot[0]);
    if (rot[1]) g.rotateY(rot[1]);
    if (rot[2]) g.rotateZ(rot[2]);
  }
  if (pos) g.translate(pos[0], pos[1], pos[2]);
  if (!g.attributes.normal) g.computeVertexNormals();
  // Ensure consistent UV attribute across all merged geometries (planar cylindrical projection for stone/metal grain)
  const p = g.attributes.position;
  const uvs = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    uvs[i * 2] = (Math.atan2(x, z) / (Math.PI * 2) + 0.5) * 1.6;
    uvs[i * 2 + 1] = y * 0.9;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') g.deleteAttribute(attr);
  }
  geo.dispose();
  return { geo: g, role, outline };
}

function mergeRoleParts(parts, role) {
  const filtered = parts.filter((p) => p.role === role).map((p) => p.geo);
  if (filtered.length === 0) return null;
  return mergeGeometries(filtered, false);
}

function getLuxuryStauntonAssets(theme) {
  if (luxuryAssetsCache.has(theme.id)) return luxuryAssetsCache.get(theme.id);

  const ring = (r, tube, y, role = 'trim') =>
    makeLuxuryPart(new THREE.TorusGeometry(r, tube, 8, 24), { rot: [Math.PI / 2, 0, 0], pos: [0, y, 0], role, outline: false });
  const rotY = (x, y, z, a) => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];

  // 1. Pawn (0.78) — weighted stepped pedestal, metallic band, smooth tapered body & round head
  const pawnParts = [
    makeLuxuryPart(lathe([
      [0, 0], [0.285, 0], [0.295, 0.045], [0.275, 0.085], [0.225, 0.13],
      [0.165, 0.21], [0.112, 0.43], [0.168, 0.47], [0.165, 0.495], [0.105, 0.52], [0, 0.52],
    ], 24)),
    ring(0.278, 0.017, 0.072),
    ring(0.164, 0.018, 0.482),
    makeLuxuryPart(new THREE.SphereGeometry(0.154, 18, 14), { pos: [0, 0.625, 0] }),
  ];

  // 2. Rook (1.04) — monumental carved fortress tower with 6 crisp crenellation battlements
  const rookParts = [
    makeLuxuryPart(lathe([
      [0, 0], [0.325, 0], [0.335, 0.055], [0.312, 0.10], [0.255, 0.17],
      [0.205, 0.27], [0.185, 0.72], [0.278, 0.79], [0.282, 0.89], [0.195, 0.89], [0.195, 0.85], [0, 0.85],
    ], 24)),
    ring(0.315, 0.020, 0.085),
    ring(0.202, 0.020, 0.72),
    ring(0.278, 0.017, 0.87),
    makeLuxuryPart(new THREE.CylinderGeometry(0.198, 0.198, 0.025, 20), { pos: [0, 0.86, 0], role: 'slit', outline: false }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    rookParts.push(makeLuxuryPart(new THREE.BoxGeometry(0.128, 0.145, 0.095), {
      pos: [Math.sin(a) * 0.228, 0.955, Math.cos(a) * 0.228],
      rot: [0, a, 0],
    }));
  }

  // 3. Knight (1.16) — detailed sculpted mustang horse head with beveled muzzle, ears, metallic mane & bridle
  const knightShape = new THREE.Shape();
  knightShape.moveTo(-0.16, 0.0);
  knightShape.lineTo(0.18, 0.0);
  knightShape.lineTo(0.225, 0.19);
  knightShape.quadraticCurveTo(0.315, 0.48, 0.14, 0.76);
  knightShape.lineTo(0.155, 0.93); // back ear
  knightShape.lineTo(0.065, 0.845);
  knightShape.lineTo(0.032, 0.93); // front ear
  knightShape.lineTo(-0.02, 0.835);
  knightShape.lineTo(-0.155, 0.76); // brow
  knightShape.lineTo(-0.315, 0.54); // muzzle tip
  knightShape.lineTo(-0.28, 0.44); // nose
  knightShape.lineTo(-0.195, 0.43); // chin
  knightShape.lineTo(-0.10, 0.53); // jaw notch
  knightShape.lineTo(-0.065, 0.44);
  knightShape.quadraticCurveTo(-0.195, 0.26, -0.16, 0.0);
  const knightGeo = new THREE.ExtrudeGeometry(knightShape, {
    depth: 0.19, bevelEnabled: true, bevelThickness: 0.038, bevelSize: 0.026, bevelSegments: 3, curveSegments: 10,
  });
  knightGeo.translate(0, 0, -0.095);

  const maneShape = new THREE.Shape();
  maneShape.moveTo(0.16, 0.09);
  maneShape.lineTo(0.23, 0.16);
  maneShape.quadraticCurveTo(0.35, 0.46, 0.17, 0.76);
  maneShape.lineTo(0.12, 0.735);
  maneShape.quadraticCurveTo(0.25, 0.45, 0.16, 0.09);
  const maneGeo = new THREE.ExtrudeGeometry(maneShape, {
    depth: 0.072, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.010, bevelSegments: 2, curveSegments: 8,
  });
  maneGeo.translate(0, 0, -0.036);

  const kYaw = 0.56;
  const knightParts = [
    makeLuxuryPart(lathe([
      [0, 0], [0.325, 0], [0.335, 0.055], [0.312, 0.10], [0.25, 0.17], [0.205, 0.24], [0, 0.24],
    ], 24)),
    ring(0.315, 0.020, 0.085),
    ring(0.208, 0.020, 0.23),
    makeLuxuryPart(knightGeo, { rot: [0, kYaw, 0], pos: [0, 0.21, 0] }),
    makeLuxuryPart(maneGeo, { rot: [0, kYaw, 0], pos: [0, 0.21, 0], role: 'trim' }),
    makeLuxuryPart(new THREE.SphereGeometry(0.030, 10, 8), { pos: rotY(-0.11, 0.91, 0.132, kYaw), role: 'slit', outline: false }),
    makeLuxuryPart(new THREE.SphereGeometry(0.030, 10, 8), { pos: rotY(-0.11, 0.91, -0.132, kYaw), role: 'slit', outline: false }),
    makeLuxuryPart(new THREE.BoxGeometry(0.042, 0.13, 0.265), { pos: rotY(-0.228, 0.745, 0, kYaw), rot: [0, kYaw, 0.58], role: 'trim', outline: false }),
  ];

  // 4. Bishop (1.32) — tall, elegant sculpted mitre with contrasting diagonal sash & metallic orb
  const bishopParts = [
    makeLuxuryPart(lathe([
      [0, 0], [0.315, 0], [0.325, 0.055], [0.30, 0.10], [0.23, 0.17], [0.16, 0.29],
      [0.112, 0.71], [0.205, 0.78], [0.118, 0.83],
      [0.186, 0.96], [0.164, 1.08], [0.10, 1.18], [0.038, 1.23], [0, 1.24],
    ], 24)),
    ring(0.305, 0.020, 0.085),
    ring(0.204, 0.022, 0.78),
    makeLuxuryPart(new THREE.TorusGeometry(0.166, 0.024, 8, 22), { pos: [0.016, 1.01, 0], rot: [Math.PI / 2, 0, -0.58], scale: [1.08, 1.0, 0.96], role: 'slit', outline: false }),
    makeLuxuryPart(new THREE.SphereGeometry(0.058, 14, 10), { pos: [0, 1.275, 0], role: 'trim' }),
  ];

  // 5. Queen (1.48) — majestic fluted waist, flared coronet with 8 metallic crown pearls + top orb
  const queenParts = [
    makeLuxuryPart(lathe([
      [0, 0], [0.345, 0], [0.355, 0.06], [0.33, 0.11], [0.26, 0.19], [0.18, 0.32],
      [0.128, 0.86], [0.228, 0.93], [0.145, 1.00],
      [0.265, 1.24], [0.20, 1.27], [0.13, 1.33], [0, 1.37],
    ], 24)),
    ring(0.335, 0.022, 0.092),
    ring(0.228, 0.022, 0.93),
    ring(0.258, 0.020, 1.23),
    makeLuxuryPart(new THREE.SphereGeometry(0.060, 14, 10), { pos: [0, 1.42, 0], role: 'trim' }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rx = Math.cos(a) * 0.242;
    const rz = Math.sin(a) * 0.242;
    queenParts.push(makeLuxuryPart(new THREE.ConeGeometry(0.048, 0.11, 8), { pos: [rx, 1.30, rz] }));
    queenParts.push(makeLuxuryPart(new THREE.SphereGeometry(0.042, 10, 8), { pos: [rx, 1.36, rz], role: 'trim' }));
  }

  // 6. King (1.70) — tallest & broadest sovereign crown topped with bold sculpted metallic cross
  const kingParts = [
    makeLuxuryPart(lathe([
      [0, 0], [0.365, 0], [0.375, 0.065], [0.348, 0.12], [0.272, 0.20], [0.195, 0.34],
      [0.142, 0.96], [0.242, 1.04], [0.16, 1.11],
      [0.252, 1.33], [0.155, 1.40], [0.065, 1.43], [0, 1.44],
    ], 24)),
    ring(0.352, 0.024, 0.10),
    ring(0.242, 0.024, 1.04),
    ring(0.244, 0.022, 1.31),
    ring(0.082, 0.022, 1.42),
    makeLuxuryPart(new THREE.BoxGeometry(0.095, 0.31, 0.088), { pos: [0, 1.56, 0], role: 'trim' }),
    makeLuxuryPart(new THREE.BoxGeometry(0.265, 0.092, 0.088), { pos: [0, 1.60, 0], role: 'trim' }),
  ];

  const defs = { p: pawnParts, r: rookParts, n: knightParts, b: bishopParts, q: queenParts, k: kingParts };
  const geoms = {};
  for (const [type, parts] of Object.entries(defs)) {
    geoms[`body_${type}`] = mergeRoleParts(parts, 'body');
    geoms[`trim_${type}`] = mergeRoleParts(parts, 'trim');
    geoms[`slit_${type}`] = mergeRoleParts(parts, 'slit');
    geoms[`out_${type}`] = buildOutlineGeo(parts, 0.017);
    parts.forEach((p) => p.geo.dispose());
  }

  const wFac = theme.factions.w;
  const bFac = theme.factions.b;
  const wMaps = getStoneMaps(wFac.textureStyle || 'alabaster', 13);
  const bMaps = getStoneMaps(bFac.textureStyle || 'basalt', 37);

  const mats = {
    w_body: new THREE.MeshStandardMaterial({
      color: wFac.palette.primary,
      map: wMaps.map,
      bumpMap: wMaps.bumpMap,
      bumpScale: 0.018,
      roughness: wFac.roughness ?? 0.34,
      metalness: wFac.metalness ?? 0.06,
      emissive: wFac.palette.emissive ?? 0x1a140c,
      emissiveIntensity: 0.12,
    }),
    w_trim: new THREE.MeshStandardMaterial({
      color: wFac.palette.metal ?? 0xd8dee4,
      roughness: 0.24,
      metalness: 0.86,
      emissive: wFac.palette.ring ?? 0x443a28,
      emissiveIntensity: 0.08,
    }),
    w_slit: new THREE.MeshStandardMaterial({
      color: 0x3b2a1d,
      roughness: 0.65,
      metalness: 0.2,
    }),
    w_out: new THREE.MeshBasicMaterial({ color: 0x26180f, side: THREE.BackSide }),

    b_body: new THREE.MeshStandardMaterial({
      color: bFac.palette.primary,
      map: bMaps.map,
      bumpMap: bMaps.bumpMap,
      bumpScale: 0.022,
      roughness: bFac.roughness ?? 0.36,
      metalness: bFac.metalness ?? 0.56,
      emissive: bFac.palette.emissive ?? 0x1a100a,
      emissiveIntensity: 0.16,
    }),
    b_trim: new THREE.MeshStandardMaterial({
      color: bFac.palette.metal ?? 0xc97f42,
      roughness: 0.28,
      metalness: 0.86,
      emissive: bFac.palette.ring ?? 0x6b3b18,
      emissiveIntensity: 0.18,
    }),
    b_slit: new THREE.MeshStandardMaterial({
      color: bFac.palette.accent ?? 0xe8a864,
      roughness: 0.35,
      metalness: 0.72,
    }),
    b_out: new THREE.MeshBasicMaterial({ color: bFac.palette.outline ?? 0xc7894a, side: THREE.BackSide }),
  };

  const bag = { geoms, mats };
  luxuryAssetsCache.set(theme.id, bag);
  return bag;
}

function buildLuxuryStauntonRig(theme, color, type) {
  const { geoms, mats } = getLuxuryStauntonAssets(theme);
  const body = new THREE.Group();
  const bodyGeo = geoms[`body_${type}`];
  if (bodyGeo) {
    const m = new THREE.Mesh(bodyGeo, mats[`${color}_body`]);
    m.castShadow = true;
    m.receiveShadow = true;
    body.add(m);
  }
  const trimGeo = geoms[`trim_${type}`];
  if (trimGeo) {
    const m = new THREE.Mesh(trimGeo, mats[`${color}_trim`]);
    m.castShadow = true;
    m.receiveShadow = true;
    body.add(m);
  }
  const slitGeo = geoms[`slit_${type}`];
  if (slitGeo) {
    const m = new THREE.Mesh(slitGeo, mats[`${color}_slit`]);
    body.add(m);
  }
  const outGeo = geoms[`out_${type}`];
  if (outGeo) {
    const outline = new THREE.Mesh(outGeo, mats[`${color}_out`]);
    body.add(outline);
  }
  return { body, isLuxuryStaunton: true };
}

function buildStandeeRig(theme, color, type, frontTex, backTex, mats, simple = false) {
  const body = new THREE.Group();
  const imgW = frontTex.image?.width || 300;
  const imgH = frontTex.image?.height || 540;
  const aspect = imgW / Math.max(1, imgH);

  let h = PIECE_HEIGHTS[type] || 1.0;
  let w = h * aspect;
  const maxW = type === 'p' ? 0.88 : 1.32;
  if (w > maxW) {
    w = maxW;
    h = w / aspect;
  }

  // Subtle 3D circular anchor base & metallic collar tightly hugging the pedestal
  const baseR = type === 'p' ? 0.25 : 0.30;
  const baseDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(baseR, baseR * 1.05, 0.045, simple ? 10 : 20),
    mats.pedestal
  );
  baseDisc.position.y = 0.022;
  body.add(baseDisc);

  if (!simple) {
    const collarMat = theme.id === 'aneis-do-poder' && color === 'b' && type === 'k' ? mats.glow : mats.ring;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(baseR * 1.0, 0.018, 6, 20), collarMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.042;
    body.add(collar);
  }

  const planeGeo = new THREE.PlaneGeometry(w, h);
  const centerY = 0.028 + h / 2;
  const halfDepth = simple ? 0.008 : 0.017;

  // Front face (+Z) — baked studio lighting stays razor sharp even without a GPU!
  const frontMat = new THREE.MeshBasicMaterial({
    map: frontTex,
    transparent: true,
    alphaTest: 0.42,
    side: THREE.FrontSide,
    toneMapped: false,
  });
  const frontMesh = new THREE.Mesh(planeGeo, frontMat);
  frontMesh.position.set(0, centerY, halfDepth);
  body.add(frontMesh);

  // Back face (-Z) — real 180-degree VERSO artwork!
  const backMat = new THREE.MeshBasicMaterial({
    map: backTex,
    transparent: true,
    alphaTest: 0.42,
    side: THREE.FrontSide,
    toneMapped: false,
  });
  const backMesh = new THREE.Mesh(planeGeo, backMat);
  backMesh.rotation.y = Math.PI;
  backMesh.position.set(0, centerY, -halfDepth);
  body.add(backMesh);

  // Stacked inner sculpted core slices (skipped in Low mode to cut 224 alphaTest draw calls!)
  if (!simple) {
    const edgeTint = color === 'w'
      ? (theme.id === 'aneis-do-poder' ? 0xb9aa8c : 0x9e9078)
      : (theme.id === 'aneis-do-poder' ? 0x3b3330 : 0x2f343c);
    const coreMat = new THREE.MeshBasicMaterial({
      map: frontTex,
      color: edgeTint,
      transparent: true,
      alphaTest: 0.48,
      side: THREE.DoubleSide,
    });
    for (const zOff of [-0.013, -0.008, -0.003, 0, 0.003, 0.008, 0.013]) {
      const slice = new THREE.Mesh(planeGeo, coreMat);
      slice.position.set(0, centerY, zOff);
      body.add(slice);
    }
  }

  return { body, isStandee: true };
}

/**
 * Builds a complete, height-normalized, articulated 3D chess statue (or HD double-faced cutout figurine)
 * for `theme`, `color`, and `type`.
 */
export function createPieceMesh(theme, color, type, id, pieceStyle = '3d', lowQuality = false) {
  const root = new THREE.Group();
  root.name = `piece-${id}`;

  const spec = theme.pieces[color]?.[type];
  const glbUrl = spec?.glbUrl;
  const cutKey = spec?.cutoutKey || `${color}_${type}`;
  const cachedGlb = glbUrl ? glbResolved.get(glbUrl) : null;
  const cachedCutout = cutoutResolved.get(`${theme.id}:${cutKey}`) || null;

  // Shared soft dark contact-shadow disc beneath pedestal (1 geometry + 1 material for the whole board)
  if (!sharedContactGeo) {
    sharedContactGeo = new THREE.CircleGeometry(0.42, 16);
    sharedContactMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.36, depthWrite: false });
  }
  const contactDisc = new THREE.Mesh(sharedContactGeo, sharedContactMat);
  contactDisc.rotation.x = -Math.PI / 2;
  contactDisc.position.y = 0.008;
  contactDisc.scale.setScalar(type === 'p' ? 0.88 : 1.0);
  contactDisc.userData.shared = true;
  root.add(contactDisc);

  let pedestal = null;
  const statueHolder = new THREE.Group();
  let rig;
  let s = 1.0;

  if (theme.isClassic) {
    rig = buildClassicStauntonRig(color, type);
    statueHolder.add(rig.body);
    root.add(statueHolder);
  } else if (theme.pieceModel === 'luxury-staunton') {
    rig = buildLuxuryStauntonRig(theme, color, type);
    statueHolder.add(rig.body);
    root.add(statueHolder);
  } else if (pieceStyle === 'standee' && cachedCutout) {
    const mats = getFactionMaterials(theme, color);
    rig = buildStandeeRig(theme, color, type, cachedCutout.front, cachedCutout.back, mats, lowQuality);
    statueHolder.add(rig.body);
    root.add(statueHolder);
  } else if (cachedGlb) {
    // Use SkeletonUtils.clone so each SkinnedMesh instance (e.g. 8 pawns) has its own
    // independent skeleton while still sharing the same geometry, material, and texture!
    const body = SkeletonUtils.clone(cachedGlb);
    const bones = {};
    body.traverse((child) => {
      if (child.isSkinnedMesh) {
        child.frustumCulled = false; // Keep visible when arms/weapons swing past rest bbox
      }
      if (child.isBone) {
        const key = child.name.toLowerCase();
        if (key === 'root') bones.root = child;
        else if (key === 'spine') bones.spine = child;
        else if (key === 'chest') bones.chest = child;
        else if (key === 'head') bones.head = child;
        else if (key === 'armr') bones.armR = child;
        else if (key === 'arml') bones.armL = child;
        else if (key === 'mount') bones.mount = child;
      }
    });
    const targetH = PIECE_HEIGHTS[type] || 1.0;
    const box = new THREE.Box3().setFromObject(body);
    const curH = Math.max(0.1, box.max.y - box.min.y);
    s = targetH / curH;
    // Scale statueHolder (NOT rig.body) so animations/resetPiecePose can keep rig.body.scale at (1,1,1)
    statueHolder.scale.setScalar(s);
    statueHolder.position.y = -box.min.y * s;
    statueHolder.add(body);
    root.add(statueHolder);

    // Attach exact weaponTip / weaponBase / offhandTip anchor Object3Ds directly onto the bone
    // and apply any subtle relaxed idle rest pose (so wide-arm v2 poses never bump neighbors!)
    const boneMap = Object.keys(bones).length ? bones : null;
    const prefix = theme.id === 'harry-potter' ? 'hp' : theme.id === 'senhor-dos-aneis' ? 'lotr' : 'rop';
    const specKey = spec?.anchorKey || `${prefix}:${color}:${type}`;
    const anchorCfg = WEAPON_ANCHORS[specKey]
      || (boneMap?.mount ? WEAPON_ANCHORS.default_mounted : (boneMap?.armR ? WEAPON_ANCHORS.default_humanoid : WEAPON_ANCHORS.default_tower));
    let anchors = null;
    if (boneMap) {
      const DEG = Math.PI / 180;
      if (anchorCfg.rest) {
        for (const [bk, [rx, ry, rz]] of Object.entries(anchorCfg.rest)) {
          if (boneMap[bk]) {
            boneMap[bk].rotation.set(rx * DEG, ry * DEG, rz * DEG);
          }
        }
      }
      const owner = boneMap[anchorCfg.bone] || boneMap.chest || boneMap.root;
      const weaponTip = new THREE.Object3D();
      weaponTip.position.set(...(anchorCfg.tip || [-0.24, 0.08, 0.06]));
      owner.add(weaponTip);
      const weaponBase = new THREE.Object3D();
      weaponBase.position.set(...(anchorCfg.base || [-0.12, 0.0, 0.03]));
      owner.add(weaponBase);
      let offhandTip = null;
      if (anchorCfg.offBone && boneMap[anchorCfg.offBone]) {
        offhandTip = new THREE.Object3D();
        offhandTip.position.set(...(anchorCfg.offTip || [0.16, 0.0, 0.06]));
        boneMap[anchorCfg.offBone].add(offhandTip);
      }
      anchors = { weaponTip, weaponBase, offhandTip };
    }
    rig = { body, isGlb: true, bones: boneMap, anchors, weaponSide: anchorCfg.weapon || 'R', isWideRest: Boolean(anchorCfg.rest?.armR || anchorCfg.rest?.armL) };
  } else {
    const mats = getFactionMaterials(theme, color);
    pedestal = buildPedestal(mats, type === 'p' ? 0.32 : 0.37, 0.18, theme.id === 'aneis-do-poder' && color === 'b' && type === 'k');
    root.add(pedestal);

    statueHolder.position.y = 0.17;
    if (type === 'k') rig = buildKing(theme, color, mats);
    else if (type === 'q') rig = buildQueen(theme, color, mats);
    else if (type === 'r') rig = buildRook(theme, color, mats);
    else if (type === 'b') rig = buildBishop(theme, color, mats);
    else if (type === 'n') rig = buildKnight(theme, color, mats);
    else rig = buildPawn(theme, color, mats);

    statueHolder.add(rig.body);
    root.add(statueHolder);

    // Normalize total height strictly to classic chess silhouette hierarchy
    const box = new THREE.Box3().setFromObject(root);
    const currentH = Math.max(0.2, box.max.y - box.min.y);
    const targetH = PIECE_HEIGHTS[type] || 1.0;
    s = targetH / currentH;
    statueHolder.scale.setScalar(s);
    addShadows(root);
  }

  const baseBoneRot = rig.bones
    ? Object.fromEntries(Object.entries(rig.bones).map(([k, b]) => [k, b.rotation.clone()]))
    : null;

  root.userData = {
    pieceId: id,
    color,
    type,
    themeId: theme.id,
    isPiece: true,
    rig,
    pedestal,
    statueHolder,
    baseScale: s,
    baseWeaponRot: rig.weapon ? rig.weapon.rotation.clone() : null,
    baseWeaponLRot: rig.weaponL ? rig.weaponL.rotation.clone() : null,
    baseBoneRot,
    baseBodyPos: rig.body.position.clone(),
    baseBodyRot: rig.body.rotation.clone(),
    phase: Math.random() * Math.PI * 2,
  };

  root.traverse((child) => {
    child.userData.pieceId = id;
    child.userData.isPiece = true;
  });

  // White faces -Z (rank 8), Black faces +Z (rank 1)
  root.rotation.y = color === 'w' ? Math.PI : 0;
  return root;
}
