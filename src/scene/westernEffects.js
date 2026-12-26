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
 * Custom GLSL Fresnel Fire-Spirit Shader:
 * Deep translucent amber core + blazing incandescent golden-white rim glow
 * with animated upward-rising sunset flame striations (Nano Banana ethereal aesthetic!).
 */
function createSpiritBodyShader(coreHex = 0xffa832, rimHex = 0xfff6d2) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
    },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      void main() {
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.55);
        float w1 = sin(vLocal.y * 10.0 - uTime * 5.4 + vLocal.x * 4.5);
        float w2 = cos(vLocal.z * 8.5 - uTime * 3.9 + vLocal.y * 6.0);
        float flame = 0.5 + 0.5 * (w1 * 0.62 + w2 * 0.38);
        vec3 col = mix(
          uCoreColor * (0.58 + flame * 0.48),
          uRimColor * (1.38 + flame * 0.42),
          clamp(fresnel * 1.18, 0.0, 1.0)
        );
        float alpha = clamp((0.24 + fresnel * 0.72 + flame * 0.14) * uOpacity, 0.0, 0.96);
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
  });
}

/**
 * Custom GLSL GPU Vertex-Wave Sunset Flame Cloth Shader:
 * Ripples ponchos, duster coats, capes, hair, and Mustang mane/tail in desert wind
 * with frayed incandescent fire-tendril edges fading seamlessly into sunset mist.
 */
function createWaveClothShader(coreHex = 0xff9428, rimHex = 0xfff4c8, {
  windAmp = 0.18,
  fadeSides = 1.0,
  swirlFreq = 20.0,
} = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uWindAmp: { value: windAmp },
      uFadeSides: { value: fadeSides },
      uSwirlFreq: { value: swirlFreq },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uWindAmp;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec3 pos = position;
        // uv.y = 1 anchored at shoulders/neck, uv.y = 0 loose trailing hem!
        float loose = pow(1.0 - uv.y, 1.35);
        float w1 = sin(uv.y * 8.0 + uTime * 8.5 + uv.x * 4.2);
        float w2 = cos(uv.y * 12.5 + uTime * 6.0 - uv.x * 5.5);
        pos.z -= loose * uWindAmp * (0.95 + 0.55 * w1);
        pos.x += loose * uWindAmp * 0.42 * w2;
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uFadeSides;
      uniform float uSwirlFreq;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.35);
        float streak = sin(vUv.x * uSwirlFreq + sin(vUv.y * 8.5 + uTime * 5.4) * 1.45) * 0.5 + 0.5;
        float flame = sin(vUv.y * 11.0 + uTime * 6.8 + vUv.x * 6.5) * 0.5 + 0.5;
        float hemFade = smoothstep(0.0, 0.5, vUv.y + streak * 0.24 - 0.14);
        float topFade = smoothstep(1.0, 0.86, vUv.y) * 0.22 + 0.78;
        float sideFade = mix(1.0, smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x), uFadeSides);
        vec3 col = mix(
          uCoreColor * (0.85 + flame * 0.52),
          uRimColor * 1.48,
          clamp(fresnel * 0.65 + streak * 0.48, 0.0, 1.0)
        );
        float alpha = clamp(hemFade * topFade * sideFade * (0.4 + flame * 0.32 + fresnel * 0.35) * uOpacity, 0.0, 0.92);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Creates a gently curved, shoulder-draped subdivided cloth sheet anchored at top (y = 0, uv.y = 1)
 * and hanging/billowing backward toward bottom (y = -height, uv.y = 0).
 */
