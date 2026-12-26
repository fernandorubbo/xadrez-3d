import * as THREE from 'three';

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

function disposeGroup(root) {
  if (!root) return;
  const geos = new Set();
  const mats = new Set();
  root.traverse((obj) => {
    if (obj.geometry) geos.add(obj.geometry);
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
      else mats.add(obj.material);
    }
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}

function makeStarburstFlare(color, size = 0.45) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const core = new THREE.Mesh(new THREE.SphereGeometry(size * 0.18, 8, 6), mat);
  group.add(core);
  for (let i = 0; i < 3; i++) {
    const spike = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.13), mat);
    spike.rotation.z = (i * Math.PI) / 3;
    group.add(spike);
    const spike2 = spike.clone();
    spike2.rotation.y = Math.PI * 0.5;
    group.add(spike2);
  }
  return { group, mat };
}

/**
 * 1. KING — Spectral Golden Colt Peacemaker 3D prop (aligned pointing along +Z)
 */
export function createSpectralColt(color = 0xffd26a, secondary = 0xfff6dc) {
  const group = new THREE.Group();
  const shellMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.35,
    metalness: 0.72,
    roughness: 0.22,
    transparent: true,
    opacity: 0,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Barrel (+Z forward)
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.033, 0.46, 8), shellMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.055, 0.29);
  group.add(barrel);

  // Under-barrel ejector rod
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.34, 6), shellMat);
  rod.rotation.x = Math.PI / 2;
  rod.position.set(0, 0.02, 0.24);
  group.add(rod);

  // Front blade sight
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.042, 0.045), glowMat);
  sight.position.set(0, 0.095, 0.49);
  group.add(sight);

  // Fluted cylinder
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.145, 10), shellMat);
  cyl.rotation.x = Math.PI / 2;
  cyl.position.set(0, 0.042, 0.01);
  group.add(cyl);

  const cylGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.13, 10), glowMat);
  cylGlow.rotation.x = Math.PI / 2;
  cylGlow.position.copy(cyl.position);
  group.add(cylGlow);

  // Frame & top strap
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.115, 0.21), shellMat);
  frame.position.set(0, 0.025, 0.0);
  group.add(frame);

  // Cocking hammer
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.075, 0.045), glowMat);
  hammer.position.set(0, 0.095, -0.095);
  hammer.rotation.x = -0.35;
  group.add(hammer);

  // Trigger guard
  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.009, 6, 12), shellMat);
  guard.rotation.y = Math.PI / 2;
  guard.position.set(0, -0.045, -0.01);
  group.add(guard);

  // Curved cowboy grip
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.23, 8), shellMat);
  grip.position.set(0, -0.095, -0.13);
  grip.rotation.x = 0.48;
  group.add(grip);

  // Soft barrel aura
  const aura = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.52, 8), glowMat);
  aura.rotation.x = Math.PI / 2;
  aura.position.set(0, 0.055, 0.26);
  group.add(aura);

  const muzzleLocal = new THREE.Vector3(0, 0.055, 0.54);

  return {
    group,
    hammer,
    muzzleLocal,
    setOpacity(a) {
      shellMat.opacity = Math.max(0, Math.min(0.92, a * 0.92));
      glowMat.opacity = Math.max(0, Math.min(0.55, a * 0.52));
    },
    dispose() {
      disposeGroup(group);
    },
  };
}

/**
 * 1b. KING — Supersonic golden Colt bullet + twin helical smoke ribbons + muzzle flash
 */
export function spawnColtBullet(effects, startPos, endPos, color = 0xffd26a, secondary = 0xfff6dc, { duration = 0.52 } = {}) {
  const group = new THREE.Group();
  const dir = new THREE.Vector3().subVectors(endPos, startPos);
  const len = Math.max(0.2, dir.length());
  const unit = dir.clone().divideScalar(len);
  const perp = new THREE.Vector3(-unit.z, 0, unit.x);
  if (perp.lengthSq() < 0.001) perp.set(1, 0, 0);
  perp.normalize();
  const up = new THREE.Vector3().crossVectors(perp, unit).normalize();

  // Golden tapered bullet projectile
  const bulletGroup = new THREE.Group();
  const bulletMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
  const tipMat = new THREE.MeshBasicMaterial({ color: secondary });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 10), bulletMat);
  body.rotation.x = Math.PI / 2;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.09, 10), tipMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 0.115;
  bulletGroup.add(body, nose);
  bulletGroup.position.copy(startPos);
  bulletGroup.lookAt(endPos);
  group.add(bulletGroup);

  // Core luminous tracer beam
  const beamMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.042, len, 8, 1, true), beamMat);
  beam.position.copy(startPos).lerp(endPos, 0.5);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
  group.add(beam);

  // Twin helical gunpowder smoke ribbons along the bullet path
  const ribbonMats = [];
  for (const phase of [0, Math.PI]) {
    const pts = [];
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const rad = Math.sin(f * Math.PI) * 0.16;
      const ang = f * Math.PI * 5.5 + phase;
      const p = startPos.clone().lerp(endPos, f)
        .addScaledVector(perp, Math.cos(ang) * rad)
        .addScaledVector(up, Math.sin(ang) * rad);
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const rMat = new THREE.MeshBasicMaterial({
      color: phase === 0 ? 0xf5e2c0 : secondary,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ribbonMats.push(rMat);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.018, 6, false), rMat);
    group.add(tube);
  }

  // Muzzle sunburst flare
  const flare = makeStarburstFlare(secondary, 0.72);
  flare.group.position.copy(startPos);
  group.add(flare.group);

  let light = null;
  if (!effects.lowQuality) {
    light = new THREE.PointLight(color, 6.0, 5.5, 1.8);
    light.position.copy(startPos);
    group.add(light);
  }

  effects.scene.add(group);
  const entry = {
    group,
    t: 0,
    dur: duration,
    update: () => {
      const p = Math.min(1, entry.t / entry.dur);
      const bulletT = Math.min(1, p / 0.36);
      bulletGroup.position.lerpVectors(startPos, endPos, easeOutCubic(bulletT));
      bulletGroup.visible = p < 0.42;

      const fade = Math.max(0, 1 - Math.max(0, (p - 0.18) / 0.82));
      beamMat.opacity = fade * 0.85;
      beam.scale.set(1 + p * 0.6, 1, 1 + p * 0.6);
      for (const rm of ribbonMats) rm.opacity = fade * 0.6;

      const flFade = Math.max(0, 1 - p * 3.2);
      flare.mat.opacity = flFade * 0.95;
      flare.group.scale.setScalar(0.7 + p * 1.4);
      flare.group.rotation.z = p * 4;
      if (light) {
        light.position.copy(bulletGroup.position);
        light.intensity = fade * 6.0;
      }
    },
    dispose: () => disposeGroup(group),
  };
  effects.active.push(entry);
}

/**
 * 2. QUEEN — Swirling Golden Energy Lasso wrapping around the victim + tether ribbon
 */
