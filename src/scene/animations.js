import * as THREE from 'three';

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
function easeInQuad(t) { return t * t; }

export function resetPiecePose(piece) {
  const ud = piece.userData;
  if (!ud || !ud.rig) return;
  const { rig, statueHolder, baseScale, baseWeaponRot, baseWeaponLRot, baseBoneRot, baseBodyPos, baseBodyRot } = ud;
  rig.body.position.copy(baseBodyPos);
  rig.body.rotation.copy(baseBodyRot);
  rig.body.scale.set(1, 1, 1);
  if (statueHolder && baseScale) statueHolder.scale.setScalar(baseScale);
  if (rig.bones && baseBoneRot) {
    for (const [k, b] of Object.entries(rig.bones)) {
      if (baseBoneRot[k]) b.rotation.copy(baseBoneRot[k]);
    }
  }
  if (rig.weapon && baseWeaponRot) rig.weapon.rotation.copy(baseWeaponRot);
  if (rig.weaponL && baseWeaponLRot) rig.weaponL.rotation.copy(baseWeaponLRot);
  if (rig.head) rig.head.rotation.set(0, 0, 0);
  if (rig.guardian) rig.guardian.position.z = rig.guardian.userData?.baseZ ?? rig.guardian.position.z;
}

export function shortestAngleDelta(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
    this.lowQuality = false;
    this.chunkGeo = new THREE.DodecahedronGeometry(0.085, 0);
    this.slabGeo = new THREE.BoxGeometry(0.14, 0.045, 0.11);
    this.sparkGeo = new THREE.OctahedronGeometry(0.048, 0);
    this.hintGroup = new THREE.Group();
    this.hintGroup.visible = false;
    this.scene.add(this.hintGroup);
  }

  setLowQuality(low) {
    this.lowQuality = Boolean(low);
  }

  clearAll() {
    for (const item of this.active) {
      if (item.group) this.scene.remove(item.group);
      if (item.dispose) item.dispose();
    }
    this.active = [];
    this.clearHintArrow();
  }

  clearHintArrow() {
    while (this.hintGroup.children.length > 0) {
      const c = this.hintGroup.children.pop();
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
    }
    this.hintGroup.visible = false;
  }

  showHintArrow(fromPos, toPos, color = 0x5be39d) {
    this.clearHintArrow();
    const dir = new THREE.Vector3().subVectors(toPos, fromPos);
    const len = dir.length();
    if (len < 0.1) return;

    const mid = new THREE.Vector3().addVectors(fromPos, toPos).multiplyScalar(0.5);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.88, depthWrite: false });

    const headLen = 0.42;
    const shaftLen = Math.max(0.15, len - headLen);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, shaftLen), mat);
    shaft.position.copy(fromPos).addScaledVector(dir.clone().normalize(), shaftLen / 2);
    shaft.position.y = 0.08;
    shaft.lookAt(toPos.x, 0.08, toPos.z);

    const headShape = new THREE.Shape();
    headShape.moveTo(0, 0);
    headShape.lineTo(-0.26, -headLen);
    headShape.lineTo(0.26, -headLen);
    headShape.closePath();
    const headGeo = new THREE.ExtrudeGeometry(headShape, { depth: 0.05, bevelEnabled: false });
    headGeo.rotateX(Math.PI / 2);
    const head = new THREE.Mesh(headGeo, mat);
    head.position.set(toPos.x, 0.11, toPos.z);
    head.lookAt(toPos.x + dir.x, 0.11, toPos.z + dir.z);

    this.hintGroup.add(shaft, head);
    this.hintGroup.userData.baseY = mid.y;
    this.hintGroup.visible = true;
  }

  spawnShockwave(pos, color, { maxRadius = 2.1, duration = 0.62, y = 0.06, opacity = 0.9, inner = 0.28, outer = 0.52 } = {}) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 32), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, y, pos.z);
    this.scene.add(mesh);
    const entry = {
      group: mesh,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        const s = 0.35 + easeOutCubic(p) * maxRadius * 2;
        mesh.scale.setScalar(s);
        mat.opacity = (1 - p) * opacity;
      },
      dispose: () => { mesh.geometry.dispose(); mat.dispose(); },
    };
    this.active.push(entry);
  }

  spawnChargeAura(pos, color, secondary, { duration = 0.65, height = 1.0, arcane = false, showOrb = true } = {}) {
    const group = new THREE.Group();
    group.position.set(pos.x, 0, pos.z);

    const ringMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.48, 28), ringMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.045;
    group.add(outerRing);

    const innerMat = new THREE.MeshBasicMaterial({
      color: secondary, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const runePoly = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.31, arcane ? 6 : 4), innerMat);
    runePoly.rotation.x = -Math.PI / 2;
    runePoly.position.y = 0.055;
    group.add(runePoly);

    let orb = null;
    if (arcane && showOrb) {
      orb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), innerMat);
      orb.position.set(0, height, 0);
      group.add(orb);
    }

    const motes = [];
    const moteCount = arcane ? 12 : 8;
    for (let i = 0; i < moteCount; i++) {
      const m = new THREE.Mesh(this.sparkGeo, i % 2 === 0 ? ringMat : innerMat);
      const ang = (i / moteCount) * Math.PI * 2;
      const rad = 0.62 + (i % 3) * 0.14;
      group.add(m);
      motes.push({ m, ang, rad, y0: 0.12 + (i % 4) * 0.18 });
    }

    this.scene.add(group);
    const entry = {
      group,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        const env = p < 0.78 ? easeOutCubic(p / 0.78) : 1 - (p - 0.78) / 0.22;
        ringMat.opacity = env * 0.85;
        innerMat.opacity = env * 0.9;
        outerRing.scale.setScalar(arcane ? 0.75 + env * 0.55 : 1.2 - env * 0.35);
        runePoly.rotation.z = p * Math.PI * (arcane ? 2.5 : 1.2);
        runePoly.scale.setScalar(0.65 + env * 0.6);
        if (orb) {
          orb.scale.setScalar(0.2 + env * (1.05 + Math.sin(p * 28) * 0.14));
        }
        for (const mt of motes) {
          const pull = arcane ? 1 - easeInQuad(p) : 1 - p * 0.65;
          const a = mt.ang + p * (arcane ? 4.2 : 1.8);
          mt.m.position.set(
            Math.cos(a) * mt.rad * pull,
            mt.y0 + (height - mt.y0) * easeInOutCubic(p),
            Math.sin(a) * mt.rad * pull
          );
          mt.m.scale.setScalar(Math.max(0.1, (1 - p * 0.3) * 0.95));
        }
      },
      dispose: () => {
        outerRing.geometry.dispose();
        runePoly.geometry.dispose();
        if (orb) orb.geometry.dispose();
        ringMat.dispose();
        innerMat.dispose();
      },
    };
    this.active.push(entry);
  }

  spawnBeam(fromPos, toPos, color, { secondary = 0xffffff, duration = 0.62, radius = 0.11, startY = 1.05, endY = 0.78 } = {}) {
    const start = fromPos.clone().setY(startY);
    const end = toPos.clone().setY(endY);
    const diff = new THREE.Vector3().subVectors(end, start);
    const len = Math.max(0.1, diff.length());
    const dir = diff.clone().divideScalar(len);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);

    const group = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: secondary, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const outerGeo = new THREE.CylinderGeometry(radius * 0.85, radius * 1.45, 1, 10);
    outerGeo.translate(0, 0.5, 0);
    const coreGeo = new THREE.CylinderGeometry(radius * 0.32, radius * 0.45, 1, 8);
    coreGeo.translate(0, 0.5, 0);

    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    outerMesh.position.copy(start); outerMesh.quaternion.copy(quat);
    coreMesh.position.copy(start); coreMesh.quaternion.copy(quat);
    group.add(outerMesh, coreMesh);

    const ringGeo = new THREE.TorusGeometry(radius * 2.4, radius * 0.3, 6, 18);
    ringGeo.rotateX(Math.PI / 2);
    const rings = [0, 0.25, 0.5].map((off) => {
      const r = new THREE.Mesh(ringGeo, coreMat);
      r.quaternion.copy(quat);
      group.add(r);
      return { r, off };
    });

    let flash = null;
    if (!this.lowQuality) {
      flash = new THREE.PointLight(color, 18, 6);
      flash.position.copy(end);
      group.add(flash);
    }
    this.scene.add(group);

    const entry = {
      group,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        const reach = p < 0.26 ? easeOutCubic(p / 0.26) : 1.0;
        const fade = p < 0.68 ? 1.0 : 1 - (p - 0.68) / 0.32;
        const pulse = 1 + Math.sin(p * 36) * 0.16;
        outerMesh.scale.set(fade * pulse, len * reach, fade * pulse);
        coreMesh.scale.set(fade * (0.9 + pulse * 0.15), len * reach, fade * (0.9 + pulse * 0.15));
        outerMat.opacity = fade * 0.82;
        coreMat.opacity = fade * 0.98;
        if (flash) flash.intensity = reach * fade * 18;
        for (const item of rings) {
          const rp = (p * 1.45 - item.off);
          if (rp < 0 || rp > 1) { item.r.visible = false; continue; }
          item.r.visible = true;
          item.r.position.copy(start).addScaledVector(dir, len * rp);
          item.r.scale.setScalar(0.6 + rp * 1.15);
        }
      },
      dispose: () => {
        outerGeo.dispose(); coreGeo.dispose(); ringGeo.dispose();
        outerMat.dispose(); coreMat.dispose();
      },
    };
    this.active.push(entry);
  }

  spawnFissure(fromPos, toPos, color, secondary, { duration = 0.72 } = {}) {
    const start = fromPos.clone().setY(0.055);
    const end = toPos.clone().setY(0.055);
    const diff = new THREE.Vector3().subVectors(end, start);
    const len = Math.max(0.2, diff.length());
    const yaw = Math.atan2(diff.x, diff.z);

    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: secondary, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const crackGeo = new THREE.PlaneGeometry(0.28, 1);
    crackGeo.rotateX(-Math.PI / 2);
    crackGeo.translate(0, 0, 0.5);
    const crack = new THREE.Mesh(crackGeo, mat);
    crack.position.copy(start);
    crack.rotation.y = yaw;
    group.add(crack);

    const pillarGeo = new THREE.CylinderGeometry(0.32, 0.52, 2.8, 16, 1, true);
    pillarGeo.translate(0, 1.4, 0);
    const pillar = new THREE.Mesh(pillarGeo, coreMat);
    pillar.position.copy(end);
    pillar.visible = false;
    group.add(pillar);

    this.scene.add(group);
    const entry = {
      group,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        const reach = p < 0.35 ? easeOutCubic(p / 0.35) : 1.0;
        const fade = p < 0.65 ? 1.0 : 1 - (p - 0.65) / 0.35;
        crack.scale.set(0.6 + Math.sin(p * 30) * 0.25, 1, len * reach);
        mat.opacity = fade * 0.95;
        if (p >= 0.3) {
          pillar.visible = true;
          const ep = Math.min(1, (p - 0.3) / 0.7);
          const s = Math.sin(ep * Math.PI);
          pillar.scale.set(0.45 + s * 0.95, 0.25 + easeOutCubic(Math.min(1, ep * 2.2)) * 0.95, 0.45 + s * 0.95);
          coreMat.opacity = s * 0.85;
        }
      },
      dispose: () => { crackGeo.dispose(); pillarGeo.dispose(); mat.dispose(); coreMat.dispose(); },
    };
    this.active.push(entry);
  }

  spawnSlashArc(centerPos, yaw, color, { secondary = 0xffffff, radius = 1.05, y = 0.82, tilt = 0.38, reverse = false, duration = 0.42 } = {}) {
    const group = new THREE.Group();
    group.position.set(centerPos.x, y, centerPos.z);
    group.rotation.order = 'YXZ';
    group.rotation.y = yaw;
    group.rotation.x = Math.PI / 2 + tilt;
    if (reverse) group.scale.x = -1;

    const outerMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: secondary, transparent: true, opacity: 0.98, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const outerGeo = new THREE.RingGeometry(radius * 0.56, radius, 26, 1, -Math.PI * 0.45, Math.PI * 0.95);
    const innerGeo = new THREE.RingGeometry(radius * 0.84, radius * 0.98, 26, 1, -Math.PI * 0.4, Math.PI * 0.85);
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    group.add(outerMesh, innerMesh);
    this.scene.add(group);

    const entry = {
      group,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        const e = easeOutCubic(p);
        const sc = 0.65 + e * 0.85;
        outerMesh.scale.setScalar(sc);
        innerMesh.scale.setScalar(sc);
        outerMesh.rotation.z = -1.05 + e * 2.55;
        innerMesh.rotation.z = -0.95 + e * 2.6;
        const fade = p < 0.25 ? p / 0.25 : 1 - (p - 0.25) / 0.75;
        outerMat.opacity = fade * 0.92;
        innerMat.opacity = fade * 0.98;
      },
      dispose: () => { outerGeo.dispose(); innerGeo.dispose(); outerMat.dispose(); innerMat.dispose(); },
    };
    this.active.push(entry);
  }

  spawnCutLine(pos, yaw, color, { y = 0.72, tilt = 0.42, duration = 0.48 } = {}) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 1.0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(1.45, 0.055);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, y, pos.z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.z = tilt;
    this.scene.add(mesh);
    const entry = {
      group: mesh,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        const s = p < 0.18 ? easeOutCubic(p / 0.18) : 1.0;
        const fade = p < 0.55 ? 1.0 : 1 - (p - 0.55) / 0.45;
        mesh.scale.set(s * (1 + p * 0.25), fade * 1.4, 1);
        mat.opacity = fade;
      },
      dispose: () => { geo.dispose(); mat.dispose(); },
    };
    this.active.push(entry);
  }

  spawnImpactFlash(pos, color, secondary = 0xffffff, { y = 0.78, radius = 0.55, duration = 0.34 } = {}) {
    const group = new THREE.Group();
    group.position.set(pos.x, y, pos.z);
    const mat = new THREE.MeshBasicMaterial({
      color: secondary, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sphereGeo = new THREE.SphereGeometry(radius * 0.55, 10, 8);
    const sphere = new THREE.Mesh(sphereGeo, mat);
    group.add(sphere);
    this.scene.add(group);
    this.spawnShockwave(pos, color, { maxRadius: radius * 1.8, duration: duration * 1.35, y: 0.08, opacity: 0.8 });
    const entry = {
      group,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        sphere.scale.setScalar(0.35 + easeOutCubic(p) * 1.85);
        mat.opacity = (1 - p) * 0.92;
      },
      dispose: () => { sphereGeo.dispose(); mat.dispose(); },
    };
    this.active.push(entry);
  }

  spawnPromotionPillar(pos, color, duration = 0.85) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 5.2, 20, 1, true), mat);
    mesh.position.set(pos.x, 2.6, pos.z);
    this.scene.add(mesh);
    this.spawnShockwave(pos, color, { maxRadius: 1.5, duration: 0.7 });

    this.active.push({
      group: mesh,
      t: 0,
      dur: duration,
      update: () => {
        const item = this.active.find((a) => a.group === mesh);
        const p = Math.min(1, item.t / item.dur);
        const s = Math.sin(p * Math.PI);
        mesh.scale.set(0.4 + s * 0.9, 1, 0.4 + s * 0.9);
        mat.opacity = s * 0.65;
      },
      dispose: () => { mesh.geometry.dispose(); mat.dispose(); },
    });
  }

  /**
   * Live 3D additive ribbon trail tethered to weaponTip & weaponBase Object3Ds.
   * Call handle.sample() each frame during a swing, then handle.stop(fadeDur).
   */
  startWeaponTrail(tipObj, baseObj, color, { secondary = 0xffffff, maxPoints = 18 } = {}) {
    const positions = new Float32Array(maxPoints * 2 * 3);
    const colors = new Float32Array(maxPoints * 2 * 3);
    const indices = [];
    for (let i = 0; i < maxPoints - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.setDrawRange(0, 0);

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    const colTip = new THREE.Color(secondary);
    const colBase = new THREE.Color(color);
    const ring = [];
    const tmpT = new THREE.Vector3();
    const tmpB = new THREE.Vector3();

    const rebuild = (alphaScale = 1.0) => {
      const n = ring.length;
      if (n < 2) { geo.setDrawRange(0, 0); return; }
      for (let i = 0; i < n; i++) {
        const frac = i / (n - 1);
        const fade = frac * frac * alphaScale;
        const { tip, base } = ring[i];
        const o = i * 6;
        positions[o] = tip.x; positions[o + 1] = tip.y; positions[o + 2] = tip.z;
        positions[o + 3] = base.x; positions[o + 4] = base.y; positions[o + 5] = base.z;
        colors[o] = colTip.r * fade; colors[o + 1] = colTip.g * fade; colors[o + 2] = colTip.b * fade;
        colors[o + 3] = colBase.r * fade * 0.65; colors[o + 4] = colBase.g * fade * 0.65; colors[o + 5] = colBase.b * fade * 0.65;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      geo.setDrawRange(0, (n - 1) * 6);
    };

    let stopped = false;
    return {
      sample: () => {
        if (stopped || !tipObj || !baseObj) return;
        tipObj.updateWorldMatrix(true, false);
        baseObj.updateWorldMatrix(true, false);
        tipObj.getWorldPosition(tmpT);
        baseObj.getWorldPosition(tmpB);
        ring.push({ tip: tmpT.clone(), base: tmpB.clone() });
        if (ring.length > maxPoints) ring.shift();
        rebuild(1.0);
      },
      stop: (fadeDur = 0.28) => {
        if (stopped) return;
        stopped = true;
        const entry = {
          group: mesh,
          t: 0,
          dur: Math.max(0.05, fadeDur),
          update: () => {
            const p = Math.min(1, entry.t / entry.dur);
            rebuild(1 - p);
            mat.opacity = (1 - p) * 0.92;
          },
          dispose: () => { geo.dispose(); mat.dispose(); },
        };
        this.active.push(entry);
      },
    };
  }

  /** Pulsing glowing spell core tethered directly to a wand/staff/lantern anchor Object3D. */
  spawnWandTipGlow(tipObj, color, secondary = 0xffffff, { duration = 0.9, radius = 0.13 } = {}) {
    if (!tipObj) return;
    const group = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({ color: secondary, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false });
    const haloMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false });
    const coreGeo = new THREE.SphereGeometry(radius * 0.55, 10, 8);
    const haloGeo = new THREE.SphereGeometry(radius, 10, 8);
    const core = new THREE.Mesh(coreGeo, coreMat);
    const halo = new THREE.Mesh(haloGeo, haloMat);
    group.add(halo, core);
    this.scene.add(group);
    const wp = new THREE.Vector3();
    const entry = {
      group,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        tipObj.updateWorldMatrix(true, false);
        tipObj.getWorldPosition(wp);
        group.position.copy(wp);
        const env = p < 0.2 ? easeOutCubic(p / 0.2) : (p > 0.78 ? 1 - (p - 0.78) / 0.22 : 1.0);
        const pulse = 1 + Math.sin(p * 42) * 0.18;
        core.scale.setScalar(Math.max(0.05, env * pulse));
        halo.scale.setScalar(Math.max(0.05, env * (1.15 + Math.sin(p * 30) * 0.25)));
        coreMat.opacity = env * 0.98;
        haloMat.opacity = env * 0.62;
      },
      dispose: () => { coreGeo.dispose(); haloGeo.dispose(); coreMat.dispose(); haloMat.dispose(); },
    };
    this.active.push(entry);
  }

  /** Crackling jagged 3D spell lightning bolt shooting from exact startPos (wand tip) to endPos. */
  spawnLightningBolt(startPos, endPos, color, secondary = 0xffffff, { duration = 0.56, segments = 10, jitter = 0.16, radius = 0.045 } = {}) {
    const start = startPos.clone();
    const end = endPos.clone();
    const diff = new THREE.Vector3().subVectors(end, start);
    const len = Math.max(0.2, diff.length());
    const dir = diff.clone().divideScalar(len);
    const up = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(dir, up).normalize();
    const ortho = new THREE.Vector3().crossVectors(right, dir).normalize();

    const group = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false });
    const coreMat = new THREE.MeshBasicMaterial({ color: secondary, transparent: true, opacity: 1.0, blending: THREE.AdditiveBlending, depthWrite: false });
    const segGeo = new THREE.CylinderGeometry(1, 1, 1, 5);
    segGeo.translate(0, 0.5, 0);

    const makeSegs = (n, mat, r) => Array.from({ length: n }, () => {
      const m = new THREE.Mesh(segGeo, mat);
      m.userData.r = r;
      group.add(m);
      return m;
    });
    const outerSegs = makeSegs(segments, outerMat, radius * 1.9);
    const coreSegs = makeSegs(segments, coreMat, radius * 0.75);
    const forkSegs = makeSegs(4, coreMat, radius * 0.48);

    this.scene.add(group);
    const yAxis = new THREE.Vector3(0, 1, 0);
    const placeSeg = (m, a, b, scaleR) => {
      const d = new THREE.Vector3().subVectors(b, a);
      const l = Math.max(0.01, d.length());
      m.position.copy(a);
      m.quaternion.setFromUnitVectors(yAxis, d.divideScalar(l));
      m.scale.set(m.userData.r * scaleR, l, m.userData.r * scaleR);
    };

    let lastJit = -1;
    let pts = [];
    let forkPts = [];
    const regen = () => {
      pts = [start.clone()];
      for (let i = 1; i < segments; i++) {
        const f = i / segments;
        const amp = Math.sin(f * Math.PI) * jitter;
        const p = start.clone().addScaledVector(dir, len * f)
          .addScaledVector(right, (Math.random() - 0.5) * 2 * amp)
          .addScaledVector(ortho, (Math.random() - 0.5) * 2 * amp);
        pts.push(p);
      }
      pts.push(end.clone());
      const anchor = pts[Math.floor(segments * 0.45)].clone();
      const fDir = dir.clone().addScaledVector(right, (Math.random() > 0.5 ? 1 : -1) * 0.55).addScaledVector(ortho, (Math.random() - 0.5) * 0.5).normalize();
      forkPts = [anchor];
      for (let i = 1; i <= 4; i++) {
        forkPts.push(forkPts[i - 1].clone().addScaledVector(fDir, len * 0.08).addScaledVector(right, (Math.random() - 0.5) * 0.14));
      }
    };
    regen();

    const entry = {
      group,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        const reach = p < 0.22 ? easeOutCubic(p / 0.22) : 1.0;
        const fade = p < 0.65 ? 1.0 : 1 - (p - 0.65) / 0.35;
        if (entry.t - lastJit > 0.055) { lastJit = entry.t; regen(); }
        const maxSeg = Math.max(1, Math.ceil(segments * reach));
        for (let i = 0; i < segments; i++) {
          const vis = i < maxSeg;
          outerSegs[i].visible = vis; coreSegs[i].visible = vis;
          if (vis) {
            placeSeg(outerSegs[i], pts[i], pts[i + 1], fade * (0.9 + Math.sin(p * 40) * 0.15));
            placeSeg(coreSegs[i], pts[i], pts[i + 1], fade);
          }
        }
        const showFork = reach > 0.55;
        for (let i = 0; i < 4; i++) {
          forkSegs[i].visible = showFork;
          if (showFork) placeSeg(forkSegs[i], forkPts[i], forkPts[i + 1], fade * 0.85);
        }
        outerMat.opacity = fade * 0.85;
        coreMat.opacity = fade;
      },
      dispose: () => { segGeo.dispose(); outerMat.dispose(); coreMat.dispose(); },
    };
    this.active.push(entry);
  }

  /** Luminous golden forged ring materializing in mid-air (for Celebrimbor's hammer strike). */
  spawnFloatingRing(pos, yaw, color, secondary = 0xffffff, { y = 0.82, duration = 0.85 } = {}) {
    const group = new THREE.Group();
    group.position.set(pos.x, y, pos.z);
    group.rotation.y = yaw;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const innerMat = new THREE.MeshBasicMaterial({ color: secondary, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const g1 = new THREE.TorusGeometry(0.32, 0.032, 8, 28);
    const g2 = new THREE.TorusGeometry(0.22, 0.015, 6, 20);
    const r1 = new THREE.Mesh(g1, mat);
    const r2 = new THREE.Mesh(g2, innerMat);
    group.add(r1, r2);
    this.scene.add(group);
    const entry = {
      group,
      t: 0,
      dur: duration,
      update: () => {
        const p = Math.min(1, entry.t / entry.dur);
        const env = p < 0.2 ? easeOutCubic(p / 0.2) : (p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1.0);
        const sc = 0.5 + easeOutCubic(Math.min(1, p * 1.4)) * (0.9 + (p > 0.55 ? (p - 0.55) * 2.8 : 0));
        r1.scale.setScalar(sc); r1.rotation.z = p * 3.2;
        r2.scale.setScalar(sc * 0.95); r2.rotation.z = -p * 4.5;
        mat.opacity = env * 0.95; innerMat.opacity = env * 0.9;
      },
      dispose: () => { g1.dispose(); g2.dispose(); mat.dispose(); innerMat.dispose(); },
    };
    this.active.push(entry);
  }

  /** Soft expanding dust puffs for footsteps, knight hoof landings, and rook stomps. */
  spawnDustPuff(pos, color = 0xd4cbb8, { count = 5, scale = 0.12, duration = 0.48 } = {}) {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false });
    const puffs = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.chunkGeo, mat);
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      m.position.set(pos.x + Math.cos(a) * 0.12, 0.06, pos.z + Math.sin(a) * 0.12);
      group.add(m);
      puffs.push({ m, vx: Math.cos(a) * (0.45 + Math.random() * 0.35), vz: Math.sin(a) * (0.45 + Math.random() * 0.35), vy: 0.25 + Math.random() * 0.2 });
    }
    this.scene.add(group);
    const entry = {
      group,
      t: 0,
      dur: duration,
      update: (dt) => {
        const p = Math.min(1, entry.t / entry.dur);
        for (const pf of puffs) {
          pf.m.position.x += pf.vx * dt;
          pf.m.position.z += pf.vz * dt;
          pf.m.position.y += pf.vy * dt * (1 - p);
          pf.m.scale.setScalar((scale / 0.085) * (0.55 + easeOutCubic(p) * 1.15));
        }
        mat.opacity = (1 - p) * 0.42;
      },
      dispose: () => { mat.dispose(); },
    };
    this.active.push(entry);
  }

  /** Drifting glowing wisp left behind floating wizards, elves, and Dementors. */
  spawnMagicWisp(pos, color, { y = 0.35, size = 0.075, duration = 0.55 } = {}) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(this.sparkGeo, mat);
    m.position.set(pos.x + (Math.random() - 0.5) * 0.28, y + Math.random() * 0.25, pos.z + (Math.random() - 0.5) * 0.28);
    this.scene.add(m);
    const vy = 0.25 + Math.random() * 0.35;
    const entry = {
      group: m,
      t: 0,
      dur: duration,
      update: (dt) => {
        const p = Math.min(1, entry.t / entry.dur);
        m.position.y += vy * dt;
        m.rotation.y += dt * 4;
        m.scale.setScalar(Math.max(0.05, (size / 0.048) * (1 - p)));
        mat.opacity = (1 - p) * 0.72;
      },
      dispose: () => { mat.dispose(); },
    };
    this.active.push(entry);
  }

  /**
   * Spawns modular debris & sparks tailored to the attacker-vs-victim destruction recipe!
   */
  spawnDestruction(victimPos, attackDir, { recipe, victimType, debrisColor, metalColor, vfxColor, vfxSecondary, speedScale = 1.0 }) {
    const group = new THREE.Group();
    const count = victimType === 'p' ? 16 : victimType === 'r' ? 28 : victimType === 'q' ? 26 : 22;
    const height = victimType === 'p' ? 0.85 : victimType === 'r' ? 1.2 : 1.55;
    const dir = attackDir.clone().setY(0);
    if (dir.lengthSq() < 0.001) dir.set(0, 0, -1);
    dir.normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);

    const debrisMat = new THREE.MeshStandardMaterial({ color: debrisColor, roughness: 0.58, metalness: 0.15 });
    const metalMat = new THREE.MeshStandardMaterial({ color: metalColor, roughness: 0.3, metalness: 0.8 });
    const sparkMat = new THREE.MeshBasicMaterial({ color: vfxColor, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const sparkMat2 = new THREE.MeshBasicMaterial({ color: vfxSecondary, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });

    const pieces = [];
    for (let i = 0; i < count; i++) {
      const isMetal = i % 5 === 0;
      const geo = i % 3 === 0 ? this.slabGeo : this.chunkGeo;
      const m = new THREE.Mesh(geo, isMetal ? metalMat : debrisMat);
      const frac = i / count;
      const sc = (0.55 + Math.random() * 1.15) * (victimType === 'r' ? 1.18 : 1.0);
      m.scale.set(sc * (0.7 + Math.random() * 0.6), sc * (0.7 + Math.random() * 0.6), sc * (0.7 + Math.random() * 0.6));
      m.position.set(
        victimPos.x + (Math.random() - 0.5) * 0.42,
        0.15 + frac * height,
        victimPos.z + (Math.random() - 0.5) * 0.42
      );
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      m.castShadow = true;

      const vel = new THREE.Vector3();
      const ang = (Math.random() * Math.PI * 2);
      const spd = 1.2 + Math.random() * 2.6;

      if (recipe === 'clean_slide') {
        // Upper half slides dramatically off to one side before falling!
        const upper = frac > 0.45;
        vel.copy(side).multiplyScalar(upper ? 2.4 + Math.random() : -0.6);
        vel.y = upper ? 0.9 + Math.random() * 0.8 : 0.4;
      } else if (recipe === 'knockback' || recipe === 'fan_burst') {
        vel.copy(dir).multiplyScalar(2.6 + Math.random() * 2.6);
        vel.addScaledVector(side, (Math.random() - 0.5) * 2.8);
        vel.y = 1.8 + Math.random() * 2.4;
      } else if (recipe === 'cleave_open') {
        const sgn = i % 2 === 0 ? 1 : -1;
        vel.copy(side).multiplyScalar(sgn * (1.8 + Math.random() * 1.6));
        vel.y = 1.6 + Math.random() * 1.6;
      } else if (recipe === 'levitate_pop' || recipe === 'spiral_dust') {
        vel.set(Math.cos(ang) * spd * 0.9, 1.4 + Math.random() * 2.0, Math.sin(ang) * spd * 0.9);
      } else if (recipe === 'flatten_pop') {
        vel.set(Math.cos(ang) * spd * 1.4, 0.7 + Math.random() * 1.1, Math.sin(ang) * spd * 1.4);
      } else if (recipe === 'four_pillars') {
        const quad = (i % 4) * (Math.PI / 2) + Math.PI / 4;
        vel.set(Math.cos(quad) * (2.0 + Math.random() * 1.4), 1.5 + frac * 1.8, Math.sin(quad) * (2.0 + Math.random() * 1.4));
      } else if (recipe === 'radial_blast' || recipe === 'heavy_shatter') {
        vel.set(Math.cos(ang) * (2.4 + Math.random() * 2.6), 2.2 + Math.random() * 2.8, Math.sin(ang) * (2.4 + Math.random() * 2.6));
      } else {
        // cascade_tower, topple_blocks, split_three, dismount, collapse_in
        vel.set(Math.cos(ang) * spd, 1.2 + frac * 2.2, Math.sin(ang) * spd);
        if (recipe === 'dismount' && frac > 0.5) vel.addScaledVector(dir, 2.2);
      }

      group.add(m);
      pieces.push({
        mesh: m,
        vel,
        rot: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
        baseScale: m.scale.clone(),
        delay: recipe === 'cascade_tower' ? (1 - frac) * 0.22 : (recipe === 'dismount' && frac <= 0.5 ? 0.18 : 0),
        floatTime: recipe === 'levitate_pop' || recipe === 'spiral_dust' ? 0.38 : (recipe === 'implode' ? 0.24 : 0),
        orbitAng: ang,
        orbitRad: 0.22 + Math.random() * 0.26,
      });
    }

    // Sparks / stardust / embers
    const sparkCount = 24;
    const sparks = [];
    for (let i = 0; i < sparkCount; i++) {
      const sp = new THREE.Mesh(this.sparkGeo, i % 3 === 0 ? sparkMat2 : sparkMat);
      sp.position.set(victimPos.x + (Math.random() - 0.5) * 0.3, 0.2 + Math.random() * height, victimPos.z + (Math.random() - 0.5) * 0.3);
      const a = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.2;
      group.add(sp);
      sparks.push({
        mesh: sp,
        vel: new THREE.Vector3(Math.cos(a) * spd, 1.2 + Math.random() * 3.2, Math.sin(a) * spd),
      });
    }

    let flash = null;
    if (!this.lowQuality) {
      flash = new THREE.PointLight(vfxColor, 20, 6);
      flash.position.set(victimPos.x, 0.75, victimPos.z);
      group.add(flash);
    }
    this.scene.add(group);

    this.spawnShockwave(victimPos, vfxColor, {
      maxRadius: recipe === 'radial_blast' ? 2.6 : recipe === 'heavy_shatter' ? 1.95 : 1.35,
      duration: 0.72 * speedScale,
    });
    this.spawnShockwave(victimPos, vfxSecondary, {
      maxRadius: recipe === 'radial_blast' ? 1.7 : 1.0,
      duration: 0.52 * speedScale,
      y: 0.12,
      opacity: 0.65,
    });
    if (recipe === 'rune_collapse' || recipe === 'levitate_pop' || recipe === 'spiral_dust') {
      this.spawnChargeAura(victimPos, vfxColor, vfxSecondary, { duration: 0.9 * speedScale, height: 0.15, arcane: true });
    }

    const dur = 2.05 * speedScale;
    const entry = {
      group,
      t: 0,
      dur,
      update: (dt) => {
        const p = Math.min(1, entry.t / entry.dur);
        if (flash) flash.intensity = Math.max(0, (1 - p * 4) * 20);
        const fade = p > 0.68 ? 1 - (p - 0.68) / 0.32 : 1;

        for (const pc of pieces) {
          if (entry.t < pc.delay) continue;
          const localT = entry.t - pc.delay;
          if (localT < pc.floatTime) {
            if (recipe === 'spiral_dust') {
              pc.orbitAng += dt * 7.5;
              pc.mesh.position.x = victimPos.x + Math.cos(pc.orbitAng) * (pc.orbitRad + localT * 0.45);
              pc.mesh.position.z = victimPos.z + Math.sin(pc.orbitAng) * (pc.orbitRad + localT * 0.45);
              pc.mesh.position.y += dt * 0.9;
            } else if (recipe === 'implode') {
              pc.mesh.position.x += (victimPos.x - pc.mesh.position.x) * Math.min(1, dt * 8);
              pc.mesh.position.z += (victimPos.z - pc.mesh.position.z) * Math.min(1, dt * 8);
            } else {
              pc.mesh.position.y += dt * 0.65;
            }
            pc.mesh.rotation.x += pc.rot.x * dt * 0.55;
            pc.mesh.rotation.y += pc.rot.y * dt * 0.55;
          } else {
            pc.vel.y -= 9.2 * dt;
            pc.mesh.position.addScaledVector(pc.vel, dt);
            if (pc.mesh.position.y < 0.06) {
              pc.mesh.position.y = 0.06;
              pc.vel.y *= -0.36;
              pc.vel.x *= 0.72;
              pc.vel.z *= 0.72;
              pc.rot.multiplyScalar(0.65);
            }
            pc.mesh.rotation.x += pc.rot.x * dt;
            pc.mesh.rotation.y += pc.rot.y * dt;
            pc.mesh.rotation.z += pc.rot.z * dt;
          }
          if (fade < 1) {
            pc.mesh.scale.copy(pc.baseScale).multiplyScalar(Math.max(0.01, fade));
          }
        }

        for (const sp of sparks) {
          sp.vel.y -= 2.4 * dt;
          sp.mesh.position.addScaledVector(sp.vel, dt);
          sp.mesh.scale.setScalar(Math.max(0.01, 1 - p));
        }
        sparkMat.opacity = Math.max(0, 1 - p * 1.15);
        sparkMat2.opacity = Math.max(0, 1 - p * 1.15);
      },
      dispose: () => {
        debrisMat.dispose();
        metalMat.dispose();
        sparkMat.dispose();
        sparkMat2.dispose();
      },
    };
    this.active.push(entry);
  }

  update(time, dt) {
    if (this.hintGroup.visible) {
      this.hintGroup.position.y = Math.sin(time * 4.2) * 0.045;
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const item = this.active[i];
      item.t += dt;
      item.update(dt);
      if (item.t >= item.dur) {
        if (item.group) this.scene.remove(item.group);
        if (item.dispose) item.dispose();
        this.active.splice(i, 1);
      }
    }
  }
}

export function runTween(duration, onUpdate) {
  const safeUpdate = (t) => {
    try {
      onUpdate(t);
      return true;
    } catch (err) {
      console.error('Tween update error:', err);
      return false;
    }
  };
  if (!Number.isFinite(duration) || duration <= 0.005) {
    safeUpdate(1);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const start = performance.now();
    const durMs = duration * 1000;
    let finished = false;
    let rafId = 0;
    let guardId = 0;
    const finish = (emitEnd) => {
      if (finished) return;
      finished = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (guardId) clearTimeout(guardId);
      if (emitEnd) safeUpdate(1);
      resolve();
    };
    // Wall-clock guard so a paused/throttled rAF (e.g. background tab or driver hiccup) can never hang the game
    guardId = setTimeout(() => finish(true), durMs + 2500);
    const step = (now) => {
      if (finished) return;
      const t = Math.min(1, Math.max(0, (now - start) / durMs));
      if (!safeUpdate(t)) {
        finish(false);
        return;
      }
      if (t < 1) rafId = requestAnimationFrame(step);
      else finish(false);
    };
    rafId = requestAnimationFrame(step);
  });
}

export { easeOutCubic, easeInOutCubic, easeInQuad };