function buildCurvedClothGeo(width, height, { curveRadius = 0.28, flare = 0.38, backSweep = 0.35, segX = 10, segY = 12 } = {}) {
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i) / (width * 0.5); // -1 .. +1
    const ny = 0.5 - pos.getY(i) / height;  // 0 at top -> 1 at bottom hem
    const xSpread = pos.getX(i) * (1 + ny * flare);
    const arcZ = -Math.cos(ux * Math.PI * 0.46) * curveRadius * (1 - ny * 0.35) + curveRadius * 0.65;
    const sweepZ = -ny * ny * backSweep;
    pos.setXYZ(i, xSpread, -ny * height, arcZ + sweepZ);
  }
  geo.computeVertexNormals();
  return geo;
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

  const spiritMat = createSpiritBodyShader(color, secondary);
  const flameClothMat = createWaveClothShader(color, secondary, { windAmp: 0.24, fadeSides: 1.0, swirlFreq: 18.0 });
  const hoofMat = new THREE.MeshBasicMaterial({
    color: secondary,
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

  // Sculpted muscular equine torso (chest + tapered barrel + powerful haunches)
  const torsoCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.01, -0.4),
    new THREE.Vector3(0, -0.02, -0.05),
    new THREE.Vector3(0, 0.05, 0.34),
  ]);
  const torso = new THREE.Mesh(new THREE.TubeGeometry(torsoCurve, 14, 0.23, 12, false), spiritMat);
  torso.scale.set(0.88, 1.06, 1.0);
  bodyPivot.add(torso);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 10), spiritMat);
  chest.position.set(0, 0.06, 0.32);
  chest.scale.set(0.88, 1.08, 1.06);
  bodyPivot.add(chest);

  const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.255, 14, 10), spiritMat);
  haunch.position.set(0, 0.02, -0.36);
  haunch.scale.set(0.88, 1.04, 1.14);
  bodyPivot.add(haunch);

  root.scale.setScalar(1.12);

  // Graceful S-arched stallion neck + sculpted equine head
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.14, 0.34);
  bodyPivot.add(neckGroup);

  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.04, 0.0),
    new THREE.Vector3(0, 0.24, 0.14),
    new THREE.Vector3(0, 0.48, 0.24),
    new THREE.Vector3(0, 0.56, 0.28),
  ]);
  const neckGeo = new THREE.TubeGeometry(neckCurve, 14, 0.165, 10, false);
  // Taper neck smoothly toward the poll (head)
  const nPos = neckGeo.attributes.position;
  for (let i = 0; i < nPos.count; i++) {
    const ny = Math.max(0, Math.min(1, nPos.getY(i) / 0.58));
    const taper = 1.08 - ny * 0.34;
    nPos.setX(i, nPos.getX(i) * taper * 0.78);
  }
  neckGeo.computeVertexNormals();
  const neck = new THREE.Mesh(neckGeo, spiritMat);
  neckGroup.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.56, 0.28);
  neckGroup.add(headGroup);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), spiritMat);
  cranium.scale.set(0.76, 0.92, 1.18);
  headGroup.add(cranium);

  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), spiritMat);
  jaw.position.set(0, -0.075, 0.06);
  jaw.scale.set(0.82, 0.88, 1.12);
  headGroup.add(jaw);

  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.102, 0.34, 10), spiritMat);
  muzzle.rotation.x = Math.PI / 2 + 0.38;
  muzzle.position.set(0, -0.1, 0.22);
  muzzle.scale.set(0.82, 1, 0.92);
  headGroup.add(muzzle);

  // Alert pointed ears & blazing eyes
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.145, 7), spiritMat);
    ear.position.set(s * 0.062, 0.155, -0.03);
    ear.rotation.z = -s * 0.16;
    ear.rotation.x = 0.08;
    headGroup.add(ear);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), eyeMat);
    eye.position.set(s * 0.088, 0.025, 0.095);
    headGroup.add(eye);
  }

  // Flowing GPU vertex-wave fiery mane ribbons streaming off the neck crest!
  for (let i = 0; i < 3; i++) {
    const maneGeo = buildCurvedClothGeo(0.28 - i * 0.04, 0.72 + i * 0.12, {
      curveRadius: 0.08,
      flare: 0.55,
      backSweep: 0.52,
      segX: 6,
      segY: 12,
    });
    const maneRibbon = new THREE.Mesh(maneGeo, flameClothMat);
    maneRibbon.position.set((i - 1) * 0.055, 0.58 - i * 0.08, 0.14 - i * 0.07);
    maneRibbon.rotation.x = 0.45;
    maneRibbon.rotation.y = (i - 1) * 0.24;
    neckGroup.add(maneRibbon);
  }

  // Sweeping GPU vertex-wave fiery tail streaming behind haunches!
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.08, -0.56);
  bodyPivot.add(tailGroup);
  for (let i = 0; i < 2; i++) {
    const tailGeo = buildCurvedClothGeo(0.32 - i * 0.06, 0.92, {
      curveRadius: 0.1,
      flare: 0.62,
      backSweep: 0.65,
      segX: 6,
      segY: 12,
    });
    const tailRibbon = new THREE.Mesh(tailGeo, flameClothMat);
    tailRibbon.rotation.x = 0.58;
    tailRibbon.rotation.y = i === 0 ? 0.22 : -0.22;
    tailGroup.add(tailRibbon);
  }

  // Helper to build articulated muscular equine leg (upper + knee + shin + glowing flaring hoof)
  const makeLeg = (x, y, z) => {
    const hip = new THREE.Group();
    hip.position.set(x, y, z);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.048, 0.4, 10), spiritMat);
    upper.position.y = -0.2;
    hip.add(upper);

    const knee = new THREE.Group();
    knee.position.y = -0.38;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.034, 0.4, 10), spiritMat);
    shin.position.y = -0.19;
    knee.add(shin);

    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.072, 0.09, 10), hoofMat);
    hoof.position.y = -0.4;
    knee.add(hoof);

    bodyPivot.add(hip);
    return { hip, knee };
  };

  const legFL = makeLeg(-0.14, -0.05, 0.34);
  const legFR = makeLeg(0.14, -0.05, 0.34);
  const legBL = makeLeg(-0.14, -0.07, -0.34);
  const legBR = makeLeg(0.14, -0.07, -0.34);

  let light = null;
  if (!lowQuality) {
    light = new THREE.PointLight(color, 0, 7.5, 1.6);
    light.position.set(0, 1.38, 0.3);
    root.add(light);
  }

  return {
    group: root,
    setPose(rearAmt, stompAmt, time, opacity) {
      const pitch = -rearAmt * 0.68 + stompAmt * 0.54;
      bodyPivot.rotation.x = pitch;
      bodyPivot.position.y = 0.64 + rearAmt * 0.34 - stompAmt * 0.2;

      const paw = Math.sin(time * 16) * 0.18 * rearAmt * (1 - stompAmt);
      legFL.hip.rotation.x = -rearAmt * 1.18 + paw + stompAmt * 0.96;
      legFL.knee.rotation.x = rearAmt * 1.38 - stompAmt * 1.1;
      legFR.hip.rotation.x = -rearAmt * 0.98 - paw + stompAmt * 0.96;
      legFR.knee.rotation.x = rearAmt * 1.18 - stompAmt * 1.1;

      legBL.hip.rotation.x = rearAmt * 0.54;
      legBL.knee.rotation.x = -rearAmt * 0.35;
      legBR.hip.rotation.x = rearAmt * 0.46;
      legBR.knee.rotation.x = -rearAmt * 0.28;

      neckGroup.rotation.x = -rearAmt * 0.14 + stompAmt * 0.28;
      headGroup.rotation.x = rearAmt * 0.24 + stompAmt * 0.26;
      tailGroup.rotation.x = rearAmt * 0.22;

      const a = Math.max(0, Math.min(1, opacity));
      spiritMat.uniforms.uTime.value = time;
      spiritMat.uniforms.uOpacity.value = a;
      flameClothMat.uniforms.uTime.value = time;
      flameClothMat.uniforms.uOpacity.value = a * 0.92;
      hoofMat.opacity = a * 0.92;
      eyeMat.opacity = a;
      if (light) light.intensity = a * 7.0;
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
  const spiritMat = createSpiritBodyShader(color, secondary);
  const clothMat = createWaveClothShader(color, secondary, { windAmp: 0.22, fadeSides: 1.0, swirlFreq: 20.0 });
  const vortexMat = createWaveClothShader(color, secondary, { windAmp: 0.08, fadeSides: 0.0, swirlFreq: 24.0 });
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
  return { spiritMat, clothMat, vortexMat, flameMat, emberMat, eyeMat };
}

function buildCowboyHat(mats, { style = 'wide' } = {}) {
  const hat = new THREE.Group();
  if (style === 'kepi') {
    // Frontier cavalry artilleryman kepi cap
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.165, 0.14, 14), mats.spiritMat);
    crown.position.y = 0.065;
    crown.rotation.x = 0.18;
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.022, 12, 1, false, -Math.PI * 0.45, Math.PI * 0.9), mats.spiritMat);
    visor.position.set(0, 0.01, 0.085);
    visor.rotation.x = 0.22;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.015, 6, 18), mats.flameMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.025;
    hat.add(crown, visor, band);
    return hat;
  }

  // Authentic sculpted Stetson cowboy hat: curled-up side brims + dipped front/back + pinched creased crown!
  const brimR = style === 'cowgirl' ? 0.36 : style === 'worn' ? 0.33 : 0.39;
  const brimGeo = new THREE.RingGeometry(0.145, brimR, 32, 4);
  brimGeo.rotateX(-Math.PI / 2);
  const bPos = brimGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const z = bPos.getZ(i);
    const r = Math.hypot(x, z);
    const nr = Math.max(0, (r - 0.145) / (brimR - 0.145));
    const ux = x / (r + 0.0001);
    const uz = z / (r + 0.0001);
    // Curl left & right sides gracefully UP; dip front & back slightly DOWN!
    const sideCurl = (style === 'cowgirl' ? 0.12 : 0.095) * nr * nr * (ux * ux);
    const frontDip = -0.048 * nr * nr * (uz * uz);
    bPos.setXYZ(i, x * 0.94, sideCurl + frontDip, z * 1.14);
  }
  brimGeo.computeVertexNormals();
  const brimTop = new THREE.Mesh(brimGeo, mats.spiritMat);
  // Subtle underside glow layer (DoubleSide) so curved brim reads crisply from low camera angles too
  const brimBot = new THREE.Mesh(brimGeo, mats.emberMat);
  brimBot.position.y = -0.006;

  // Pinched Stetson crown with subtle top center crease
  const crownGeo = new THREE.CylinderGeometry(0.135, 0.178, 0.23, 18, 6);
  const cPos = crownGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const x = cPos.getX(i);
    const y = cPos.getY(i);
    const z = cPos.getZ(i);
    const topF = Math.max(0, (y + 0.115) / 0.23);
    // Center crease running front-to-back + front pinch!
    const crease = topF > 0.72 ? -0.042 * ((topF - 0.72) / 0.28) * Math.exp(-x * x * 130) : 0;
    const pinch = z > 0.02 && topF > 0.35 ? 1.0 - 0.22 * topF * Math.min(1, z / 0.16) : 1.0;
    cPos.setXYZ(i, x * 0.9 * pinch, y + crease, z * 1.14);
  }
  crownGeo.computeVertexNormals();
  const crown = new THREE.Mesh(crownGeo, mats.spiritMat);
  crown.position.y = 0.11;

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.016, 6, 20), mats.flameMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.028;
  band.scale.set(0.92, 1.14, 1);

  hat.add(brimTop, brimBot, crown, band);
  return hat;
}