export function spawnGoldenLasso(effects, attPos, vicPos, vicH = 1.2, color = 0xffd26a, secondary = 0xfff6dc, { duration = 1.05 } = {}) {
  const group = new THREE.Group();

  const coilMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0.6,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // 3 tilted glowing lasso coils around victim
  const coils = [];
  const heights = [vicH * 0.32, vicH * 0.55, vicH * 0.78];
  for (let i = 0; i < 3; i++) {
    const holder = new THREE.Group();
    holder.position.set(vicPos.x, heights[i], vicPos.z);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46 - i * 0.03, 0.024, 8, 28), coilMat);
    ring.rotation.x = Math.PI / 2 + (i - 1) * 0.22;
    ring.rotation.y = i * 0.4;
    const outer = new THREE.Mesh(new THREE.TorusGeometry(0.49 - i * 0.03, 0.045, 6, 24), glowMat);
    outer.rotation.copy(ring.rotation);
    holder.add(ring, outer);
    group.add(holder);
    coils.push({ holder, baseY: heights[i], dir: i % 2 === 0 ? 1 : -1 });
  }

  // Sweeping golden tether line from Queen to victim
  const mid1 = attPos.clone().lerp(vicPos, 0.33);
  const mid2 = attPos.clone().lerp(vicPos, 0.67);
  const perp = new THREE.Vector3(-(vicPos.z - attPos.z), 0, vicPos.x - attPos.x).normalize();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(attPos.x, 1.05, attPos.z),
    new THREE.Vector3(mid1.x + perp.x * 0.42, 1.45, mid1.z + perp.z * 0.42),
    new THREE.Vector3(mid2.x - perp.x * 0.32, 0.85, mid2.z - perp.z * 0.32),
    new THREE.Vector3(vicPos.x, vicH * 0.55, vicPos.z),
  ]);
  const tether = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.022, 6, false), coilMat);
  const tetherGlow = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.052, 6, false), glowMat);
  group.add(tether, tetherGlow);

  // Orbiting golden lasso sparks
  const sparkCount = effects.lowQuality ? 8 : 16;
  const sparks = [];
  for (let i = 0; i < sparkCount; i++) {
    const sp = new THREE.Mesh(effects.sparkGeo, glowMat);
    group.add(sp);
    sparks.push({
      mesh: sp,
      ang: (i / sparkCount) * Math.PI * 2,
      speed: 4.5 + (i % 4) * 1.1,
      yOff: 0.25 + (i / sparkCount) * vicH * 0.8,
      rad: 0.46 + (i % 3) * 0.1,
    });
  }

  effects.scene.add(group);
  const entry = {
    group,
    t: 0,
    dur: duration,
    update: (dt) => {
      const p = Math.min(1, entry.t / entry.dur);
      const env = p < 0.18 ? easeOutCubic(p / 0.18) : p > 0.8 ? Math.max(0, 1 - (p - 0.8) / 0.2) : 1;
      const lift = p < 0.25 ? 0 : Math.min(1, (p - 0.25) / 0.45) * 0.48;
      const cinch = 1.35 - Math.min(1, p * 2.4) * 0.42;

      coilMat.opacity = env * 0.92;
      glowMat.opacity = env * 0.52;
      for (const c of coils) {
        c.holder.position.y = c.baseY + lift;
        c.holder.rotation.y += dt * 7.5 * c.dir;
        c.holder.scale.setScalar(cinch);
      }
      for (const s of sparks) {
        s.ang += dt * s.speed;
        s.mesh.position.set(
          vicPos.x + Math.cos(s.ang) * s.rad * cinch,
          s.yOff + lift + Math.sin(s.ang * 2) * 0.08,
          vicPos.z + Math.sin(s.ang) * s.rad * cinch
        );
        s.mesh.scale.setScalar(env * 0.9);
      }
    },
    dispose: () => {
      coilMat.dispose();
      glowMat.dispose();
      tether.geometry.dispose();
      tetherGlow.geometry.dispose();
      for (const c of coils) {
        c.holder.children.forEach((m) => m.geometry?.dispose());
      }
    },
  };
  effects.active.push(entry);
}

/**
 * 2b. QUEEN — Rapid fan-fire golden bullet streak + starburst impact sparks
 */
export function spawnFanFireShot(effects, startPos, targetPos, color = 0xffd26a, secondary = 0xfff6dc, { duration = 0.34 } = {}) {
  const group = new THREE.Group();
  const dir = new THREE.Vector3().subVectors(targetPos, startPos);
  const len = Math.max(0.15, dir.length());
  const unit = dir.clone().divideScalar(len);

  const mat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const outerMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const streak = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.032, len, 6, 1, true), mat);
  streak.position.copy(startPos).lerp(targetPos, 0.5);
  streak.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.068, len, 6, 1, true), outerMat);
  outer.position.copy(streak.position);
  outer.quaternion.copy(streak.quaternion);
  group.add(streak, outer);

  const hitFlare = makeStarburstFlare(secondary, 0.68);
  hitFlare.group.position.copy(targetPos);
  group.add(hitFlare.group);

  // Scatter sparks from impact point
  const sparks = [];
  const cnt = effects.lowQuality ? 6 : 12;
  for (let i = 0; i < cnt; i++) {
    const sp = new THREE.Mesh(effects.sparkGeo, outerMat);
    sp.position.copy(targetPos);
    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * 4.5,
      1.0 + Math.random() * 2.8,
      (Math.random() - 0.5) * 4.5
    );
    group.add(sp);
    sparks.push({ mesh: sp, vel });
  }

  effects.scene.add(group);
  const entry = {
    group,
    t: 0,
    dur: duration,
    update: (dt) => {
      const p = Math.min(1, entry.t / entry.dur);
      const fade = Math.max(0, 1 - p);
      mat.opacity = fade * 0.95;
      outerMat.opacity = fade * 0.65;
      hitFlare.mat.opacity = Math.max(0, 1 - p * 1.8) * 0.95;
      hitFlare.group.scale.setScalar(0.5 + easeOutCubic(p) * 1.45);
      hitFlare.group.rotation.z = p * 5;
      for (const s of sparks) {
        s.vel.y -= 9.5 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.scale.setScalar(Math.max(0.01, fade * 1.1));
      }
    },
    dispose: () => {
      streak.geometry.dispose();
      outer.geometry.dispose();
      mat.dispose();
      outerMat.dispose();
      disposeGroup(hitFlare.group);
    },
  };
  effects.active.push(entry);
}

/**
 * 3. KNIGHT — Articulated 3D Spectral Golden Mustang Spirit (facing +Z, rearing & stomping!)
 */
export function createSpectralMustang(color = 0xffaa33, secondary = 0xfff2b2, { lowQuality = false } = {}) {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0.78, 0);
  root.add(bodyPivot);

  const spiritMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.45,
    roughness: 0.25,
    metalness: 0.15,
    transparent: true,
    opacity: 0,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const maneMat = new THREE.MeshBasicMaterial({
    color: 0xff7a1a,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const eyeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
  });

  // Sculpted equine torso (barrel chest + powerful haunches)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.62, 6, 12), spiritMat);
  torso.rotation.x = Math.PI / 2;
  torso.scale.set(0.95, 1.0, 1.12);
  bodyPivot.add(torso);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), spiritMat);
  chest.position.set(0, 0.05, 0.3);
  chest.scale.set(0.92, 1.05, 1.0);
  bodyPivot.add(chest);

  const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), spiritMat);
  haunch.position.set(0, 0.02, -0.34);
  haunch.scale.set(0.92, 1.0, 1.08);
  bodyPivot.add(haunch);

  root.scale.setScalar(1.22);

  // Subtle warm inner energy core in chest (kept soft so sculpted anatomy reads crisply)
  const auraCoreMat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const auraCore = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), auraCoreMat);
  auraCore.position.set(0, 0.06, 0.26);
  bodyPivot.add(auraCore);

  // Arched stallion neck + sculpted head
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.16, 0.36);
  bodyPivot.add(neckGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.21, 0.56, 10), spiritMat);
  neck.position.set(0, 0.26, 0.1);
  neck.rotation.x = 0.36;
  neckGroup.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.52, 0.22);
  neckGroup.add(headGroup);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 8), spiritMat);
  cranium.scale.set(0.84, 0.92, 1.18);
  headGroup.add(cranium);

  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.115, 0.3, 8), spiritMat);
  muzzle.rotation.x = Math.PI / 2 + 0.32;
  muzzle.position.set(0, -0.08, 0.2);
  headGroup.add(muzzle);

  // Alert pointed ears
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.13, 6), spiritMat);
    ear.position.set(s * 0.068, 0.15, -0.02);
    ear.rotation.z = -s * 0.18;
    ear.rotation.x = 0.12;
    headGroup.add(ear);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), eyeMat);
    eye.position.set(s * 0.095, 0.02, 0.09);
    headGroup.add(eye);
  }

  // Flowing fiery mane plumes sweeping smoothly back along the neck crest
  const manePlumes = [];
  for (let i = 0; i < 6; i++) {
    const f = i / 5;
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.062 - f * 0.012, 0.42 + (i % 2) * 0.08, 6), i % 2 === 0 ? maneMat : flameMat);
    plume.position.set(0, 0.5 - f * 0.4, -0.06 - f * 0.16);
    plume.rotation.x = -1.78 - f * 0.12;
    neckGroup.add(plume);
    manePlumes.push({ mesh: plume, baseRotX: plume.rotation.x, phase: i * 0.85 });
  }

  // Flowing fiery tail plumes
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.06, -0.56);
  bodyPivot.add(tailGroup);
  const tailPlumes = [];
  for (let i = 0; i < 4; i++) {
    const tp = new THREE.Mesh(new THREE.ConeGeometry(0.095 - i * 0.015, 0.56 + i * 0.08, 6), i % 2 === 0 ? maneMat : flameMat);
    tp.position.set((i - 1.5) * 0.025, -0.14 - i * 0.04, -0.22 - i * 0.07);
    tp.rotation.x = -1.35 + i * 0.12;
    tailGroup.add(tp);
    tailPlumes.push({ mesh: tp, phase: i * 0.9 });
  }

  // Helper to build articulated equine leg (upper + knee + shin + glowing hoof)
  const makeLeg = (x, y, z) => {
    const hip = new THREE.Group();
    hip.position.set(x, y, z);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.052, 0.38, 8), spiritMat);
    upper.position.y = -0.19;
    hip.add(upper);

    const knee = new THREE.Group();
    knee.position.y = -0.36;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.038, 0.38, 8), spiritMat);
    shin.position.y = -0.18;
    knee.add(shin);

    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.085, 8), flameMat);
    hoof.position.y = -0.38;
    knee.add(hoof);

    bodyPivot.add(hip);
    return { hip, knee };
  };

  const legFL = makeLeg(-0.14, -0.06, 0.34);
  const legFR = makeLeg(0.14, -0.06, 0.34);
  const legBL = makeLeg(-0.14, -0.08, -0.34);
  const legBR = makeLeg(0.14, -0.08, -0.34);

  let light = null;
  if (!lowQuality) {
    light = new THREE.PointLight(color, 0, 7.0, 1.6);
    light.position.set(0, 1.35, 0.3);
    root.add(light);
  }

  return {
    group: root,
    setPose(rearAmt, stompAmt, time, opacity) {
      // rearAmt: 0..1 (rearing majestically up on hind legs)
      // stompAmt: 0..1 (slamming front hooves down onto victim)
      const pitch = -rearAmt * 0.72 + stompAmt * 0.56;
      bodyPivot.rotation.x = pitch;
      bodyPivot.position.y = 0.76 + rearAmt * 0.52 - stompAmt * 0.24;

      // Front legs tuck & paw while rearing, then extend straight down on stomp!
      const paw = Math.sin(time * 16) * 0.18 * rearAmt * (1 - stompAmt);
      legFL.hip.rotation.x = -rearAmt * 1.15 + paw + stompAmt * 0.95;
      legFL.knee.rotation.x = rearAmt * 1.35 - stompAmt * 1.1;
      legFR.hip.rotation.x = -rearAmt * 0.95 - paw + stompAmt * 0.95;
      legFR.knee.rotation.x = rearAmt * 1.15 - stompAmt * 1.1;

      // Hind legs brace strongly
      legBL.hip.rotation.x = rearAmt * 0.52;
      legBL.knee.rotation.x = -rearAmt * 0.35;
      legBR.hip.rotation.x = rearAmt * 0.44;
      legBR.knee.rotation.x = -rearAmt * 0.28;

      neckGroup.rotation.x = -rearAmt * 0.15 + stompAmt * 0.28;
      headGroup.rotation.x = rearAmt * 0.22 + stompAmt * 0.25;

      // Shimmering fiery mane & tail
      for (const mp of manePlumes) {
        mp.mesh.rotation.x = mp.baseRotX + Math.sin(time * 14 + mp.phase) * 0.16;
        mp.mesh.rotation.z = Math.cos(time * 11 + mp.phase) * 0.14;
      }
      for (const tp of tailPlumes) {
        tp.mesh.rotation.y = Math.sin(time * 12 + tp.phase) * 0.22;
      }

      const a = Math.max(0, Math.min(1, opacity));
      spiritMat.opacity = a * 0.82;
      flameMat.opacity = a * 0.72;
      auraCoreMat.opacity = a * 0.28;
      maneMat.opacity = a * 0.78;
      eyeMat.opacity = a;
      if (light) light.intensity = a * 6.5;
    },
    dispose() {
      disposeGroup(root);
    },
  };
}

/**
 * 4 & 6 SHARED — Fiery Western Gunpowder Explosion (Cannonball & Dynamite)
 */