/**
 * Shared articulated Western Spirit humanoid (facing +Z, emerging from swirling fire vortex mist).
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

  // Swirling spectral ghost fire-vortex rising seamlessly out of the Staunton chess piece below
  const vortexPts = [
    new THREE.Vector2(0.06, -0.82),
    new THREE.Vector2(0.18, -0.62),
    new THREE.Vector2(0.28, -0.34),
    new THREE.Vector2(0.21, -0.06),
  ];
  const vortexMesh = new THREE.Mesh(new THREE.LatheGeometry(vortexPts, 18), mats.vortexMat);
  bodyPivot.add(vortexMesh);

  // 2 ascending helical sunset-flame ribbons coiling upward from the chess piece into the spirit waist!
  const helixGroup = new THREE.Group();
  bodyPivot.add(helixGroup);
  for (const phase of [0, Math.PI]) {
    const hPts = [];
    for (let i = 0; i <= 18; i++) {
      const f = i / 18;
      const ang = phase + f * Math.PI * 2.6;
      const rad = 0.14 + Math.sin(f * Math.PI) * 0.22;
      hPts.push(new THREE.Vector3(Math.cos(ang) * rad, -0.82 + f * 0.88, Math.sin(ang) * rad));
    }
    const hTube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hPts), 24, 0.018, 6, false), mats.flameMat);
    helixGroup.add(hTube);
  }

  // Sculpted Lathe heroic torso (flared hips -> athletic tapered waist -> broad chest/shoulders)
  const torsoPts = [
    new THREE.Vector2(0.19, -0.14),
    new THREE.Vector2(0.155, 0.0),
    new THREE.Vector2(0.185, 0.18),
    new THREE.Vector2(0.245, 0.39),
    new THREE.Vector2(0.23, 0.50),
    new THREE.Vector2(0.095, 0.56),
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), mats.spiritMat);
  torso.scale.set(1.16, 1, 0.74);
  bodyPivot.add(torso);

  // Sculpted neck + collar
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.16, 10), mats.spiritMat);
  neck.position.set(0, 0.58, 0.01);
  bodyPivot.add(neck);

  // Gunbelt + glowing western buckle + side holster
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.188, 0.068, 14), mats.flameMat);
  belt.position.y = -0.02;
  belt.scale.set(1.14, 1, 0.82);
  bodyPivot.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.075, 0.03), mats.eyeMat);
  buckle.position.set(0, -0.02, 0.16);
  bodyPivot.add(buckle);

  if (bandolier) {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.022, 6, 20), mats.flameMat);
    strap.position.set(0, 0.26, 0.02);
    strap.rotation.set(0.24, 0.18, -0.6);
    strap.scale.set(1.06, 1.32, 0.64);
    bodyPivot.add(strap);
  }

  // Flowing GPU Vertex-Wave Garment (Clint Eastwood Poncho / Cowgirl Cape / Bounty Hunter Duster / Bandit Scarf!)
  if (garment === 'poncho') {
    // Draped shoulder poncho mantle + wide rippling golden Clint Eastwood back-poncho!
    const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.44, 0.42, 18, 4, true), mats.clothMat);
    mantle.position.set(0, 0.36, -0.01);
    mantle.scale.set(1.15, 1, 0.92);
    bodyPivot.add(mantle);

    const ponchoBack = new THREE.Mesh(
      buildCurvedClothGeo(0.86, 0.98, { curveRadius: 0.24, flare: 0.48, backSweep: 0.42, segX: 12, segY: 14 }),
      mats.clothMat
    );
    ponchoBack.position.set(0, 0.54, -0.2);
    bodyPivot.add(ponchoBack);
  } else if (garment === 'cape') {
    // Sweeping dramatic Cowgirl duster-cape billowing wide in sunset wind
    const capeGeo = buildCurvedClothGeo(0.92, 1.12, { curveRadius: 0.22, flare: 0.56, backSweep: 0.52, segX: 12, segY: 14 });
    const cape = new THREE.Mesh(capeGeo, mats.clothMat);
    cape.position.set(0, 0.54, -0.2);
    bodyPivot.add(cape);
  } else if (garment === 'duster') {
    // Long split-tail Bounty Hunter duster coat + upturned collar!
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.14, 14, 1, true, Math.PI * 0.65, Math.PI * 1.7), mats.spiritMat);
    collar.position.set(0, 0.57, -0.01);
    bodyPivot.add(collar);
    for (const s of [-1, 1]) {
      const tailGeo = buildCurvedClothGeo(0.46, 1.08, { curveRadius: 0.14, flare: 0.42, backSweep: 0.48, segX: 8, segY: 12 });
      const coatTail = new THREE.Mesh(tailGeo, mats.clothMat);
      coatTail.position.set(s * 0.18, 0.48, -0.18);
      coatTail.rotation.y = s * 0.26;
      bodyPivot.add(coatTail);
    }
  } else if (garment === 'bandit') {
    // Fluttering bandana tails streaming behind neck
    for (const s of [-1, 1]) {
      const scarfGeo = buildCurvedClothGeo(0.18, 0.52, { curveRadius: 0.04, flare: 0.35, backSweep: 0.45, segX: 4, segY: 8 });
      const scarf = new THREE.Mesh(scarfGeo, mats.clothMat);
      scarf.position.set(s * 0.08, 0.56, -0.14);
      scarf.rotation.y = s * 0.25;
      bodyPivot.add(scarf);
    }
  }

  // Sculpted Head + Defined Jawline/Nose + Glowing Eyes + Curved Stetson Hat
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.72, 0.02);
  bodyPivot.add(headGroup);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.148, 14, 10), mats.spiritMat);
  cranium.scale.set(0.88, 1.02, 0.96);
  headGroup.add(cranium);

  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.072, 0.14, 10), mats.spiritMat);
  jaw.position.set(0, -0.09, 0.025);
  jaw.scale.set(0.92, 1, 0.95);
  headGroup.add(jaw);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.065, 5), mats.spiritMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.015, 0.145);
  headGroup.add(nose);

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), mats.eyeMat);
    eye.position.set(s * 0.056, 0.022, 0.132);
    headGroup.add(eye);
  }

  if (bandana) {
    // Sculpted outlaw triangle bandana mask across lower face
    const mask = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.24, 10), mats.clothMat);
    mask.rotation.x = Math.PI;
    mask.position.set(0, -0.085, 0.055);
    headGroup.add(mask);
  }

  if (hairPlumes) {
    // Flowing GPU wave-fire hair ribbons streaming out from under the cowgirl hat!
    for (let i = 0; i < 3; i++) {
      const hairGeo = buildCurvedClothGeo(0.24, 0.56, { curveRadius: 0.06, flare: 0.45, backSweep: 0.46, segX: 5, segY: 10 });
      const hair = new THREE.Mesh(hairGeo, mats.clothMat);
      hair.position.set((i - 1) * 0.09, 0.04, -0.12);
      hair.rotation.y = (i - 1) * 0.3;
      headGroup.add(hair);
    }
  }

  const hat = buildCowboyHat(mats, { style: hatStyle });
  hat.position.set(0, 0.11, 0);
  if (hatStyle === 'worn') hat.rotation.z = -0.1;
  headGroup.add(hat);

  // Articulated Sculpted Arms (broad shoulder deltoid -> tapered sleeve -> forearm -> hand)
  const makeArm = (side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.29, 0.45, 0.01);
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.078, 10, 8), mats.spiritMat);
    shoulder.add(deltoid);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.052, 0.34, 10), mats.spiritMat);
    upper.position.y = -0.17;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.33;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.044, 0.32, 10), mats.spiritMat);
    forearm.position.y = -0.16;
    elbow.add(forearm);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.012, 6, 12), mats.flameMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.3;
    elbow.add(cuff);

    const hand = new THREE.Group();
    hand.position.y = -0.33;
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.054, 8, 6), mats.spiritMat);
    hand.add(fist);
    elbow.add(hand);

    bodyPivot.add(shoulder);
    return { shoulder, elbow, hand };
  };

  const armR = makeArm(-1); // In +Z facing coords, -X is character's Right!
  const armL = makeArm(1);

  let light = null;
  if (!lowQuality) {
    light = new THREE.PointLight(color, 0, 7.5, 1.6);
    light.position.set(0, 1.58, 0.25);
    root.add(light);
  }

  root.scale.setScalar(scale);

  const applyBaseVisuals = (time, opacity) => {
    const a = Math.max(0, Math.min(1, opacity));
    mats.spiritMat.uniforms.uTime.value = time;
    mats.spiritMat.uniforms.uOpacity.value = a;
    mats.clothMat.uniforms.uTime.value = time;
    mats.clothMat.uniforms.uOpacity.value = a * 0.92;
    mats.vortexMat.uniforms.uTime.value = time;
    mats.vortexMat.uniforms.uOpacity.value = a * 0.72;
    mats.flameMat.opacity = a * 0.85;
    mats.emberMat.opacity = a * 0.42;
    mats.eyeMat.opacity = a;
    helixGroup.rotation.y = time * 3.4;
    if (light) light.intensity = a * 6.5;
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

  // Spectral wheeled frontier Napoleon cannon mounted dramatically over the Rook's battlements
  const cannonPivot = new THREE.Group();
  cannonPivot.position.set(0, 1.32, 0.06);
  root.add(cannonPivot);

  const carriage = new THREE.Group();
  cannonPivot.add(carriage);

  // Sculpted 19th-century Napoleon field cannon barrel via LatheGeometry (+Y -> rotated to +Z!)
  const barrelProfile = [
    new THREE.Vector2(0.01, -0.58),
    new THREE.Vector2(0.075, -0.54), // cascabel knob
    new THREE.Vector2(0.045, -0.46), // cascabel neck
    new THREE.Vector2(0.185, -0.42), // breech base ring
    new THREE.Vector2(0.175, -0.18), // first reinforce
    new THREE.Vector2(0.188, -0.16), // astragal ring
    new THREE.Vector2(0.158, -0.14),
    new THREE.Vector2(0.132, 0.34),  // graceful chase taper
    new THREE.Vector2(0.145, 0.36),  // chase astragal
    new THREE.Vector2(0.12, 0.38),
    new THREE.Vector2(0.112, 0.62),  // muzzle neck
    new THREE.Vector2(0.152, 0.70),  // flared bell muzzle!
    new THREE.Vector2(0.132, 0.73),
    new THREE.Vector2(0.088, 0.73),  // bore lip
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelProfile, 22);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, mats.spiritMat);
  barrel.position.set(0, 0.17, 0.08);
  carriage.add(barrel);

  // Glowing muzzle ring & trunnion axle pin
  const muzzleGlow = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.016, 8, 20), mats.flameMat);
  muzzleGlow.position.set(0, 0.17, 0.79);
  carriage.add(muzzleGlow);

  // Sculpted twin cheek-plate wooden cannon carriage trail
  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.92), mats.spiritMat);
    cheek.position.set(s * 0.11, -0.02, -0.2);
    cheek.rotation.x = 0.25;
    carriage.add(cheek);
  }
  const trailShoe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.26, 8), mats.flameMat);
  trailShoe.rotation.z = Math.PI / 2;
  trailShoe.position.set(0, -0.14, -0.64);
  carriage.add(trailShoe);

  // Axle + 2 large 10-spoked frontier artillery wheels
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.88, 10), mats.flameMat);
  axle.rotation.z = Math.PI / 2;
  axle.position.set(0, -0.02, 0.1);
  carriage.add(axle);

  const wheels = [];
  for (const s of [-1, 1]) {
    const wheel = new THREE.Group();
    wheel.position.set(s * 0.42, -0.02, 0.1);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.03, 10, 26), mats.spiritMat);
    rim.rotation.y = Math.PI / 2;
    const glowRim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.014, 6, 26), mats.flameMat);
    glowRim.rotation.y = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 10), mats.flameMat);
    hub.rotation.z = Math.PI / 2;
    wheel.add(rim, glowRim, hub);
    for (let k = 0; k < 5; k++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.66, 6), mats.spiritMat);
      spoke.rotation.x = (k * Math.PI) / 5;
      wheel.add(spoke);
    }
    carriage.add(wheel);
    wheels.push(wheel);
  }

  // Cavalry artilleryman standing beside the breech in a kepi cap!
  const gunner = buildWesternHumanoid(color, secondary, {
    scale: 0.88,
    hatStyle: 'kepi',
    garment: 'tunic',
    bandolier: true,
    lowQuality: true,
  });
  gunner.root.position.set(-0.54, 0.34, -0.42);
  gunner.root.rotation.y = 0.28;
  root.add(gunner.root);

  let light = null;
  if (!lowQuality) {
    light = new THREE.PointLight(color, 0, 7.5, 1.6);
    light.position.set(0, 1.65, 0.35);
    root.add(light);
  }

  const muzzleLocal = new THREE.Vector3(0, 0.17, 0.82);

  return {
    group: root,
    setPose({ rise = 1, recoil = 0, pull = 0, time = 0, opacity = 1 } = {}) {
      cannonPivot.position.y = 1.0 + rise * 0.34;
      carriage.position.z = -recoil * 0.32;
      barrel.rotation.x = -recoil * 0.14;
      for (const w of wheels) w.rotation.x = -recoil * 0.9;

      // Gunner leans forward and yanks firing lanyard
      gunner.bodyPivot.position.y = 0.72 + rise * 0.2;
      gunner.armR.shoulder.rotation.x = -1.1 - pull * 0.45;
      gunner.armR.shoulder.rotation.z = -0.35;
      gunner.armL.shoulder.rotation.x = -0.75;
      gunner.armL.shoulder.rotation.z = 0.25;
      gunner.applyBaseVisuals(time, opacity);

      const a = Math.max(0, Math.min(1, opacity));
      mats.spiritMat.uniforms.uTime.value = time;
      mats.spiritMat.uniforms.uOpacity.value = a;
      mats.flameMat.opacity = a * 0.85;
      mats.emberMat.opacity = a * 0.45;
      if (light) light.intensity = a * 7.2;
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

/* ============================================================================
 *  NANO BANANA HOLOGRAPHIC FIRE SPIRITS ("Almas Fotorrealistas do Faroeste")
 *  Uses the 6 dedicated pure-black Nano Banana spirit artworks rendered via a
 *  dual-layer GPU living-fire shader (warm contrast backing + additive flame
 *  shimmer + upward reveal wipe + auto-facing flip + exact 3D muzzle anchors).
 * ============================================================================ */