export function spawnWesternExplosion(effects, pos, color = 0xff8c2b, secondary = 0xfff0b2, { radius = 1.0, duration = 0.72, heavy = true } = {}) {
  const group = new THREE.Group();
  group.position.set(pos.x, 0, pos.z);

  const coreMat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fireMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const smokeMat = new THREE.MeshStandardMaterial({
    color: 0x2b2420,
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  const core = new THREE.Mesh(new THREE.SphereGeometry(0.28 * radius, 12, 10), coreMat);
  core.position.y = 0.55;
  const fire = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42 * radius, 1), fireMat);
  fire.position.y = 0.55;
  group.add(core, fire);

  // Billowing dark gunpowder smoke puffs
  const smokePuffs = [];
  const smokeCnt = effects.lowQuality ? 5 : (heavy ? 11 : 7);
  for (let i = 0; i < smokeCnt; i++) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry((0.18 + Math.random() * 0.14) * radius, 0), smokeMat);
    const ang = (i / smokeCnt) * Math.PI * 2 + Math.random() * 0.4;
    puff.position.set(Math.cos(ang) * 0.15, 0.35 + Math.random() * 0.3, Math.sin(ang) * 0.15);
    const vel = new THREE.Vector3(Math.cos(ang) * (1.2 + Math.random() * 1.4) * radius, 1.3 + Math.random() * 1.9, Math.sin(ang) * (1.2 + Math.random() * 1.4) * radius);
    group.add(puff);
    smokePuffs.push({ mesh: puff, vel });
  }

  // Flying incandescent embers
  const emberMat = new THREE.MeshBasicMaterial({
    color: 0xffc857,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const embers = [];
  const emberCnt = effects.lowQuality ? 8 : (heavy ? 18 : 12);
  for (let i = 0; i < emberCnt; i++) {
    const em = new THREE.Mesh(effects.sparkGeo, emberMat);
    em.position.set(0, 0.52, 0);
    const ang = Math.random() * Math.PI * 2;
    const spd = (2.2 + Math.random() * 3.2) * radius;
    const vel = new THREE.Vector3(Math.cos(ang) * spd, 2.4 + Math.random() * 3.4, Math.sin(ang) * spd);
    group.add(em);
    embers.push({ mesh: em, vel });
  }

  let light = null;
  if (!effects.lowQuality) {
    light = new THREE.PointLight(0xff7722, heavy ? 11 : 7, 8, 1.6);
    light.position.set(0, 0.85, 0);
    group.add(light);
  }

  effects.scene.add(group);
  effects.spawnShockwave(pos, color, { maxRadius: 1.9 * radius, duration: duration * 0.85, y: 0.08 });
  effects.spawnShockwave(pos, secondary, { maxRadius: 1.25 * radius, duration: duration * 0.65, y: 0.14 });
  effects.spawnDustPuff(pos, 0xd49c60, { count: heavy ? 12 : 8, scale: 0.22 * radius, duration: 0.72 });

  const entry = {
    group,
    t: 0,
    dur: duration,
    update: (dt) => {
      const p = Math.min(1, entry.t / entry.dur);
      const fireP = Math.min(1, p / 0.55);
      core.scale.setScalar(0.5 + easeOutCubic(fireP) * 2.2);
      coreMat.opacity = Math.max(0, 1 - fireP * 1.25);
      fire.scale.setScalar(0.45 + easeOutCubic(fireP) * 2.45);
      fire.rotation.y += dt * 4;
      fireMat.opacity = Math.max(0, 1 - fireP) * 0.88;
      if (light) light.intensity = Math.max(0, 1 - fireP) * (heavy ? 11 : 7);

      smokeMat.opacity = Math.max(0, (1 - p) * 0.72);
      for (const s of smokePuffs) {
        s.mesh.position.addScaledVector(s.vel, dt);
        s.vel.multiplyScalar(0.95);
        s.mesh.scale.setScalar(0.8 + p * 1.65);
      }
      emberMat.opacity = Math.max(0, 1 - p * 1.15);
      for (const e of embers) {
        e.vel.y -= 10.5 * dt;
        e.mesh.position.addScaledVector(e.vel, dt);
        if (e.mesh.position.y < 0.03) {
          e.mesh.position.y = 0.03;
          e.vel.y *= -0.3;
        }
        e.mesh.scale.setScalar(Math.max(0.01, (1 - p) * 1.25));
      }
    },
    dispose: () => {
      core.geometry.dispose();
      fire.geometry.dispose();
      for (const s of smokePuffs) s.mesh.geometry.dispose();
      coreMat.dispose();
      fireMat.dispose();
      smokeMat.dispose();
      emberMat.dispose();
    },
  };
  effects.active.push(entry);
}

/**
 * 4. ROOK — Blazing Iron Cannonball flying in an arc with dark gunpowder smoke + orange embers
 */
export function spawnCannonballArc(effects, startPos, endPos, color = 0xff7b24, secondary = 0xffe49e, { duration = 0.36 } = {}) {
  const group = new THREE.Group();

  const ballMat = new THREE.MeshStandardMaterial({
    color: 0x3a1c14,
    emissive: 0xff5a14,
    emissiveIntensity: 1.9,
    roughness: 0.4,
    metalness: 0.7,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), ballMat);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), haloMat);
  ball.add(halo);
  ball.position.copy(startPos);
  group.add(ball);

  // Muzzle blast at Rook battlements
  const muzzle = makeStarburstFlare(secondary, 0.78);
  muzzle.group.position.copy(startPos);
  group.add(muzzle.group);

  let wakeBucket = -1;
  effects.scene.add(group);
  const entry = {
    group,
    t: 0,
    dur: duration,
    update: () => {
      const p = Math.min(1, entry.t / entry.dur);
      ball.position.lerpVectors(startPos, endPos, p);
      ball.position.y += Math.sin(p * Math.PI) * 0.58;
      ball.rotation.x += 0.25;
      muzzle.mat.opacity = Math.max(0, 1 - p * 3.5) * 0.95;
      muzzle.group.scale.setScalar(0.8 + p * 1.5);

      const b = Math.floor(p * 7);
      if (b !== wakeBucket && p > 0.05 && p < 0.95) {
        wakeBucket = b;
        effects.spawnDustPuff(ball.position, 0x2b2522, { count: 3, scale: 0.16, duration: 0.52 });
        effects.spawnMagicWisp(ball.position, color, { y: ball.position.y, size: 0.085, duration: 0.38 });
      }
    },
    dispose: () => disposeGroup(group),
  };
  effects.active.push(entry);
}

/**
 * 5. BISHOP — Sculpted 3D Brass & Walnut Winchester Rifle (pointing along +Z) + Scope Glint
 */
export function createWinchesterRifle(color = 0xe8b458, secondary = 0xfff5d6) {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x6e3a1e,
    roughness: 0.52,
    metalness: 0.08,
    transparent: true,
    opacity: 0,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.45,
    metalness: 0.82,
    roughness: 0.24,
    transparent: true,
    opacity: 0,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x3b4048,
    metalness: 0.78,
    roughness: 0.3,
    transparent: true,
    opacity: 0,
  });

  // Walnut buttstock
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.115, 0.34), woodMat);
  stock.position.set(0, -0.028, -0.27);
  stock.rotation.x = 0.14;
  group.add(stock);

  // Engraved brass receiver
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.095, 0.24), brassMat);
  receiver.position.set(0, 0.015, 0.0);
  group.add(receiver);

  // Lever-action finger loop
  const lever = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.01, 6, 12), brassMat);
  lever.rotation.y = Math.PI / 2;
  lever.scale.set(1.3, 0.85, 1);
  lever.position.set(0, -0.052, -0.06);
  group.add(lever);

  // Wooden fore-end
  const foreEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.26, 8), woodMat);
  foreEnd.rotation.x = Math.PI / 2;
  foreEnd.position.set(0, 0.005, 0.24);
  group.add(foreEnd);

  // Long octagonal rifle barrel + under-barrel tube magazine
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.023, 0.66, 8), steelMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.036, 0.42);
  group.add(barrel);

  const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.56, 6), brassMat);
  magTube.rotation.x = Math.PI / 2;
  magTube.position.set(0, 0.01, 0.38);
  group.add(magTube);

  // Brass telescopic sight on top
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.022, 0.32, 10), brassMat);
  scope.rotation.x = Math.PI / 2;
  scope.position.set(0, 0.095, 0.06);
  group.add(scope);

  // Solar scope glint flare
  const glint = makeStarburstFlare(secondary, 0.42);
  glint.group.position.set(0, 0.095, 0.23);
  glint.mat.opacity = 0;
  group.add(glint.group);

  const muzzleLocal = new THREE.Vector3(0, 0.036, 0.77);

  return {
    group,
    muzzleLocal,
    setOpacity(a) {
      const o = Math.max(0, Math.min(1, a));
      woodMat.opacity = o;
      brassMat.opacity = o;
      steelMat.opacity = o;
    },
    setGlint(g) {
      glint.mat.opacity = Math.max(0, Math.min(1, g));
      glint.group.scale.setScalar(0.4 + g * 1.15);
      glint.group.rotation.z = g * 2.2;
    },
    dispose() {
      disposeGroup(group);
    },
  };
}

/**
 * 5b. BISHOP — Razor-sharp Winchester sniper beam + 4 sonic air-compression rings + ricochet sparks
 */
export function spawnWinchesterShot(effects, muzzlePos, targetPos, color = 0xffd26a, secondary = 0xfff8dc, { duration = 0.52 } = {}) {
  const group = new THREE.Group();
  const dir = new THREE.Vector3().subVectors(targetPos, muzzlePos);
  const len = Math.max(0.2, dir.length());
  const unit = dir.clone().divideScalar(len);

  // Razor-sharp inner + outer rifle beam
  const coreMat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, len + 0.35, 8, 1, true), coreMat);
  core.position.copy(muzzlePos).addScaledVector(unit, (len + 0.35) * 0.5);
  core.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.072, len + 0.35, 8, 1, true), glowMat);
  glow.position.copy(core.position);
  glow.quaternion.copy(core.quaternion);
  group.add(core, glow);

  // 4 sonic air-compression rings along the trajectory
  const rings = [];
  const qRing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), unit);
  for (let i = 0; i < 4; i++) {
    const f = 0.08 + i * 0.22;
    const rMat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? secondary : color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16 + i * 0.03, 0.016, 8, 24), rMat);
    ring.position.copy(muzzlePos).lerp(targetPos, f);
    ring.quaternion.copy(qRing);
    group.add(ring);
    rings.push({ mesh: ring, mat: rMat, delay: i * 0.05 });
  }

  // Muzzle starburst
  const muzzleFlare = makeStarburstFlare(secondary, 0.65);
  muzzleFlare.group.position.copy(muzzlePos);
  group.add(muzzleFlare.group);

  effects.scene.add(group);
  const entry = {
    group,
    t: 0,
    dur: duration,
    update: () => {
      const p = Math.min(1, entry.t / entry.dur);
      const fade = Math.max(0, 1 - easeInOutCubic(p));
      coreMat.opacity = fade * 0.96;
      glowMat.opacity = fade * 0.72;
      glow.scale.set(1 + p * 0.7, 1, 1 + p * 0.7);
      muzzleFlare.mat.opacity = Math.max(0, 1 - p * 3.0) * 0.95;
      muzzleFlare.group.scale.setScalar(0.6 + p * 1.4);

      for (const r of rings) {
        const rp = Math.max(0, Math.min(1, (p - r.delay) / (1 - r.delay)));
        r.mesh.scale.setScalar(0.45 + easeOutCubic(rp) * 2.1);
        r.mat.opacity = Math.max(0, 1 - rp) * 0.88;
      }
    },
    dispose: () => disposeGroup(group),
  };
  effects.active.push(entry);
}

/**
 * 6. PAWN — Spinning 3D Red Dynamite Stick with sparkling fuse thrown in an arc
 */
export function spawnDynamiteArc(effects, startPos, endPos, { duration = 0.44 } = {}) {
  const group = new THREE.Group();
  const stick = new THREE.Group();

  const redMat = new THREE.MeshStandardMaterial({
    color: 0xcc2418,
    emissive: 0x5c0e06,
    emissiveIntensity: 0.7,
    roughness: 0.48,
    metalness: 0.05,
  });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x26211e, roughness: 0.6, metalness: 0.5 });
  const fuseMat = new THREE.MeshBasicMaterial({ color: 0xe8ddc6 });

  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.34, 10), redMat);
  stick.add(cyl);

  for (const yOff of [-0.09, 0.09]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.032, 10), bandMat);
    band.position.y = yOff;
    stick.add(band);
  }

  const fuseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.17, 0),
    new THREE.Vector3(0.04, 0.25, 0.02),
    new THREE.Vector3(0.11, 0.29, -0.02),
  ]);
  const fuse = new THREE.Mesh(new THREE.TubeGeometry(fuseCurve, 10, 0.011, 5, false), fuseMat);
  stick.add(fuse);

  const sparkTip = makeStarburstFlare(0xfff0a0, 0.34);
  sparkTip.group.position.set(0.11, 0.29, -0.02);
  stick.add(sparkTip.group);

  stick.position.copy(startPos);
  group.add(stick);

  let sparkBucket = -1;
  effects.scene.add(group);
  const entry = {
    group,
    t: 0,
    dur: duration,
    update: (dt) => {
      const p = Math.min(1, entry.t / entry.dur);
      stick.position.lerpVectors(startPos, endPos, p);
      stick.position.y += Math.sin(p * Math.PI) * 0.82;
      stick.rotation.x += dt * 13.5;
      stick.rotation.z += dt * 5.2;
      sparkTip.group.rotation.z += dt * 18;
      sparkTip.group.scale.setScalar(0.85 + Math.sin(entry.t * 48) * 0.28);

      const b = Math.floor(p * 8);
      if (b !== sparkBucket && p < 0.96) {
        sparkBucket = b;
        effects.spawnMagicWisp(stick.position, 0xffaa33, { y: stick.position.y + 0.14, size: 0.07, duration: 0.28 });
      }
    },
    dispose: () => disposeGroup(group),
  };
  effects.active.push(entry);
}

/* ============================================================================
 *  SPECTRAL WESTERN SPIRITS ("Almas do Velho Oeste")
 *  Shared articulated glowing humanoid silhouette + 5 signature piece spirits
 * ============================================================================ */

function makeSpectralMaterials(color = 0xffb340, secondary = 0xfff3c4) {
  const spiritMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.4,
    roughness: 0.26,
    metalness: 0.18,
    transparent: true,
    opacity: 0,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const emberMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const eyeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
  });
  return { spiritMat, flameMat, emberMat, eyeMat };
}

function buildCowboyHat(mats, { style = 'wide' } = {}) {
  const hat = new THREE.Group();
  if (style === 'kepi') {
    // Frontier cavalry artilleryman kepi cap
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.16, 0.13, 12), mats.spiritMat);
    crown.position.y = 0.06;
    crown.rotation.x = 0.18;
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.022, 10, 1, false, -Math.PI * 0.45, Math.PI * 0.9), mats.spiritMat);
    visor.position.set(0, 0.01, 0.08);
    visor.rotation.x = 0.18;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.015, 6, 16), mats.flameMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.025;
    hat.add(crown, visor, band);
    return hat;
  }

  // Iconic Spaghetti Western wide-brimmed hat (curved saucer brim + pinched crown + glowing band)
  const brimR = style === 'cowgirl' ? 0.34 : style === 'worn' ? 0.31 : 0.36;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(brimR, brimR * 1.04, 0.024, 18), mats.spiritMat);
  brim.scale.set(0.95, 1, 1.14);
  const brimRim = new THREE.Mesh(new THREE.TorusGeometry(brimR * 0.98, 0.014, 6, 20), mats.flameMat);
  brimRim.rotation.x = Math.PI / 2;
  brimRim.scale.set(0.95, 1.14, 1);

  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.175, 0.21, 12), mats.spiritMat);
  crown.position.y = 0.105;
  crown.scale.set(0.92, 1, 1.12);

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.016, 6, 16), mats.flameMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.032;
  band.scale.set(0.94, 1.12, 1);

  hat.add(brim, brimRim, crown, band);
  return hat;
}