const SPIRIT_ART_SPECS = {
  king:   { url: './themes/faroeste/spirits/spirit-king.jpg',   size: 2.45, baseY: 1.56, anchorX: 0.44, muzzle: [0.93, 0.72] },
  queen:  { url: './themes/faroeste/spirits/spirit-queen.jpg',  size: 2.42, baseY: 1.52, anchorX: 0.45, muzzle: [0.92, 0.61] },
  knight: { url: './themes/faroeste/spirits/spirit-knight.jpg', size: 2.52, baseY: 1.46, anchorX: 0.48, muzzle: [0.86, 0.48] },
  rook:   { url: './themes/faroeste/spirits/spirit-rook.jpg',   size: 2.52, baseY: 1.54, anchorX: 0.46, muzzle: [0.93, 0.58] },
  bishop: { url: './themes/faroeste/spirits/spirit-bishop.jpg', size: 2.52, baseY: 1.54, anchorX: 0.44, muzzle: [0.93, 0.68], glint: [0.68, 0.71] },
  pawn:   { url: './themes/faroeste/spirits/spirit-pawn.jpg',   size: 2.18, baseY: 1.38, anchorX: 0.48, muzzle: [0.27, 0.79] },
};

const SPIRIT_TEX_CACHE = new Map();
const _spiritTexLoader = new THREE.TextureLoader();