/**
 * Shared articulated Western Spirit humanoid (facing +Z, emerging from spectral waist mist).
 */
function buildWesternHumanoid(color, secondary, {
  scale = 1.0,
  hatStyle = 'wide',
  garment = 'poncho', // 'poncho' | 'cape' | 'duster' | 'bandit' | 'tunic'
  bandana = false,
  bandolier = false,
  hairPlumes = false,
  lowQuality = false,
} = {}) {
  const root = new THREE.Group();
  const mats = makeSpectralMaterials(color, secondary);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0.92, 0);
  root.add(bodyPivot);

  // Swirling spectral ghost tail rising out of the Staunton chess piece below
  const mistCone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.98, 12, 1, true), mats.emberMat);
  mistCone.rotation.x = Math.PI;
  mistCone.position.y = -0.34;
  bodyPivot.add(mistCone);

  const mistRings = [];
  for (let i = 0; i < 2; i++) {
    const mr = new THREE.Mesh(new THREE.TorusGeometry(0.24 + i * 0.1, 0.02, 6, 18), mats.flameMat);
    mr.rotation.x = Math.PI / 2 + (i === 0 ? 0.16 : -0.14);
    mr.position.y = -0.52 + i * 0.24;
    bodyPivot.add(mr);
    mistRings.push(mr);
  }

  // Heroic torso + shoulders + waist belt
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.56, 10), mats.spiritMat);
  torso.position.y = 0.22;
  torso.scale.set(1.16, 1, 0.78);
  bodyPivot.add(torso);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.23, 10, 8), mats.spiritMat);
  chest.position.set(0, 0.42, 0.02);
  chest.scale.set(1.18, 0.75, 0.85);
  bodyPivot.add(chest);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.18, 0.07, 12), mats.flameMat);
  belt.position.y = -0.02;
  belt.scale.set(1.12, 1, 0.84);
  bodyPivot.add(belt);

  if (bandolier) {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.022, 6, 18), mats.flameMat);
    strap.position.set(0, 0.24, 0.02);
    strap.rotation.set(0.25, 0.2, -0.62);
    strap.scale.set(1.05, 1.35, 0.65);
    bodyPivot.add(strap);
  }

  // Flowing garment (poncho / duster coat / cowgirl cape) — panels billow dynamically!
  const cloakPlumes = [];
  if (garment === 'poncho') {
    const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 0.42, 12, 1, true), mats.emberMat);
    mantle.position.set(0, 0.36, -0.02);
    mantle.scale.set(1.12, 1, 0.92);
    bodyPivot.add(mantle);
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.78), mats.emberMat);
      p.position.set((i - 1.5) * 0.14, 0.18, -0.22 - (i % 2) * 0.05);
      p.rotation.x = 0.42;
      bodyPivot.add(p);
      cloakPlumes.push({ mesh: p, baseRotX: 0.42, phase: i * 1.05 });
    }
  } else if (garment === 'cape' || garment === 'duster') {
    const count = garment === 'duster' ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const f = (i - (count - 1) * 0.5) / Math.max(1, count - 1);
      const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.28, garment === 'duster' ? 0.96 : 0.88), mats.emberMat);
      tail.position.set(f * 0.42, 0.06, -0.22 - Math.abs(f) * 0.06);
      tail.rotation.x = 0.46;
      tail.rotation.y = f * 0.35;
      bodyPivot.add(tail);
      cloakPlumes.push({ mesh: tail, baseRotX: 0.46, phase: i * 0.9 });
    }
  } else if (garment === 'bandit') {
    // Collar scarf / bandana tails fluttering behind
    for (let i = 0; i < 2; i++) {
      const scarf = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.42), mats.flameMat);
      scarf.position.set((i === 0 ? -0.08 : 0.08), 0.44, -0.18);
      scarf.rotation.x = 0.65;
      bodyPivot.add(scarf);
      cloakPlumes.push({ mesh: scarf, baseRotX: 0.65, phase: i * 1.4 });
    }
  }

  // Head + Glowing Eyes + Hat (+ optional Bandana & Hair)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.68, 0.02);
  bodyPivot.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 10), mats.spiritMat);
  head.scale.set(0.92, 1.08, 0.96);
  headGroup.add(head);

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), mats.eyeMat);
    eye.position.set(s * 0.058, 0.025, 0.135);
    headGroup.add(eye);
  }

  if (bandana) {
    const mask = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.22, 8), mats.flameMat);
    mask.rotation.x = Math.PI;
    mask.position.set(0, -0.075, 0.045);
    headGroup.add(mask);
  }

  if (hairPlumes) {
    for (let i = 0; i < 3; i++) {
      const hp = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.38, 6), mats.flameMat);
      hp.position.set((i - 1) * 0.09, -0.02, -0.14);
      hp.rotation.x = -1.65;
      headGroup.add(hp);
      cloakPlumes.push({ mesh: hp, baseRotX: -1.65, phase: i * 1.2 + 0.5 });
    }
  }

  const hat = buildCowboyHat(mats, { style: hatStyle });
  hat.position.set(0, 0.115, 0);
  if (hatStyle === 'worn') hat.rotation.z = -0.1;
  headGroup.add(hat);

  // Articulated Arms (shoulder -> upperArm -> elbow -> forearm -> handMount)
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.28, 0.44, 0.01);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.052, 0.34, 8), mats.spiritMat);
    upper.position.y = -0.17;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.33;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.044, 0.32, 8), mats.spiritMat);
    forearm.position.y = -0.16;
    elbow.add(forearm);

    const hand = new THREE.Group();
    hand.position.y = -0.33;
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), mats.flameMat);
    hand.add(fist);
    elbow.add(hand);

    bodyPivot.add(shoulder);
    return { shoulder, elbow, hand };
  };

  const armR = makeArm(-1); // In +Z facing coords, -X is character's Right!
  const armL = makeArm(1);

  let light = null;
  if (!lowQuality) {
    light = new THREE.PointLight(color, 0, 7.0, 1.6);
    light.position.set(0, 1.55, 0.25);
    root.add(light);
  }

  root.scale.setScalar(scale);

  const applyBaseVisuals = (time, opacity) => {
    const a = Math.max(0, Math.min(1, opacity));
    mats.spiritMat.opacity = a * 0.82;
    mats.flameMat.opacity = a * 0.78;
    mats.emberMat.opacity = a * 0.56;
    mats.eyeMat.opacity = a;
    if (light) light.intensity = a * 6.0;
    for (let i = 0; i < mistRings.length; i++) {
      mistRings[i].rotation.z = time * (i === 0 ? 3.2 : -2.6);
    }
    for (const cp of cloakPlumes) {
      cp.mesh.rotation.x = cp.baseRotX + Math.sin(time * 9.5 + cp.phase) * 0.14;
      cp.mesh.rotation.z = Math.cos(time * 7.2 + cp.phase) * 0.1;
    }
  };

  return { root, bodyPivot, headGroup, armR, armL, mats, applyBaseVisuals };
}

/**
 * 1. KING — "Alma do Pistoleiro" (Clint Eastwood Poncho Gunslinger wielding Spectral Colt)
 */
export function createGunslingerSpirit(color = 0xffb840, secondary = 0xfff4c2, { lowQuality = false } = {}) {
  const h = buildWesternHumanoid(color, secondary, {
    scale: 1.12,
    hatStyle: 'wide',
    garment: 'poncho',
    lowQuality,
  });
  const colt = createSpectralColt(color, secondary);
  colt.group.scale.setScalar(1.22);
  // Align colt pointing outward from hand when arm extends forward (+Z)
  colt.group.rotation.x = Math.PI / 2;
  colt.group.position.set(0, -0.06, 0.04);
  h.armR.hand.add(colt.group);

  return {
    group: h.root,
    setPose({ rise = 1, aim = 1, recoil = 0, time = 0, opacity = 1 } = {}) {
      h.bodyPivot.position.y = 0.62 + rise * 0.54;
      h.bodyPivot.rotation.y = -0.22 * aim;
      h.headGroup.rotation.y = 0.22 * aim;

      // Right arm sweeps smoothly from hip quick-draw to downward-angled aim at opponent chest + kickback on fire!
      h.armR.shoulder.rotation.x = (-0.25 - 0.98 * aim) - recoil * 0.48;
      h.armR.shoulder.rotation.z = -0.1 * aim;
      h.armR.elbow.rotation.x = -0.45 * (1 - aim) - recoil * 0.16;
      colt.hammer.rotation.x = -0.35 - 0.55 * aim;

      // Left arm poised heroically near belt
      h.armL.shoulder.rotation.x = 0.18;
      h.armL.shoulder.rotation.z = 0.28;
      h.armL.elbow.rotation.x = -0.55;

      h.applyBaseVisuals(time, opacity);
      colt.setOpacity(opacity);
    },
    getMuzzleWorld(out = new THREE.Vector3()) {
      colt.group.updateWorldMatrix(true, false);
      return out.copy(colt.muzzleLocal).applyMatrix4(colt.group.matrixWorld);
    },
    dispose() {
      disposeGroup(h.root);
    },
  };
}

/**
 * 2. QUEEN — "Alma da Dama da Fronteira" (Cowgirl Spirit whirling Golden Lasso + Fan-Fire Colt)
 */
export function createCowgirlSpirit(color = 0xffb840, secondary = 0xfff4c2, { lowQuality = false } = {}) {
  const h = buildWesternHumanoid(color, secondary, {
    scale: 1.08,
    hatStyle: 'cowgirl',
    garment: 'cape',
    hairPlumes: true,
    bandolier: true,
    lowQuality,
  });

  // Right hand: blazing Colt for 3 rapid fan-fire shots
  const colt = createSpectralColt(color, secondary);
  colt.group.scale.setScalar(1.12);
  colt.group.rotation.x = Math.PI / 2;
  colt.group.position.set(0, -0.05, 0.04);
  h.armR.hand.add(colt.group);

  // Left hand: whirling overhead golden lasso loop!
  const lassoSpin = new THREE.Group();
  lassoSpin.position.set(0, -0.08, 0);
  const loopMesh = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.024, 8, 28), h.mats.flameMat);
  loopMesh.rotation.x = Math.PI / 2;
  loopMesh.position.set(0.18, 0.12, 0);
  const loopGlow = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.048, 6, 24), h.mats.emberMat);
  loopGlow.rotation.x = Math.PI / 2;
  loopGlow.position.copy(loopMesh.position);
  lassoSpin.add(loopMesh, loopGlow);
  h.armL.hand.add(lassoSpin);

  return {
    group: h.root,
    setPose({ rise = 1, whirl = 1, aim = 0, recoil = 0, time = 0, opacity = 1 } = {}) {
      h.bodyPivot.position.y = 0.6 + rise * 0.56;
      h.bodyPivot.rotation.y = -0.26 * aim + Math.sin(time * 5) * 0.08 * whirl;
      h.headGroup.rotation.y = 0.24 * aim;

      // Left arm raised high whirling the golden lasso loop overhead
      h.armL.shoulder.rotation.x = -2.45 * whirl - 0.35 * (1 - whirl);
      h.armL.shoulder.rotation.z = 0.55 * whirl;
      h.armL.elbow.rotation.x = -0.45;
      lassoSpin.rotation.y = time * 15;
      lassoSpin.visible = whirl > 0.08;

      // Right arm draws & aims slightly downward into the lifted victim
      h.armR.shoulder.rotation.x = (-0.2 - 1.05 * aim) - recoil * 0.4;
      h.armR.elbow.rotation.x = -0.4 * (1 - aim);

      h.applyBaseVisuals(time, opacity);
      colt.setOpacity(opacity * (0.35 + aim * 0.65));
    },
    getMuzzleWorld(out = new THREE.Vector3()) {
      colt.group.updateWorldMatrix(true, false);
      return out.copy(colt.muzzleLocal).applyMatrix4(colt.group.matrixWorld);
    },
    dispose() {
      disposeGroup(h.root);
    },
  };
}

/**
 * 3. ROOK — "Alma do Artilheiro do Forte" (Giant Spectral Wheeled Frontier Cannon + Cavalry Gunner!)
 */
export function createArtillerySpirit(color = 0xff942e, secondary = 0xfff0b8, { lowQuality = false } = {}) {
  const root = new THREE.Group();
  const mats = makeSpectralMaterials(color, secondary);

  // Spectral wheeled frontier cannon mounted dramatically over the Rook's battlements
  const cannonPivot = new THREE.Group();
  cannonPivot.position.set(0, 1.32, 0.06);
  root.add(cannonPivot);

  const carriage = new THREE.Group();
  cannonPivot.add(carriage);

  // Heavy tapered bronze-gold cannon barrel (+Z forward)
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.175, 1.18, 14), mats.spiritMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.16, 0.12);
  carriage.add(barrel);

  // Decorative barrel reinforcement bands + flared muzzle ring
  for (const [zPos, r] of [[-0.36, 0.18], [-0.02, 0.155], [0.36, 0.135], [0.69, 0.138]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.02, 8, 18), mats.flameMat);
    ring.position.set(0, 0.16, zPos);
    carriage.add(ring);
  }
  const cascabel = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), mats.flameMat);
  cascabel.position.set(0, 0.16, -0.5);
  carriage.add(cascabel);

  // Angled wooden cannon trail
  const trail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.88), mats.spiritMat);
  trail.position.set(0, -0.02, -0.22);
  trail.rotation.x = 0.24;
  carriage.add(trail);

  // Axle + 2 large 8-spoked frontier artillery wheels
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.84, 8), mats.flameMat);
  axle.rotation.z = Math.PI / 2;
  axle.position.set(0, -0.02, 0.1);
  carriage.add(axle);

  const wheels = [];
  for (const s of [-1, 1]) {
    const wheel = new THREE.Group();
    wheel.position.set(s * 0.4, -0.02, 0.1);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.028, 8, 22), mats.spiritMat);
    rim.rotation.y = Math.PI / 2;
    const glowRim = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.015, 6, 22), mats.flameMat);
    glowRim.rotation.y = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.09, 8), mats.flameMat);
    hub.rotation.z = Math.PI / 2;
    wheel.add(rim, glowRim, hub);
    for (let k = 0; k < 4; k++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.62, 6), mats.spiritMat);
      spoke.rotation.x = (k * Math.PI) / 4;
      wheel.add(spoke);
    }
    carriage.add(wheel);
    wheels.push(wheel);
  }

  // Cavalry artilleryman standing beside the breech in a kepi cap!
  const gunner = buildWesternHumanoid(color, secondary, {
    scale: 0.86,
    hatStyle: 'kepi',
    garment: 'tunic',
    bandolier: true,
    lowQuality: true,
  });
  gunner.root.position.set(-0.52, 0.34, -0.42);
  gunner.root.rotation.y = 0.28;
  root.add(gunner.root);

  let light = null;
  if (!lowQuality) {
    light = new THREE.PointLight(color, 0, 7.5, 1.6);
    light.position.set(0, 1.65, 0.35);
    root.add(light);
  }

  const muzzleLocal = new THREE.Vector3(0, 0.16, 0.74);

  return {
    group: root,
    setPose({ rise = 1, recoil = 0, pull = 0, time = 0, opacity = 1 } = {}) {
      cannonPivot.position.y = 1.0 + rise * 0.34;
      carriage.position.z = -recoil * 0.32;
      barrel.rotation.x = Math.PI / 2 - recoil * 0.14;
      for (const w of wheels) w.rotation.x = -recoil * 0.9;

      // Gunner leans forward and yanks firing lanyard
      gunner.bodyPivot.position.y = 0.72 + rise * 0.2;
      gunner.armR.shoulder.rotation.x = -1.1 - pull * 0.45;
      gunner.armR.shoulder.rotation.z = -0.35;
      gunner.armL.shoulder.rotation.x = -0.75;
      gunner.armL.shoulder.rotation.z = 0.25;
      gunner.applyBaseVisuals(time, opacity);

      const a = Math.max(0, Math.min(1, opacity));
      mats.spiritMat.opacity = a * 0.85;
      mats.flameMat.opacity = a * 0.82;
      mats.emberMat.opacity = a * 0.55;
      if (light) light.intensity = a * 7.0;
    },
    getMuzzleWorld(out = new THREE.Vector3()) {
      carriage.updateWorldMatrix(true, false);
      return out.copy(muzzleLocal).applyMatrix4(carriage.matrixWorld);
    },
    dispose() {
      disposeGroup(root);
    },
  };
}