function getSpiritTexture(kind) {
  const spec = SPIRIT_ART_SPECS[kind] || SPIRIT_ART_SPECS.king;
  if (SPIRIT_TEX_CACHE.has(kind)) return SPIRIT_TEX_CACHE.get(kind);
  const tex = _spiritTexLoader.load(spec.url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  SPIRIT_TEX_CACHE.set(kind, tex);
  return tex;
}

/**
 * Preloads all 6 Nano Banana Faroeste spirit textures so the very first capture has zero pop-in.
 */
export function preloadWesternSpirits() {
  for (const kind of Object.keys(SPIRIT_ART_SPECS)) {
    getSpiritTexture(kind);
  }
}

function createSpiritArtShader(tex, {
  tint = new THREE.Vector3(1.12, 0.96, 0.76),
  boost = 1.25,
  shimmerAmp = 1.0,
  isBacking = false,
} = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uFlipX: { value: 0 },
      uReveal: { value: 1 },
      uTint: { value: tint.clone() },
      uBoost: { value: boost },
      uShimmerAmp: { value: shimmerAmp },
      uIsBacking: { value: isBacking ? 1.0 : 0.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uShimmerAmp;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 pos = position;
        // Subtle living-flame breathing sway toward the upper silhouette
        float sway = sin(uv.y * 5.2 - uTime * 4.8 + uv.x * 2.5) * 0.026 * uv.y * uShimmerAmp;
        pos.x += sway;
        pos.z += cos(uv.y * 4.5 - uTime * 3.9) * 0.018 * uv.y * uShimmerAmp;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uFlipX;
      uniform float uReveal;
      uniform vec3 uTint;
      uniform float uBoost;
      uniform float uShimmerAmp;
      uniform float uIsBacking;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        if (uFlipX > 0.5) uv.x = 1.0 - uv.x;

        // Subtle heat-shimmer UV ripple (living fire motion without blurring crisp Nano Banana art!)
        float rx = sin(uv.y * 17.0 - uTime * 7.2 + uv.x * 5.5) * 0.0032 * uShimmerAmp;
        float ry = cos(uv.x * 15.0 - uTime * 5.6) * 0.0022 * uShimmerAmp;
        vec2 suv = clamp(uv + vec2(rx, ry), 0.002, 0.998);

        vec3 tex = texture2D(uMap, suv).rgb;

        // Smooth border feathering so zero rectangular edges can EVER appear
        float edgeX = smoothstep(0.0, 0.055, vUv.x) * smoothstep(1.0, 0.945, vUv.x);
        float edgeY = smoothstep(0.0, 0.055, vUv.y) * smoothstep(1.0, 0.945, vUv.y);
        float edgeMask = edgeX * edgeY;

        // Upward fiery emergence wipe (uReveal: 0 -> 1 rises out of the chess piece!)
        float waveEdge = sin(vUv.x * 16.0 + uTime * 7.5) * 0.045;
        float revealMask = smoothstep(vUv.y - 0.16, vUv.y + 0.05, uReveal + waveEdge);

        // Clean pure-black removal
        float lum = max(tex.r, max(tex.g, tex.b));
        float blackCut = smoothstep(0.045, 0.21, lum);
        float mask = blackCut * edgeMask * revealMask * uOpacity;

        if (uIsBacking > 0.5) {
          // Warm dark-amber contrast backing so spirit stays ultra-crisp even over bright sandstone tiles!
          float a = clamp(pow(lum, 0.72) * mask * 0.74, 0.0, 0.82);
          if (a < 0.015) discard;
          vec3 backCol = tex * uTint * 0.42;
          gl_FragColor = vec4(backCol, a);
        } else {
          // Blazing luminous Nano Banana fire layer (AdditiveBlending!)
          float pulse = 0.95 + 0.07 * sin(uTime * 10.5 + uv.y * 9.0);
          vec3 col = tex * uTint * uBoost * pulse * mask;
          float a = clamp(lum * mask, 0.0, 1.0);
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        }
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: isBacking ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
}

/**
 * Creates a shimmering 3D holographic Nano Banana Western Fire Spirit that:
 * - Always faces the camera cleanly upright (cylindrical-hybrid billboard)
 * - Automatically flips horizontally so the character ALWAYS faces the enemy target
 * - Renders dual-layer (warm contrast backing + blazing additive fire + volumetric depth echo)
 * - Reports exact 3D world-space muzzle/hand/glint anchor coordinates for 3D bullets/lasso/cannonball/dynamite!
 */
export function createNanoBananaSpirit(kind, color = 'w', { lowQuality = false } = {}) {
  const spec = SPIRIT_ART_SPECS[kind] || SPIRIT_ART_SPECS.king;
  const tex = getSpiritTexture(kind);
  const isWhite = color === 'w';
  // White: solar golden sunset fire; Black: blazing copper-crimson inferno!
  const tint = isWhite
    ? new THREE.Vector3(1.12, 0.98, 0.80)
    : new THREE.Vector3(1.26, 0.64, 0.36);
  const lightHex = isWhite ? 0xffb840 : 0xff6220;

  const root = new THREE.Group();
  const billPivot = new THREE.Group();
  root.add(billPivot);

  const planeGroup = new THREE.Group();
  billPivot.add(planeGroup);

  const planeGeo = new THREE.PlaneGeometry(spec.size, spec.size, 8, 10);

  // Layer 1: Warm dark-amber contrast backing (keeps art super legible against bright tiles & sky!)
  const backMat = createSpiritArtShader(tex, { tint, boost: 0.9, shimmerAmp: 0.8, isBacking: true });
  const backMesh = new THREE.Mesh(planeGeo, backMat);
  backMesh.position.z = -0.018;
  backMesh.renderOrder = 4;
  planeGroup.add(backMesh);

  // Layer 2: Blazing photorealistic Nano Banana fire layer (AdditiveBlending!)
  const frontMat = createSpiritArtShader(tex, { tint, boost: 1.24, shimmerAmp: 1.0, isBacking: false });
  const frontMesh = new THREE.Mesh(planeGeo, frontMat);
  frontMesh.position.z = 0.01;
  frontMesh.renderOrder = 5;
  planeGroup.add(frontMesh);

  // Layer 3: Subtle holographic rear depth echo (gives 3D volume off-axis!)
  let echoMat = null;
  if (!lowQuality) {
    echoMat = createSpiritArtShader(tex, { tint, boost: 0.72, shimmerAmp: 1.6, isBacking: false });
    const echoMesh = new THREE.Mesh(planeGeo, echoMat);
    echoMesh.position.z = -0.095;
    echoMesh.scale.setScalar(1.06);
    echoMesh.renderOrder = 3;
    planeGroup.add(echoMesh);
  }

  // Optional 3D starburst scope glint (used by Bishop's Winchester rifle!)
  let glintFlare = null;
  if (spec.glint) {
    glintFlare = makeStarburstFlare(isWhite ? 0xfff8dc : 0xffd27a, 0.52);
    glintFlare.mat.opacity = 0;
    glintFlare.group.position.z = 0.06;
    planeGroup.add(glintFlare.group);
  }

  let light = null;
  if (!lowQuality) {
    light = new THREE.PointLight(lightHex, 0, 7.5, 1.6);
    light.position.set(0, spec.baseY, 0.2);
    root.add(light);
  }

  let curFlipX = 0;
  let curFacingSign = 1;
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _toCam = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _toVic = new THREE.Vector3();
  const _mat4 = new THREE.Matrix4();

  const updateFacing = (camera, originPos, victimPos) => {
    if (!camera) return;
    _toCam.subVectors(camera.position, originPos);
    // Keep spirit cleanly upright with gentle pitch tilt toward camera
    _toCam.y *= 0.24;
    if (_toCam.lengthSq() < 0.001) _toCam.set(0, 0, 1);
    _toCam.normalize();
    _right.crossVectors(_worldUp, _toCam).normalize();
    _up.crossVectors(_toCam, _right).normalize();
    _mat4.makeBasis(_right, _up, _toCam);
    billPivot.quaternion.setFromRotationMatrix(_mat4);

    if (victimPos) {
      _toVic.subVectors(victimPos, originPos).setY(0);
      curFacingSign = _toVic.dot(_right) >= 0 ? 1 : -1;
      curFlipX = curFacingSign < 0 ? 1 : 0;
    }
  };

  const getUvWorld = (u, v, out = new THREE.Vector3()) => {
    const ux = curFlipX > 0.5 ? (1 - u) : u;
    const lx = (ux - 0.5) * spec.size;
    const ly = (v - 0.5) * spec.size;
    planeGroup.updateWorldMatrix(true, false);
    return out.set(lx, ly, 0.05).applyMatrix4(planeGroup.matrixWorld);
  };

  return {
    group: root,
    setPose({
      camera,
      originPos,
      victimPos,
      rise = 1,
      reveal = 1.15,
      recoil = 0,
      tilt = 0,
      scale = 1,
      yOffset = 0,
      glint = 0,
      time = 0,
      opacity = 1,
    } = {}) {
      if (originPos) root.position.copy(originPos);
      updateFacing(camera, root.position, victimPos);

      // Center character body cleanly over the chess piece (accounting for outstretched weapon to the right!)
      const shiftX = (0.5 - spec.anchorX) * spec.size * curFacingSign;
      planeGroup.position.set(
        shiftX - curFacingSign * recoil * 0.16,
        spec.baseY * (0.68 + 0.32 * rise) + yOffset,
        0
      );
      planeGroup.rotation.z = curFacingSign * (tilt + recoil * 0.09);
      planeGroup.scale.setScalar(scale * (0.86 + 0.14 * rise));

      const a = Math.max(0, Math.min(1, opacity));
      for (const m of [backMat, frontMat, echoMat]) {
        if (!m) continue;
        m.uniforms.uTime.value = time;
        m.uniforms.uOpacity.value = m === echoMat ? a * 0.28 : a;
        m.uniforms.uFlipX.value = curFlipX;
        m.uniforms.uReveal.value = reveal;
      }

      if (glintFlare && spec.glint) {
        const gu = curFlipX > 0.5 ? (1 - spec.glint[0]) : spec.glint[0];
        glintFlare.group.position.set((gu - 0.5) * spec.size, (spec.glint[1] - 0.5) * spec.size, 0.07);
        glintFlare.mat.opacity = Math.max(0, Math.min(1, glint));
        glintFlare.group.scale.setScalar(0.35 + glint * 1.25);
        glintFlare.group.rotation.z = time * 4 + glint * 2.5;
      }

      if (light) light.intensity = a * 6.8;
    },
    getMuzzleWorld(out = new THREE.Vector3()) {
      return getUvWorld(spec.muzzle[0], spec.muzzle[1], out);
    },
    dispose() {
      // Dispose only temporary geometries & materials — keep cached textures in SPIRIT_TEX_CACHE!
      planeGeo.dispose();
      backMat.dispose();
      frontMat.dispose();
      if (echoMat) echoMat.dispose();
      if (glintFlare) disposeGroup(glintFlare.group);
    },
  };
}