/**
 * 4. BISHOP — "Alma do Caçador de Recompensas" (Long-Duster Bounty Hunter Sniper shouldering Winchester Rifle!)
 */
export function createBountyHunterSpirit(color = 0xffb840, secondary = 0xfff4c2, { lowQuality = false } = {}) {
  const h = buildWesternHumanoid(color, secondary, {
    scale: 1.12,
    hatStyle: 'wide',
    garment: 'duster',
    bandolier: true,
    lowQuality,
  });

  // Large gleaming Winchester rifle mounted cleanly at shoulder level!
  const rifleHolder = new THREE.Group();
  rifleHolder.position.set(-0.22, 0.42, 0.24);
  const rifle = createWinchesterRifle(color, secondary);
  rifle.group.scale.setScalar(1.28);
  rifleHolder.add(rifle.group);
  h.bodyPivot.add(rifleHolder);

  return {
    group: h.root,
    setPose({ rise = 1, aim = 1, glint = 0, recoil = 0, time = 0, opacity = 1 } = {}) {
      h.bodyPivot.position.y = 0.62 + rise * 0.54;
      h.bodyPivot.rotation.y = -0.24 * aim;
      h.headGroup.rotation.y = 0.24 * aim;
      h.headGroup.rotation.x = 0.16 * aim;

      // Both arms braced onto the downward-aimed Winchester rifle
      h.armR.shoulder.rotation.x = -1.1 * aim - recoil * 0.24;
      h.armR.shoulder.rotation.z = -0.18;
      h.armR.elbow.rotation.x = -0.78 * aim;

      h.armL.shoulder.rotation.x = -1.16 * aim - recoil * 0.16;
      h.armL.shoulder.rotation.z = -0.52 * aim;
      h.armL.elbow.rotation.x = -0.45 * aim;

      rifleHolder.position.set(-0.22, 0.41 + recoil * 0.04, 0.24 - recoil * 0.16);
      rifleHolder.rotation.x = 0.34 * aim - recoil * 0.22;
      rifle.setOpacity(opacity);
      rifle.setGlint(glint);

      h.applyBaseVisuals(time, opacity);
    },
    getMuzzleWorld(out = new THREE.Vector3()) {
      rifle.group.updateWorldMatrix(true, false);
      return out.copy(rifle.muzzleLocal).applyMatrix4(rifle.group.matrixWorld);
    },
    dispose() {
      disposeGroup(h.root);
    },
  };
}

/**
 * 5. PAWN — "Alma do Bandoleiro" (Nimble Bandana Bandit Spirit winding up & hurling Red Dynamite!)
 */
export function createBanditSpirit(color = 0xffa838, secondary = 0xfff0b2, { lowQuality = false } = {}) {
  const h = buildWesternHumanoid(color, secondary, {
    scale: 0.94,
    hatStyle: 'worn',
    garment: 'bandit',
    bandana: true,
    lowQuality,
  });

  // Red dynamite stick gripped in right hand before release!
  const dynGroup = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd6281c, emissive: 0x6b1008, emissiveIntensity: 0.8, roughness: 0.45 });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x26211e, roughness: 0.6, metalness: 0.5 });
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.34, 10), redMat);
  const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.032, 10), bandMat);
  b1.position.y = 0.08;
  const b2 = b1.clone();
  b2.position.y = -0.08;
  const spark = makeStarburstFlare(0xfff0a0, 0.36);
  spark.group.position.set(0.06, 0.23, 0);
  dynGroup.add(stick, b1, b2, spark.group);
  dynGroup.position.set(0, -0.08, 0.05);
  dynGroup.rotation.z = 0.35;
  h.armR.hand.add(dynGroup);

  return {
    group: h.root,
    setPose({ rise = 1, throwPhase = 0, showDynamite = true, time = 0, opacity = 1 } = {}) {
      // throwPhase: 0 (cocked far back overhead) -> 1 (full athletic overhand follow-through!)
      h.bodyPivot.position.y = 0.48 + rise * 0.44;
      h.bodyPivot.rotation.x = -0.22 + throwPhase * 0.48;
      h.bodyPivot.rotation.y = -0.35 + throwPhase * 0.58;
      h.headGroup.rotation.y = 0.3 - throwPhase * 0.45;

      // Right throwing arm whips from way behind head (-2.85 rad) straight forward (-0.95 rad)
      h.armR.shoulder.rotation.x = -2.85 + throwPhase * 2.05;
      h.armR.shoulder.rotation.z = -0.25;
      h.armR.elbow.rotation.x = -0.65 * (1 - throwPhase);

      // Left arm points forward for balance then sweeps back
      h.armL.shoulder.rotation.x = -1.2 + throwPhase * 1.45;
      h.armL.shoulder.rotation.z = 0.38;

      dynGroup.visible = showDynamite;
      spark.group.rotation.z = time * 18;
      spark.group.scale.setScalar(0.85 + Math.sin(time * 42) * 0.25);

      h.applyBaseVisuals(time, opacity);
    },
    getHandWorld(out = new THREE.Vector3()) {
      h.armR.hand.updateWorldMatrix(true, false);
      return h.armR.hand.getWorldPosition(out);
    },
    dispose() {
      disposeGroup(h.root);
    },
  };
}

