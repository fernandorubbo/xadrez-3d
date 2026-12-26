import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createEnvironment, squareToWorld, worldToSquare } from './environments.js';
import {
  createPieceMesh,
  disposePieceInstance,
  disposeStyleAssets,
  disposeThemeAssets,
  preloadThemeCutouts,
  preloadThemeModels,
  setActivePieceTheme,
} from './pieceFactory.js';
import { disposeTextureCache } from './textures.js';
import { EffectsManager, easeInOutCubic, easeOutCubic, resetPiecePose, runTween, shortestAngleDelta } from './animations.js';
import {
  createNanoBananaSpirit,
  preloadWesternSpirits,
  spawnCannonballArc,
  spawnColtBullet,
  spawnDynamiteArc,
  spawnFanFireShot,
  spawnGoldenLasso,
  spawnWesternExplosion,
  spawnWinchesterShot,
} from './westernEffects.js';
import { PIECE_GLYPHS, PIECE_HEIGHTS } from '../themes/index.js';

const SPEED_CONFIG = {
  cinematic: { moveMult: 1.15, attackMult: 1.55, dynamicCamera: true },
  agile:     { moveMult: 0.62, attackMult: 0.72, dynamicCamera: false },
  fast:      { moveMult: 0.25, attackMult: 0.24, dynamicCamera: false },
};

const DEG = Math.PI / 180;
const FRONT_WEAPON_ARCHETYPES = new Set(['rop_b_king']);
const WAND_CASTERS = new Set([
  'hp_w_king', 'hp_w_queen', 'hp_w_bishop',
  'hp_b_king', 'hp_b_queen', 'hp_b_bishop',
  'lotr_w_king',
]);
const WESTERN_ATTACK_STYLES = new Set([
  'western_colt',
  'western_lasso',
  'western_mustang',
  'western_cannon',
  'western_winchester',
  'western_dynamite',
  'western_duel',
]);

function applyBonePose(piece, fromPose, toPose, t) {
  const { rig, baseBoneRot } = piece.userData || {};
  if (!rig?.bones || !baseBoneRot) return;
  for (const [k, bone] of Object.entries(rig.bones)) {
    const base = baseBoneRot[k];
    if (!base) continue;
    const fx = fromPose?.[k] ? fromPose[k][0] * DEG : base.x;
    const fy = fromPose?.[k] ? fromPose[k][1] * DEG : base.y;
    const fz = fromPose?.[k] ? fromPose[k][2] * DEG : base.z;
    const tx = toPose?.[k] ? toPose[k][0] * DEG : base.x;
    const ty = toPose?.[k] ? toPose[k][1] * DEG : base.y;
    const tz = toPose?.[k] ? toPose[k][2] * DEG : base.z;
    bone.rotation.set(
      fx + (tx - fx) * t,
      fy + (ty - fy) * t,
      fz + (tz - fz) * t
    );
  }
}

function getAnchorWorld(obj, fallbackVec, out = new THREE.Vector3()) {
  if (obj) {
    obj.updateWorldMatrix(true, false);
    return obj.getWorldPosition(out);
  }
  return out.copy(fallbackVec);
}

export class ChessScene {
  constructor(container, glyphLayer, { onSquareClick, onHoverPiece, onQualityChange, onCameraChange, sound, initialQuality = 'auto' }) {
    this.container = container;
    this.glyphLayer = glyphLayer;
    this.onSquareClick = onSquareClick;
    this.onHoverPiece = onHoverPiece;
    this.onQualityChange = onQualityChange;
    this.onCameraChange = onCameraChange;
    this.sound = sound;

    this.theme = null;
    this.env = null;
    this.pieces = new Map(); // square -> THREE.Group
    this.nextPieceId = 1;

    this.selectedSquare = null;
    this.hoveredSquare = null;
    this.legalTargets = new Map(); // square -> { isCapture }
    this.lastMove = null;
    this.checkSquare = null;
    this.playerColor = 'w';
    this.speedMode = 'cinematic';
    this.visualAid = 'subtle'; // 'immersive' | 'subtle' | 'high'
    this.pieceStyle = '3d'; // '3d' (full-3D textured GLB statues) | 'standee' (2.5D ultra-light cutouts)
    this.qualityMode = ['auto', 'low', 'high'].includes(initialQuality) ? initialQuality : 'auto';
    this.resolvedQuality = 'high';
    this.showEnvironment = true;
    this.resolutionScale = 'auto'; // 'auto' | '1' | '0.75' | '0.55'
    this.resolvedPixelRatio = 1;
    this.gpuRendererName = '';
    this._isSoftwareGPU = false;
    this._isWeakGPU = false;
    this._autoDemotedLow = false;
    this._slowFrameStreak = 0;
    this._lastFrameMs = 0;
    this._lastRenderMs = 0;
    this._aiThinking = false;
    this._pickBox = new THREE.Box3();
    this._pickHit = new THREE.Vector3();
    this.advantage = 0;

    this._cameraAnimCancel = null;
    this._savedCamera = null;
    this.savedCameras = { landscape: null, portrait: null };
    this._userMovedCamera = false;
    this._cameraSaveTimer = null;
    this._shake = 0;
    this._pointerDownPos = null;
    this._disposed = false;

    this._initRenderer();
    this._initScene();
    this._initHighlights();
    this.effects = new EffectsManager(this.scene);
    this._bindEvents();

    this.clock = new THREE.Clock();
    this._animate();
  }

  _probeMajorPerformanceCaveat() {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: true })
        || c.getContext('webgl', { failIfMajorPerformanceCaveat: true });
      if (!gl) return true;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return false;
    } catch {
      return false;
    }
  }

  _initRenderer() {
    this._hasMajorCaveat = this._probeMajorPerformanceCaveat();
    const useAA = this.qualityMode === 'high' || (this.qualityMode === 'auto' && !this._hasMajorCaveat);
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: useAA, powerPreference: 'default' });
    } catch (err) {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;padding:24px;text-align:center;background:#0e1017;color:#f4efe4;font-family:sans-serif;z-index:50;';
      box.innerHTML = '<div style="max-width:440px"><h2 style="margin-bottom:10px;color:#d8a956">WebGL indisponível</h2><p style="color:#b9b09f;line-height:1.5">Este navegador está com a aceleração 3D (WebGL) desativada. Abra o jogo em uma janela normal do Chrome/Edge/Firefox com aceleração de hardware ativada para ver o tabuleiro 3D.</p></div>';
      this.container.appendChild(box);
      throw err;
    }
    this._detectGPU();
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.container.appendChild(this.renderer.domElement);
  }

  _detectGPU() {
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      this.gpuRendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    } catch {
      this.gpuRendererName = '';
    }
    const name = this.gpuRendererName;
    this._isSoftwareGPU = Boolean(this._hasMajorCaveat)
      || /swiftshader|llvmpipe|software|microsoft basic|lavapipe|subzero|virtualbox|vmware/i.test(name);
    this._isWeakGPU = /intel\(r\)\s*(hd|uhd|gma|graphics)|radeon\s*(hd|r[2-5]\b)|geforce\s*(gt\s*[1-6]\d\d|[89]\d\d\d)/i.test(name);
    this.setQuality(this.qualityMode);
  }

  _computePixelRatio(low) {
    if (this.resolutionScale === '1') return 1;
    if (this.resolutionScale === '0.75') return 0.75;
    if (this.resolutionScale === '0.55') return 0.55;
    // 'auto': full sharpness in High (up to 2x HiDPI), reduced automatically in Low / software GPU
    if (!low) return Math.min(window.devicePixelRatio || 1, 2);
    return this._isSoftwareGPU ? 0.6 : 0.75;
  }

  _applyRenderScale() {
    if (!this.renderer) return;
    const pr = this._computePixelRatio(this.resolvedQuality === 'low');
    this.resolvedPixelRatio = pr;
    this.renderer.setPixelRatio(pr);
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
  }

  setAIThinking(thinking) {
    this._aiThinking = Boolean(thinking);
  }

  setResolutionScale(scale) {
    this.resolutionScale = ['auto', '1', '0.75', '0.55'].includes(String(scale)) ? String(scale) : 'auto';
    this._applyRenderScale();
  }

  _isBoardOnlyView() {
    return Boolean(this.theme?.isClassic || !this.showEnvironment);
  }

  setEnvironmentVisible(visible) {
    const prevBoardOnly = this._isBoardOnlyView();
    this.showEnvironment = Boolean(visible);
    this.env?.setEnvironmentVisible(this.showEnvironment);
    if (this.env?.root && this.resolvedQuality === 'low') {
      this.env.root.traverse((obj) => {
        if (obj.isPointLight) obj.visible = false;
      });
    }
    if (this.scene && this.theme) {
      const envCfg = this.theme.environment;
      this.scene.fog = (!this.theme.isClassic && this.showEnvironment && envCfg.fogDensity > 0)
        ? new THREE.FogExp2(envCfg.fogColor, envCfg.fogDensity)
        : null;
      this.scene.background = new THREE.Color(envCfg.background);
      if (prevBoardOnly !== this._isBoardOnlyView() && !this._isBusy) {
        this.setOrientation(this.playerColor, this.resolvedQuality !== 'low');
      }
    }
  }

  setQuality(mode) {
    this.qualityMode = ['auto', 'low', 'high'].includes(mode) ? mode : 'auto';
    if (this.qualityMode === 'high') {
      this._autoDemotedLow = false;
      this._slowFrameStreak = 0;
    }
    const low = this.qualityMode === 'low'
      || (this.qualityMode === 'auto' && (this._isSoftwareGPU || this._isWeakGPU || this._autoDemotedLow));
    const prev = this.resolvedQuality;
    this.resolvedQuality = low ? 'low' : 'high';
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('perf-low', low);
    }
    if (this.controls) {
      // Disable damping in Low mode so the camera stops immediately instead of drifting on slow PCs
      this.controls.enableDamping = !low;
    }
    this.effects?.setLowQuality(low);
    if (!this.renderer) return;
    this._applyRenderScale();
    this.renderer.shadowMap.enabled = !low;
    this.renderer.shadowMap.needsUpdate = true;
    if (this.keyLight) {
      this.keyLight.castShadow = !low;
    }
    if (this.env?.root) {
      this.env.root.traverse((obj) => {
        if (obj.isPointLight) obj.visible = !low;
      });
    }
    if (this.ambient && this.theme) {
      this.ambient.intensity = this.theme.environment.ambientIntensity * (low ? 1.25 : 1.0);
    }
    if (this.scene && prev !== this.resolvedQuality) {
      this.scene.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          obj.material.needsUpdate = true;
        }
      });
    }
    if (this.scene && prev !== this.resolvedQuality) {
      if (this.pieceStyle === 'standee' && this.theme && !this.theme.isClassic && !this._isBusy) {
        this._rebuildCurrentPieces();
      }
      this.onQualityChange?.(this.resolvedQuality);
    }
  }

  _initScene() {
    this.scene = new THREE.Scene();

    const aspect = Math.max(0.5, this.container.clientWidth / Math.max(1, this.container.clientHeight));
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 120);
    this.camera.position.set(0, 8.8, 9.6);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = this.resolvedQuality !== 'low';
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.465;
    this.controls.minPolarAngle = 0.25;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 19.0;
    this.controls.target.set(0, 0.2, 0);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      if (this._inCinematicSwoop) return;
      this._cameraUserInterrupted = true;
      this._userMovedCamera = true;
      if (this._cameraAnimCancel) {
        this._cameraAnimCancel();
        this._cameraAnimCancel = null;
        this._cameraAnimTarget = null;
      }
    });

    this.controls.addEventListener('end', () => {
      if (!this._userMovedCamera) return;
      this._userMovedCamera = false;
      if (this._isBusy || this._inCinematicSwoop || this._cameraAnimCancel) return;
      this._scheduleCameraSave();
    });

    // Core lights (re-tuned on theme load)
    this.ambient = new THREE.AmbientLight(0xffffff, 0.7);
    this.hemi = new THREE.HemisphereLight(0x88aadd, 0x443322, 0.65);
    this.keyLight = new THREE.DirectionalLight(0xffe8c2, 2.3);
    this.keyLight.position.set(-6.5, 13.5, 7.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 34;
    const d = 6.2;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;

    this.rimLight = new THREE.DirectionalLight(0x6f9be6, 1.35);
    this.rimLight.position.set(7.5, 8.5, -8.5);
    this.fillLight = new THREE.DirectionalLight(0xdbe6ff, 0.72);
    this.fillLight.position.set(2.0, 5.5, 11.0);

    this.scene.add(this.ambient, this.hemi, this.keyLight, this.rimLight, this.fillLight);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  }

  _initHighlights() {
    this.highlightGroup = new THREE.Group();
    this.scene.add(this.highlightGroup);
    this.tileOverlays = new Map();
  }

  _makeOverlay(square, color, { ring = false, opacity = 0.55, inner = 0.34, outer = 0.44 } = {}) {
    const geo = ring
      ? new THREE.RingGeometry(inner, outer, 28)
      : new THREE.PlaneGeometry(0.92, 0.92);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    const p = squareToWorld(square, ring ? 0.025 : 0.015);
    m.position.copy(p);
    return m;
  }

  refreshHighlights() {
    while (this.highlightGroup.children.length > 0) {
      const c = this.highlightGroup.children.pop();
      c.geometry.dispose();
      c.material.dispose();
    }
    if (!this.theme) return;

    const high = this.visualAid === 'high';
    if (this.lastMove) {
      this.highlightGroup.add(this._makeOverlay(this.lastMove.from, 0x56a3ff, { opacity: high ? 0.36 : 0.22 }));
      this.highlightGroup.add(this._makeOverlay(this.lastMove.to, 0x56a3ff, { opacity: high ? 0.44 : 0.28 }));
    }
    if (this.checkSquare) {
      this.highlightGroup.add(this._makeOverlay(this.checkSquare, 0xff3b30, { opacity: 0.55 }));
      this.highlightGroup.add(this._makeOverlay(this.checkSquare, 0xff6961, { ring: true, inner: 0.36, outer: 0.47, opacity: 0.95 }));
    }
    if (this.selectedSquare) {
      const p = this.pieces.get(this.selectedSquare);
      const col = p ? this.theme.factions[p.userData.color].selectColor : 0xffd166;
      this.highlightGroup.add(this._makeOverlay(this.selectedSquare, col, { ring: true, inner: 0.33, outer: 0.46, opacity: 0.95 }));
      this.highlightGroup.add(this._makeOverlay(this.selectedSquare, col, { opacity: 0.22 }));
    }
    for (const [sq, info] of this.legalTargets.entries()) {
      if (info.isCapture) {
        this.highlightGroup.add(this._makeOverlay(sq, 0xff5a52, { ring: true, inner: 0.34, outer: 0.46, opacity: high ? 0.98 : 0.85 }));
        this.highlightGroup.add(this._makeOverlay(sq, 0xff5a52, { opacity: high ? 0.28 : 0.16 }));
      } else {
        this.highlightGroup.add(this._makeOverlay(sq, 0x4ae396, { ring: true, inner: 0.0, outer: high ? 0.22 : 0.16, opacity: high ? 0.85 : 0.68 }));
      }
    }
    if (this.hoveredSquare && this.hoveredSquare !== this.selectedSquare && !this.legalTargets.has(this.hoveredSquare)) {
      this.highlightGroup.add(this._makeOverlay(this.hoveredSquare, 0xffffff, { ring: true, inner: 0.39, outer: 0.44, opacity: 0.28 }));
    }
  }

  _rebuildCurrentPieces() {
    const low = this.resolvedQuality === 'low';
    for (const [sq, oldMesh] of Array.from(this.pieces.entries())) {
      const fresh = createPieceMesh(this.theme, oldMesh.userData.color, oldMesh.userData.type, this.nextPieceId++, this.pieceStyle, low);
      fresh.position.copy(oldMesh.position);
      fresh.rotation.y = oldMesh.rotation.y;
      this.scene.remove(oldMesh);
      disposePieceInstance(oldMesh);
      this.scene.add(fresh);
      this.pieces.set(sq, fresh);
    }
  }

  setTheme(theme, boardArray) {
    const prevThemeId = this.theme?.id;
    const prevBoardOnly = this.theme ? this._isBoardOnlyView() : null;
    const changingTheme = Boolean(prevThemeId && prevThemeId !== theme.id);
    setActivePieceTheme(theme.id);

    // Clear and dispose active piece instances & previous environment first so GPU memory stays bounded
    this.effects.clearAll();
    for (const piece of this.pieces.values()) {
      this.scene.remove(piece);
      disposePieceInstance(piece);
    }
    this.pieces.clear();
    if (this.env) {
      this.scene.remove(this.env.root);
      this.env.dispose?.();
      this.env = null;
    }
    if (changingTheme) {
      disposeThemeAssets(prevThemeId);
      disposeTextureCache();
      this.renderer?.renderLists?.dispose();
    }

    this.theme = theme;
    const envCfg = theme.environment;
    this.scene.background = new THREE.Color(envCfg.background);
    this.scene.fog = (!theme.isClassic && this.showEnvironment && envCfg.fogDensity > 0)
      ? new THREE.FogExp2(envCfg.fogColor, envCfg.fogDensity)
      : null;

    this.ambient.color.setHex(envCfg.ambientColor);
    this.ambient.intensity = envCfg.ambientIntensity;
    this.hemi.color.setHex(envCfg.hemiSky);
    this.hemi.groundColor.setHex(envCfg.hemiGround);
    this.hemi.intensity = envCfg.hemiIntensity;
    this.keyLight.color.setHex(envCfg.keyColor);
    this.keyLight.intensity = envCfg.keyIntensity;
    this.rimLight.color.setHex(envCfg.rimColor);
    this.rimLight.intensity = envCfg.rimIntensity;

    this.env = createEnvironment(theme, { showEnvironment: this.showEnvironment });
    this.scene.add(this.env.root);
    this.setQuality(this.qualityMode);
    if (prevBoardOnly !== null && prevBoardOnly !== this._isBoardOnlyView() && !this._isBusy) {
      this.setOrientation(this.playerColor, false);
    }

    this.syncBoard(boardArray);
    this.refreshHighlights();

    this._swapIfMatching = (themeId, color, type) => {
      if (!this.theme || this.theme.id !== themeId) return;
      if (this._isBusy) {
        setTimeout(() => this._swapIfMatching(themeId, color, type), 350);
        return;
      }
      const low = this.resolvedQuality === 'low';
      for (const [sq, oldMesh] of Array.from(this.pieces.entries())) {
        if (oldMesh.userData.color === color && oldMesh.userData.type === type) {
          const fresh = createPieceMesh(this.theme, color, type, this.nextPieceId++, this.pieceStyle, low);
          fresh.position.copy(oldMesh.position);
          fresh.rotation.y = oldMesh.rotation.y;
          this.scene.remove(oldMesh);
          disposePieceInstance(oldMesh);
          this.scene.add(fresh);
          this.pieces.set(sq, fresh);
        }
      }
    };

    // Only download assets for the active piece style on theme load (skipped for Classic / procedural Luxury Staunton)
    if (theme.id === 'faroeste') {
      preloadWesternSpirits();
    }
    if (!theme.isClassic && theme.pieceModel !== 'luxury-staunton') {
      if (this.pieceStyle === 'standee') {
        preloadThemeCutouts(theme, this._swapIfMatching);
      } else {
        preloadThemeModels(theme, this._swapIfMatching);
      }
    }
  }

  setPieceStyle(style) {
    const next = style === '3d' ? '3d' : 'standee';
    if (this.pieceStyle === next) return;
    this.pieceStyle = next;
    if (!this.theme || this._isBusy || this.theme.isClassic || this.theme.pieceModel === 'luxury-staunton') return;
    this._rebuildCurrentPieces();
    disposeStyleAssets(this.theme.id, next === '3d' ? 'standee' : '3d');
    if (this._swapIfMatching) {
      if (next === 'standee') preloadThemeCutouts(this.theme, this._swapIfMatching);
      else preloadThemeModels(this.theme, this._swapIfMatching);
    }
    this.setQuality(this.qualityMode);
  }

  /**
   * Swaps only the pieces whose variant changed (e.g. Torre do Grifo <-> Hagrid)
   * live on the board without resetting the camera or reloading the environment.
   */
  updateThemeSpecs(theme, changedTargets = []) {
    this.theme = theme;
    if (!this._isBusy) {
      for (const { color, type } of changedTargets) {
        this._swapIfMatching?.(theme.id, color, type);
      }
    } else {
      setTimeout(() => { if (this.theme === theme) this.updateThemeSpecs(theme, changedTargets); }, 350);
    }
    if (this._swapIfMatching) {
      if (this.pieceStyle === 'standee') preloadThemeCutouts(theme, this._swapIfMatching);
      else preloadThemeModels(theme, this._swapIfMatching);
    }
  }

  syncBoard(boardArray) {
    this._boardGen = (this._boardGen || 0) + 1;
    for (const piece of this.pieces.values()) {
      this.scene.remove(piece);
      disposePieceInstance(piece);
    }
    this.pieces.clear();
    if (!this.theme || !boardArray) return;

    const low = this.resolvedQuality === 'low';
    const files = 'abcdefgh';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = boardArray[r][c];
        if (!cell) continue;
        const sq = files[c] + (8 - r);
        const mesh = createPieceMesh(this.theme, cell.color, cell.type, this.nextPieceId++, this.pieceStyle, low);
        mesh.position.copy(squareToWorld(sq, 0));
        this.scene.add(mesh);
        this.pieces.set(sq, mesh);
      }
    }
  }

  _getViewportAspect() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    return w / h;
  }

  _getOrientationBucket() {
    return this._getViewportAspect() < 1 ? 'portrait' : 'landscape';
  }

  setSavedCameras(saved) {
    const next = { landscape: null, portrait: null };
    if (saved && typeof saved === 'object') {
      if (saved.landscape) next.landscape = saved.landscape;
      if (saved.portrait) next.portrait = saved.portrait;
    }
    this.savedCameras = next;
  }

  _scheduleCameraSave() {
    clearTimeout(this._cameraSaveTimer);
    this._cameraSaveTimer = setTimeout(() => {
      this._cameraSaveTimer = null;
      if (this._disposed || this._isBusy || this._cameraAnimCancel || !this.camera || !this.controls) return;
      const sign = this.playerColor === 'w' ? 1 : -1;
      const p = this.camera.position;
      const t = this.controls.target;
      const dist = p.distanceTo(t);
      if (!Number.isFinite(dist) || dist < 3.5 || dist > 30) return;
      const bucket = this._getOrientationBucket();
      const pose = {
        pos: [
          Math.round(p.x * sign * 1000) / 1000,
          Math.round(Math.max(0.8, p.y) * 1000) / 1000,
          Math.round(p.z * sign * 1000) / 1000,
        ],
        target: [
          Math.round(Math.max(-5, Math.min(5, t.x * sign)) * 1000) / 1000,
          Math.round(Math.max(-1, Math.min(4, t.y)) * 1000) / 1000,
          Math.round(Math.max(-5, Math.min(5, t.z * sign)) * 1000) / 1000,
        ],
      };
      this.savedCameras[bucket] = pose;
      this.onCameraChange?.(bucket, pose);
    }, 350);
  }

  _getSavedPoseForBucket(bucket, playerColor = this.playerColor) {
    const pose = this.savedCameras?.[bucket];
    if (!pose || !Array.isArray(pose.pos) || !Array.isArray(pose.target)) return null;
    if (pose.pos.length !== 3 || pose.target.length !== 3) return null;
    if (!pose.pos.every(Number.isFinite) || !pose.target.every(Number.isFinite)) return null;
    const sign = playerColor === 'w' ? 1 : -1;
    const targetPos = new THREE.Vector3(pose.pos[0] * sign, Math.max(0.8, pose.pos[1]), pose.pos[2] * sign);
    const targetLook = new THREE.Vector3(pose.target[0] * sign, pose.target[1], pose.target[2] * sign);
    const dist = targetPos.distanceTo(targetLook);
    if (!Number.isFinite(dist) || dist < 3.5 || dist > 30) return null;
    return { targetPos, targetLook, dist };
  }

  _computeHomeCamera(playerColor = this.playerColor) {
    const sign = playerColor === 'w' ? 1 : -1;
    const boardOnly = this._isBoardOnlyView();
    const aspect = this._getViewportAspect();
    const portrait = Math.min(1, Math.max(0, (1.0 - aspect) / 0.55));
    const fov = 42 + portrait * 12;

    if (portrait === 0) {
      return {
        fov,
        maxDistance: 20.0,
        targetPos: boardOnly
          ? new THREE.Vector3(0, 10.6, 9.5 * sign)
          : new THREE.Vector3(0, 7.8, 11.4 * sign),
        targetLook: boardOnly
          ? new THREE.Vector3(0, 0.0, 0.22 * sign)
          : new THREE.Vector3(0, 0.35, 0.1 * sign),
      };
    }

    const tv = Math.tan((fov * Math.PI) / 360);
    const minDist = 4.35 / (aspect * tv) + (boardOnly ? 1.6 : 1.8);
    const baseDist = boardOnly ? Math.hypot(10.6, 9.5 - 0.22) : Math.hypot(7.45, 11.3);
    const dist = Math.max(baseDist, Math.min(20.5, minDist));
    const elevDeg = boardOnly ? 48.0 + portrait * 7 : 33.2 + portrait * 18;
    const elevRad = (elevDeg * Math.PI) / 180;
    const targetLook = boardOnly
      ? new THREE.Vector3(0, 0.0, 0.22 * sign)
      : new THREE.Vector3(0, 0.35 * (1 - portrait) + 0.05 * portrait, 0.28 * portrait * sign);
    const targetPos = new THREE.Vector3(
      0,
      targetLook.y + Math.sin(elevRad) * dist,
      targetLook.z + Math.cos(elevRad) * dist * sign
    );

    return {
      fov,
      maxDistance: Math.max(20.0, Math.min(24.0, dist + 3.0)),
      targetPos,
      targetLook,
    };
  }

  _applyResponsiveCamera() {
    const aspect = this._getViewportAspect();
    const { fov, maxDistance } = this._computeHomeCamera(this.playerColor);
    const saved = this._getSavedPoseForBucket(this._getOrientationBucket(), this.playerColor);
    this.camera.aspect = aspect;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    if (this.controls) {
      this.controls.maxDistance = saved ? Math.max(maxDistance, Math.min(28.0, saved.dist + 3.0)) : maxDistance;
    }
  }

  setOrientation(playerColor, animate = true, { useDefault = false } = {}) {
    this.playerColor = playerColor;
    this._cameraResetRequested = true;
    this._applyResponsiveCamera();
    const bucket = this._getOrientationBucket();
    const saved = useDefault ? null : this._getSavedPoseForBucket(bucket, playerColor);
    const { targetPos, targetLook } = saved || this._computeHomeCamera(playerColor);
    if (!animate) {
      if (this._cameraAnimCancel) {
        this._cameraAnimCancel();
        this._cameraAnimCancel = null;
        this._cameraAnimTarget = null;
      }
      this.camera.position.copy(targetPos);
      this.controls.target.copy(targetLook);
      this.camera.lookAt(targetLook);
      this.controls.update();
      return;
    }
    this._swoopCameraTo(targetPos, targetLook, 0.7);
  }

  resetCamera() {
    clearTimeout(this._cameraSaveTimer);
    this._cameraSaveTimer = null;
    const bucket = this._getOrientationBucket();
    if (this.savedCameras[bucket]) {
      this.savedCameras[bucket] = null;
      this.onCameraChange?.(bucket, null);
    }
    this.setOrientation(this.playerColor, true, { useDefault: true });
  }

  setSelection(square, legalMoves = []) {
    this.selectedSquare = square;
    this.legalTargets.clear();
    for (const m of legalMoves) {
      this.legalTargets.set(m.to, { isCapture: Boolean(m.captured) });
    }
    this.refreshHighlights();
  }

  setBoardMarkers({ lastMove = null, checkSquare = null, advantage = 0 } = {}) {
    this.lastMove = lastMove;
    this.checkSquare = checkSquare;
    this.advantage = advantage;
    this.refreshHighlights();
  }

  setSpeedMode(mode) {
    this.speedMode = SPEED_CONFIG[mode] ? mode : 'cinematic';
  }

  setVisualAid(mode) {
    this.visualAid = mode;
    this.refreshHighlights();
  }

  showHint(from, to) {
    this.effects.showHintArrow(squareToWorld(from, 0), squareToWorld(to, 0), 0x5be39d);
  }

  clearHint() {
    this.effects.clearHintArrow();
  }

  /**
   * Computes the best unobstructed cinematic side-angle around a clash,
   * sizing camera distance to guarantee both attacker and victim fit cleanly
   * inside the viewport on both desktop widescreen and mobile portrait.
   */
  _pickBestAttackCamera(attPos, vicPos, excludeSquares = new Set(), {
    attH = 1.45,
    vicH = 1.45,
    fallbackDir = null,
  } = {}) {
    const mid = new THREE.Vector3().lerpVectors(attPos, vicPos, 0.5);
    const maxH = Math.max(attH, vicH, 1.15);
    mid.y = Math.max(0.68, maxH * 0.46);

    const dir = new THREE.Vector3().subVectors(vicPos, attPos).setY(0);
    if (dir.lengthSq() < 0.001) {
      if (fallbackDir && fallbackDir.lengthSq() > 0.001) dir.copy(fallbackDir).setY(0);
      else dir.set(0, 0, -1);
    }
    dir.normalize();
    const perp = new THREE.Vector3(-dir.z, 0, dir.x);

    const aspect = Math.max(0.42, this._getViewportAspect());
    const tanV = Math.tan(THREE.MathUtils.degToRad((this.camera?.fov || 42) * 0.5));
    const tanH = tanV * aspect;

    // 4 key bounding points covering both combatants from pedestal to crown/spire
    const keyPoints = [
      new THREE.Vector3(attPos.x, 0.04, attPos.z),
      new THREE.Vector3(attPos.x, attH + 0.14, attPos.z),
      new THREE.Vector3(vicPos.x, 0.04, vicPos.z),
      new THREE.Vector3(vicPos.x, vicH + 0.14, vicPos.z),
    ];
    // Line-of-sight targets: midpoint + both combatants' torsos
    const sightTargets = [
      mid,
      new THREE.Vector3(attPos.x, attH * 0.52, attPos.z),
      new THREE.Vector3(vicPos.x, vicH * 0.52, vicPos.z),
    ];

    const worldUp = new THREE.Vector3(0, 1, 0);
    const curAz = Math.atan2(this.camera.position.x - mid.x, this.camera.position.z - mid.z);
    const candidates = [];

    const isStandee = this.pieceStyle === 'standee';
    const sideWeight = isStandee ? 0.72 : 1.0;
    const diagChoices = isStandee ? [-0.66, 0.66] : [-0.26, 0.24];
    const padX = 0.54;
    const padY = 0.14;
    const marginH = 0.80;
    const marginV = 0.80;

    for (const sideSign of [-1, 1]) {
      for (const diag of diagChoices) {
        const horiz = perp.clone().multiplyScalar(sideSign * sideWeight).addScaledVector(dir, diag).normalize();
        for (const elevDeg of [22, 33, 44]) {
          const elevRad = THREE.MathUtils.degToRad(elevDeg);
          const cosE = Math.cos(elevRad);
          const sinE = Math.sin(elevRad);
          // Unit vector pointing from mid -> camera
          const u = new THREE.Vector3(horiz.x * cosE, sinE, horiz.z * cosE);
          const fwd = u.clone().negate();
          const right = new THREE.Vector3().crossVectors(fwd, worldUp).normalize();
          const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

          // Exact closed-form distance so all 4 bounding points stay inside frustum margins
          let reqDist = 4.25;
          for (const pt of keyPoints) {
            const q = pt.clone().sub(mid);
            const qAlong = q.dot(u);
            const dh = (Math.abs(q.dot(right)) + padX) / (tanH * marginH) + qAlong;
            const dv = (Math.abs(q.dot(up)) + padY) / (tanV * marginV) + qAlong;
            if (dh > reqDist) reqDist = dh;
            if (dv > reqDist) reqDist = dv;
          }
          const dist = Math.min(12.5, reqDist);
          const pos = mid.clone().addScaledVector(u, dist);

          // Keep comfortably inside the chamber / arena walls
          const radial = Math.hypot(pos.x, pos.z);
          let penalty = radial > 13.0 ? (radial - 13.0) * 3.5 : 0;

          // Penalize other pieces blocking line of sight to attacker, victim, or clash midpoint
          for (const targetPt of sightTargets) {
            const seg = new THREE.Vector3().subVectors(targetPt, pos);
            const segLen = seg.length();
            if (segLen < 0.01) continue;
            const segDir = seg.divideScalar(segLen);
            for (const [sq, p] of this.pieces.entries()) {
              if (excludeSquares.has(sq)) continue;
              const pH = PIECE_HEIGHTS[p.userData?.type] || 1.2;
              const toP = new THREE.Vector3(p.position.x - pos.x, pH * 0.52 - pos.y, p.position.z - pos.z);
              const proj = toP.dot(segDir);
              if (proj > 0.2 && proj < segLen - 0.35) {
                const closest = toP.addScaledVector(segDir, -proj).length();
                if (closest < 0.72) penalty += (0.72 - closest) * 14;
              }
            }
          }

          // Prefer graceful noticeable orbit (20..130 deg) without flipping dizzyingly 180 deg
          const candAz = Math.atan2(pos.x - mid.x, pos.z - mid.z);
          const swing = Math.abs(shortestAngleDelta(curAz, candAz));
          if (swing < 0.35) penalty += 1.6;
          if (swing > 2.25) penalty += (swing - 2.25) * 4;
          // Gentle preference for dramatic low/mid heroic angle when unobstructed
          if (elevDeg <= 24) penalty -= 0.65;
          else if (elevDeg <= 35) penalty -= 0.35;
          penalty += Math.random() * 0.35;

          candidates.push({ pos, target: mid, penalty });
        }
      }
    }

    candidates.sort((a, b) => a.penalty - b.penalty);
    return candidates[0];
  }

  /**
   * Smoothly orbits in spherical coordinates + rises/drops elevation to targetPos/lookAt.
   */
  _swoopCameraTo(targetPos, targetLook, duration) {
    if (this._cameraAnimCancel) this._cameraAnimCancel();
    let cancelled = false;
    this._cameraAnimCancel = () => { cancelled = true; };
    this._cameraAnimTarget = { pos: targetPos.clone(), target: targetLook.clone() };

    const startPos = this.camera.position.clone();
    const startLook = this.controls.target.clone();

    const startOff = startPos.clone().sub(startLook);
    const endOff = targetPos.clone().sub(targetLook);
    const startR = Math.hypot(startOff.x, startOff.z);
    const endR = Math.hypot(endOff.x, endOff.z);
    const startAz = Math.atan2(startOff.x, startOff.z);
    const endAz = Math.atan2(endOff.x, endOff.z);
    const dAz = shortestAngleDelta(startAz, endAz);
    const startY = startPos.y;
    const endY = targetPos.y;
    this.controls.enableDamping = false;

    return runTween(duration, (t) => {
      if (cancelled) return;
      const e = easeInOutCubic(t);
      const look = new THREE.Vector3().lerpVectors(startLook, targetLook, e);
      const r = startR + (endR - startR) * e;
      const az = startAz + dAz * e;
      // Subtle graceful vertical arc during transit
      const arcLift = Math.sin(t * Math.PI) * 0.45;
      const y = startY + (endY - startY) * e + arcLift;
      this.camera.position.set(look.x + Math.sin(az) * r, Math.max(0.9, y), look.z + Math.cos(az) * r);
      this.controls.target.copy(look);
      this.camera.lookAt(look);
    }).then(() => {
      if (!cancelled) {
        this.camera.position.copy(targetPos);
        this.controls.target.copy(targetLook);
        this.camera.lookAt(targetLook);
        this.controls.enableDamping = this.resolvedQuality !== 'low';
        this._cameraAnimCancel = null;
        this._cameraAnimTarget = null;
      }
    });
  }

  /**
   * Executes a full animated move (including attack choreography, dynamic camera,
   * destruction VFX, castling, promotion, and checkmate).
   */
  async animateMove(move, { isCheck = false, isCheckmate = false, nextBoard } = {}) {
    this._isBusy = true;
    this._cameraUserInterrupted = false;
    this._cameraResetRequested = false;
    const boardGen = this._boardGen || 0;
    try {
      await this._animateMoveInner(move, { isCheck, isCheckmate, nextBoard, boardGen });
    } finally {
      if (nextBoard && (this._boardGen || 0) === boardGen && this._isBoardOutOfSync(nextBoard)) {
        this.syncBoard(nextBoard);
      }
      this._inCinematicSwoop = false;
      if (this.controls) this.controls.enabled = true;
      this._isBusy = false;
    }
  }

  _isBoardOutOfSync(boardArray) {
    const files = 'abcdefgh';
    let expected = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = boardArray[r][c];
        if (!cell) continue;
        expected++;
        const mesh = this.pieces.get(files[c] + (8 - r));
        if (!mesh || mesh.userData.color !== cell.color || mesh.userData.type !== cell.type) {
          return true;
        }
      }
    }
    return this.pieces.size !== expected;
  }

  async _animateMoveInner(move, { isCheck = false, isCheckmate = false, nextBoard, boardGen = 0 } = {}) {
    const cfg = SPEED_CONFIG[this.speedMode] || SPEED_CONFIG.cinematic;
    const attacker = this.pieces.get(move.from);
    if (!attacker) {
      this.syncBoard(nextBoard);
      return;
    }

    const fromPos = squareToWorld(move.from, 0);
    const toPos = squareToWorld(move.to, 0);
    const isEnPassant = move.flags && move.flags.includes('e');
    const capturedSq = isEnPassant ? move.to[0] + move.from[1] : (move.captured ? move.to : null);
    const victim = capturedSq ? this.pieces.get(capturedSq) : null;
    const victimPos = capturedSq ? squareToWorld(capturedSq, 0) : toPos;

    const dir = new THREE.Vector3().subVectors(victimPos, fromPos).setY(0);
    const dist = dir.length();
    const moveYaw = dist > 0.01 ? Math.atan2(dir.x, dir.z) : attacker.rotation.y;
    const startYaw = attacker.rotation.y;
    const restYaw = move.color === 'w' ? Math.PI : 0;

    const pieceSpec = this.theme.pieces[move.color][move.piece];
    const attFac = this.theme.factions[move.color];
    const isRanged = ['beam_cast', 'ring_pulse', 'lava_fissure', 'beacon_beam'].includes(pieceSpec.attackStyle);
    const arch = pieceSpec.archetype;
    const isWandCaster = WAND_CASTERS.has(arch);
    const isRonKnight = arch === 'hp_w_knight';
    const isHagrid = arch === 'hp_w_rook';
    const isCelebrimbor = arch === 'rop_w_bishop';
    const isDweller = arch === 'rop_b_queen';
    const isAzkaban = arch === 'hp_b_rook';
    const isSpellRanged = isRanged || isWandCaster || isDweller || isAzkaban;

    const isWesternAttack = WESTERN_ATTACK_STYLES.has(pieceSpec.attackStyle);
    const unitDir = dist > 0.001 ? dir.clone().normalize() : new THREE.Vector3(0, 0, -1);
    const stopDist = isWesternAttack
      ? (pieceSpec.attackStyle === 'western_cannon' || pieceSpec.attackStyle === 'western_winchester' || pieceSpec.attackStyle === 'western_lasso')
        ? Math.min(dist, 1.75)
        : (pieceSpec.attackStyle === 'western_colt' || pieceSpec.attackStyle === 'western_dynamite')
          ? Math.min(dist, 1.45)
          : pieceSpec.attackStyle === 'western_mustang'
            ? Math.min(dist, 1.18)
            : Math.min(dist, 0.92)
      : isSpellRanged
        ? Math.min(dist, 1.75)
        : Math.min(dist, 0.84);
    const engagePos = victim ? victimPos.clone().addScaledVector(unitDir, -stopDist) : toPos;
    const attH = PIECE_HEIGHTS[move.piece] || 1.2;
    const vicH = victim ? (PIECE_HEIGHTS[victim.userData.type] || 1.2) : attH;
    const camAttH = isWesternAttack
      ? (pieceSpec.attackStyle === 'western_dynamite' ? Math.max(attH, 2.28)
        : pieceSpec.attackStyle === 'western_mustang' ? Math.max(attH, 2.75)
        : Math.max(attH, 2.62))
      : attH;

    // Should we launch the dynamic orbiting cinematic camera? (Skipped for ultra-light Classic theme)
    const shouldSwoop = !this.theme.isClassic && cfg.dynamicCamera && (
      isCheckmate ||
      Boolean(move.promotion) ||
      Boolean(victim)
    );

    let savedCam = null;
    let camPromise = null;
    if (shouldSwoop) {
      // Save the true resting camera pose (if a previous swoop was finishing, use its destination)
      savedCam = this._cameraAnimTarget
        ? { pos: this._cameraAnimTarget.pos.clone(), target: this._cameraAnimTarget.target.clone() }
        : { pos: this.camera.position.clone(), target: this.controls.target.clone() };
      this._inCinematicSwoop = true;
      if (this.controls) this.controls.enabled = false;
      const best = this._pickBestAttackCamera(
        victim ? engagePos : toPos,
        victim ? victimPos : toPos,
        new Set([move.from, capturedSq].filter(Boolean)),
        { attH: camAttH, vicH, fallbackDir: unitDir }
      );
      camPromise = this._swoopCameraTo(best.pos, best.target, 0.82);
    }

    try {
    // 1. Face target smoothly
    await runTween(0.14 * cfg.moveMult, (t) => {
      attacker.rotation.y = startYaw + shortestAngleDelta(startYaw, moveYaw) * easeOutCubic(t);
    });

    // Helper for moving attacker from `p0` to `p1` with piece-specific articulated locomotion
    const moveSegment = async (p0, p1) => {
      const segDist = p0.distanceTo(p1);
      if (segDist < 0.05) return;
      const baseDur = move.piece === 'n' ? 0.56 : Math.min(0.76, 0.28 + segDist * 0.09);
      this.sound?.playMove(move.piece, move.color, segDist, pieceSpec.moveStyle);
      const rig = attacker.userData.rig;
      const hasBones = Boolean(rig?.bones);
      const isFloating = pieceSpec.moveStyle === 'bishop_float' || move.piece === 'q';
      const isDementor = pieceSpec.archetype === 'hp_b_pawn';
      const wispColor = isDementor ? 0x6ba89e : attFac.vfxColor;
      const dustColor = this.theme.id === 'faroeste'
        ? 0xd6a167
        : (this.theme.id !== 'harry-potter' && move.color === 'b' ? 0x5c534c : 0xd8cfbe);
      const steps = Math.max(2, Math.round(segDist * (move.piece === 'p' ? 2.4 : 1.6)));
      let lastFxBucket = -1;

      await runTween(baseDur * cfg.moveMult, (t) => {
        const e = easeInOutCubic(t);
        attacker.position.lerpVectors(p0, p1, e);
        if (pieceSpec.moveStyle === 'knight_leap') {
          attacker.position.y = Math.sin(t * Math.PI) * 1.5;
          if (hasBones && rig.bones.mount) {
            // Rearing takeoff -> soaring dive -> landing crouch
            const pitch = t < 0.28 ? -22 * Math.sin((t / 0.28) * Math.PI * 0.5)
              : t < 0.78 ? -22 + ((t - 0.28) / 0.5) * 32
              : 10 * (1 - (t - 0.78) / 0.22);
            applyBonePose(attacker, null, { mount: [pitch, 0, 0], chest: [-pitch * 0.45, 0, 0], head: [-pitch * 0.3, 0, 0] }, 1);
          } else {
            rig.body.rotation.x = Math.sin(t * Math.PI * 2) * -0.18;
          }
        } else if (isFloating) {
          attacker.position.y = Math.sin(t * Math.PI) * (isDementor ? 0.4 : pieceSpec.moveStyle === 'bishop_float' ? 0.3 : 0.16);
          if (hasBones) {
            const lean = Math.sin(t * Math.PI) * (isDementor ? 14 : 9);
            applyBonePose(attacker, null, { chest: [lean, Math.sin(t * Math.PI * 2) * 5, 0], head: [-lean * 0.6, 0, 0] }, 1);
          } else {
            rig.body.rotation.x = 0.08 * Math.sin(t * Math.PI);
          }
          const bucket = Math.floor(t * 5);
          if (bucket !== lastFxBucket && t > 0.1 && t < 0.9) {
            lastFxBucket = bucket;
            this.effects.spawnMagicWisp(attacker.position, wispColor, { y: 0.42, size: isDementor ? 0.095 : 0.075, duration: 0.58 });
          }
        } else if (move.piece === 'r') {
          const rumble = Math.sin(t * Math.PI * 10);
          if (hasBones) applyBonePose(attacker, null, { spine: [rumble * 2.5, rumble * 3, 0] }, 1);
          else rig.body.rotation.z = rumble * 0.025;
          const bucket = Math.floor(t * 4);
          if (bucket !== lastFxBucket && t > 0.12 && t < 0.88) {
            lastFxBucket = bucket;
            this.effects.spawnDustPuff(attacker.position, dustColor, { count: 4, scale: 0.13, duration: 0.45 });
          }
        } else {
          // Pawns & Kings: articulated rhythmic march with torso counter-twist
          const phase = Math.sin(t * Math.PI * steps);
          const env = Math.sin(t * Math.PI);
          attacker.position.y = Math.abs(phase) * (move.piece === 'p' ? 0.075 : 0.045);
          if (hasBones && rig.bones.armR) {
            applyBonePose(attacker, null, {
              spine: [3 * env, phase * 4 * env, 0],
              chest: [4 * env, -phase * 7 * env, 0],
              head: [-4 * env, phase * 5 * env, 0],
            }, 1);
          }
          const bucket = Math.floor(t * steps);
          if (!this.theme.isClassic && bucket !== lastFxBucket && t > 0.15 && t < 0.85) {
            lastFxBucket = bucket;
            this.effects.spawnDustPuff(attacker.position, dustColor, { count: 3, scale: 0.09, duration: 0.38 });
          }
        }
      });
      attacker.position.copy(p1);
      if (!this.theme.isClassic) {
        if (pieceSpec.moveStyle === 'knight_leap') {
          this.effects.spawnDustPuff(p1, dustColor, { count: 6, scale: 0.14, duration: 0.5 });
        } else if (move.piece === 'r') {
          this.effects.spawnDustPuff(p1, dustColor, { count: 6, scale: 0.15, duration: 0.52 });
          this._shake = Math.max(this._shake, 0.04);
        }
      }
      resetPiecePose(attacker);
    };

    // 2. Capture & Attack sequence OR normal move
    if (victim && this.theme.isClassic) {
      // Clean, direct classic capture: glide over, crisp wood tap, quick shrink-out (no heavy VFX/particles)
      await moveSegment(fromPos, toPos);
      this.sound?.playAttack(move.piece, 'classic_tap', move.color);
      await runTween(0.16, (t) => {
        victim.scale.setScalar(Math.max(0.01, 1 - t));
      });
      this.scene.remove(victim);
      disposePieceInstance(victim);
      this.pieces.delete(capturedSq);
    } else if (victim && isWesternAttack) {
      // === SPAGHETTI WESTERN CINEMATIC ATTACKS (6 signature GPU/3D choreographies!) ===
      const style = pieceSpec.attackStyle;
      if (engagePos.distanceTo(fromPos) > 0.15) {
        await moveSegment(fromPos, engagePos);
      }
      if (camPromise) await camPromise;

      const am = cfg.attackMult;
      const attBody = attacker.userData.rig.body;
      const vicBody = victim.userData.rig.body;
      const spiritMain = move.color === 'w' ? 0xffb840 : 0xff6b22;
      const spiritSec = move.color === 'w' ? 0xfff4c2 : 0xffd27a;
      const fxMain = spiritMain;
      const fxSec = spiritSec;
      const lowQ = this.resolvedQuality === 'low';
      const vicFac = this.theme.factions[victim.userData.color];
      const matrixRow = this.theme.destructionMatrix[pieceSpec.damageType] || this.theme.destructionMatrix.crush || {};
      const recipe = matrixRow[victim.userData.type] || 'radial_blast';
      const victimChest = new THREE.Vector3(victimPos.x, vicH * 0.56, victimPos.z);
      const tempProps = [];
      const addTempProp = (prop) => {
        tempProps.push(prop);
        this.scene.add(prop.group);
        return prop;
      };

      try {
        if (style === 'western_colt') {
          // 1. KING — "Alma do Pistoleiro" (Nano Banana Clint Eastwood poncho fire spirit + 3D Colt bullet!)
          const spirit = addTempProp(createNanoBananaSpirit('king', move.color, { lowQuality: lowQ }));

          this.sound?.playCharge('western_colt', move.color, 0.44 * am);
          this.effects.spawnChargeAura(engagePos, spiritMain, spiritSec, { duration: 0.46 * am, height: 1.45, arcane: true, showOrb: false });
          await runTween(0.42 * am, (t) => {
            const e = easeOutCubic(t);
            spirit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: e,
              reveal: 0.12 + 1.08 * e,
              recoil: 0,
              tilt: 0.06 * (1 - e),
              time: t * 2.2,
              opacity: Math.min(1, t * 2.8),
            });
            attBody.rotation.x = -0.05 * e;
          });

          // Quick-draw Colt fire right from the Nano Banana gunslinger's outstretched muzzle!
          spirit.setPose({ camera: this.camera, originPos: engagePos, victimPos, rise: 1, reveal: 1.2, recoil: 0, tilt: 0, time: 2.2, opacity: 1 });
          this.sound?.playAttack(move.piece, 'western_colt', move.color);
          const muzzlePos = spirit.getMuzzleWorld();
          spawnColtBullet(this.effects, muzzlePos, victimChest, fxMain, fxSec, { duration: 0.54 * am });
          this.effects.spawnImpactFlash(victimPos, fxMain, fxSec, { y: vicH * 0.56, radius: 0.72, duration: 0.38 * am });
          this.effects.spawnShockwave(victimPos, fxMain, { maxRadius: 1.85, duration: 0.48 * am, y: 0.08 });
          this.effects.spawnDustPuff(victimPos, 0xd9a466, { count: 14, scale: 0.22, duration: 0.72 });
          this._shake = Math.max(this._shake, 0.16);

          // Crisp recoil kick + victim reels back while gunslinger spirit fades into golden embers
          await runTween(0.42 * am, (t) => {
            const e = easeOutCubic(t);
            const kick = Math.sin(Math.min(1, t * 2.4) * Math.PI);
            spirit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1 + t * 0.1,
              reveal: 1.2,
              recoil: kick,
              tilt: 0,
              time: 2.2 + t * 2.4,
              opacity: 1 - Math.max(0, (t - 0.52) / 0.48),
            });
            attBody.rotation.x = -0.05 * (1 - e);
            victim.position.copy(victimPos).addScaledVector(unitDir, e * 0.28);
            vicBody.rotation.x = -0.34 * e;
          });
        } else if (style === 'western_lasso') {
          // 2. QUEEN — "Alma da Dama da Fronteira" (Nano Banana Cowgirl fire spirit + 3D Golden Lasso + 3 Fan-Fire shots!)
          const spirit = addTempProp(createNanoBananaSpirit('queen', move.color, { lowQuality: lowQ }));

          this.sound?.playCharge('western_lasso', move.color, 0.46 * am);
          this.effects.spawnChargeAura(engagePos, spiritMain, spiritSec, { duration: 0.48 * am, height: 1.4, arcane: true, showOrb: false });
          spawnGoldenLasso(this.effects, engagePos, victimPos, vicH, fxMain, fxSec, { duration: 1.18 * am });

          // Cowgirl spirit emerges whirling overhead lasso while target lifts and spins in mid-air!
          let elapsed = 0;
          await runTween(0.44 * am, (t) => {
            const e = easeOutCubic(t);
            elapsed = t * 2.4;
            spirit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: e,
              reveal: 0.12 + 1.08 * e,
              recoil: 0,
              tilt: Math.sin(t * 14) * 0.045,
              time: elapsed,
              opacity: Math.min(1, t * 2.8),
            });
            victim.position.set(victimPos.x, e * 0.48, victimPos.z);
            victim.rotation.y += 0.18;
            vicBody.rotation.z = Math.sin(t * 22) * 0.12;
          });

          // 3 rapid fan-fire shots straight from the cowgirl spirit's right-hand pistol!
          const heights = [0.35, 0.65, 0.92];
          for (let i = 0; i < 3; i++) {
            spirit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1,
              reveal: 1.2,
              recoil: 0,
              tilt: -0.03,
              time: elapsed + i * 0.6,
              opacity: 1,
            });
            const startPt = spirit.getMuzzleWorld();
            const hitPt = new THREE.Vector3(victimPos.x + (i - 1) * 0.12, vicH * heights[i] + 0.35, victimPos.z);
            this.sound?.playAttack(move.piece, 'western_lasso', move.color);
            spawnFanFireShot(this.effects, startPt, hitPt, fxMain, fxSec, { duration: 0.34 * am });
            this._shake = Math.max(this._shake, 0.08 + i * 0.03);
            await runTween(0.15 * am, (t) => {
              const kick = Math.sin(t * Math.PI);
              const j = kick * 0.09;
              spirit.setPose({
                camera: this.camera,
                originPos: engagePos,
                victimPos,
                rise: 1,
                reveal: 1.2,
                recoil: kick * 0.9,
                tilt: -0.03 + kick * 0.05,
                time: elapsed + i * 0.6 + t * 0.7,
                opacity: 1,
              });
              victim.position.set(victimPos.x + (i % 2 ? j : -j), 0.48 + j * 0.5, victimPos.z);
              victim.rotation.y += 0.26;
            });
          }
          this.effects.spawnImpactFlash(victimPos, fxMain, fxSec, { y: vicH * 0.65 + 0.35, radius: 0.65, duration: 0.34 * am });
          await runTween(0.22 * am, (t) => {
            spirit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1 + t * 0.14,
              reveal: 1.2,
              recoil: 0,
              tilt: 0,
              time: elapsed + 2.2 + t,
              opacity: 1 - t,
            });
          });
        } else if (style === 'western_mustang') {
          // 3. KNIGHT — "Alma do Mustangue" (Nano Banana Rearing Fire Mustang leaping & stomping onto the victim!)
          const mustang = addTempProp(createNanoBananaSpirit('knight', move.color, { lowQuality: lowQ }));
          const apexPos = engagePos.clone().lerp(victimPos, 0.45);
          const stompPos = victimPos.clone().addScaledVector(unitDir, -0.22);

          this.sound?.playCharge('western_mustang', move.color, 0.55 * am);
          this.effects.spawnChargeAura(engagePos, spiritMain, spiritSec, { duration: 0.52 * am, height: 1.35, arcane: true, showOrb: false });

          // Phase A: Knight & Nano Banana Fire Mustang leap up and rear majestically over the target!
          let emberBucket = -1;
          await runTween(0.46 * am, (t) => {
            const e = easeOutCubic(t);
            const cur = new THREE.Vector3().lerpVectors(engagePos, apexPos, e);
            const lift = Math.sin(t * Math.PI * 0.5) * 0.72;
            attacker.position.set(cur.x, lift * 0.65, cur.z);
            attBody.rotation.x = -0.34 * e;
            mustang.setPose({
              camera: this.camera,
              originPos: cur,
              victimPos,
              rise: e,
              reveal: 0.18 + 1.02 * e,
              tilt: 0.14 * e,
              scale: 0.92 + 0.16 * e,
              yOffset: lift * 0.52,
              time: t * 2.4,
              opacity: Math.min(1, t * 2.8),
            });
            const b = Math.floor(t * 6);
            if (b !== emberBucket) {
              emberBucket = b;
              this.effects.spawnMagicWisp(cur, spiritMain, { y: 1.15 + lift * 0.4, size: 0.1, duration: 0.45 });
            }
          });

          // Phase B: Blazing hooves slam straight down onto the victim!
          const strikePos = victimPos.clone().addScaledVector(unitDir, -0.32);
          await runTween(0.2 * am, (t) => {
            const e = t * t;
            const curMustang = new THREE.Vector3().lerpVectors(apexPos, stompPos, e);
            attacker.position.lerpVectors(new THREE.Vector3(apexPos.x, 0.47, apexPos.z), strikePos, e);
            attBody.rotation.x = -0.34 + 0.64 * e;
            mustang.setPose({
              camera: this.camera,
              originPos: curMustang,
              victimPos,
              rise: 1,
              reveal: 1.2,
              tilt: 0.14 - 0.36 * e,
              scale: 1.08 + 0.06 * e,
              yOffset: 0.37 * (1 - e) - 0.16 * e,
              time: 2.4 + t * 2,
              opacity: 1,
            });
          });

          // Seismic hoof impact!
          this.sound?.playAttack(move.piece, 'western_mustang', move.color);
          this._shake = Math.max(this._shake, 0.22);
          this.effects.spawnShockwave(victimPos, spiritMain, { maxRadius: 2.35, duration: 0.68 * am, y: 0.08 });
          this.effects.spawnShockwave(victimPos, spiritSec, { maxRadius: 1.55, duration: 0.5 * am, y: 0.14 });
          this.effects.spawnDustPuff(victimPos, 0xd9a05b, { count: 16, scale: 0.25, duration: 0.8 });
          this.effects.spawnImpactFlash(victimPos, spiritMain, spiritSec, { y: 0.52, radius: 0.78, duration: 0.4 * am });

          // Victim flattens/reels while Mustang dissolves into sunset embers
          await runTween(0.28 * am, (t) => {
            const e = easeOutCubic(t);
            mustang.setPose({
              camera: this.camera,
              originPos: stompPos,
              victimPos,
              rise: 1,
              reveal: 1.2,
              tilt: -0.22 * (1 - e * 0.4),
              scale: 1.14 + 0.06 * e,
              yOffset: -0.16 + 0.22 * e,
              time: 4.4 + t * 2,
              opacity: 1 - e,
            });
            attBody.rotation.x = 0.3 * (1 - e);
            victim.position.copy(victimPos).addScaledVector(unitDir, e * 0.2);
            vicBody.rotation.x = -0.45 * e;
          });
        } else if (style === 'western_cannon') {
          // 4. ROOK — "Alma do Artilheiro do Forte" (Nano Banana Spoked Cannon & Cavalryman fire spirit + 3D Cannonball!)
          const artillery = addTempProp(createNanoBananaSpirit('rook', move.color, { lowQuality: lowQ }));

          this.sound?.playCharge('western_cannon', move.color, 0.42 * am);
          this.effects.spawnChargeAura(engagePos, spiritMain, spiritSec, { duration: 0.44 * am, height: 1.5, arcane: true, showOrb: false });
          await runTween(0.38 * am, (t) => {
            const e = easeOutCubic(t);
            const rum = Math.sin(t * 44) * 0.035;
            attacker.position.set(engagePos.x + rum, 0, engagePos.z + rum);
            artillery.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: e,
              reveal: 0.12 + 1.08 * e,
              recoil: 0,
              tilt: 0.04 * (1 - e),
              time: t * 2.2,
              opacity: Math.min(1, t * 2.8),
            });
          });
          attacker.position.copy(engagePos);

          // Fire blazing iron cannonball right from the Nano Banana cannon's muzzle!
          artillery.setPose({ camera: this.camera, originPos: engagePos, victimPos, rise: 1, reveal: 1.2, recoil: 0, tilt: 0, time: 2.2, opacity: 1 });
          const muzzlePos = artillery.getMuzzleWorld();
          this.sound?.playAttack(move.piece, 'western_cannon', move.color);
          const flightDur = 0.38 * am;
          spawnCannonballArc(this.effects, muzzlePos, victimChest, 0xff7b24, 0xffe49e, { duration: flightDur });
          this.effects.spawnDustPuff(muzzlePos, 0x3a322c, { count: 8, scale: 0.18, duration: 0.58 });
          this._shake = Math.max(this._shake, 0.12);

          // Heavy cannon + wheeled carriage recoil while cannonball arcs toward target!
          await runTween(flightDur, (t) => {
            const kick = Math.sin(Math.min(1, t * 2.2) * Math.PI);
            attacker.position.copy(engagePos).addScaledVector(unitDir, -0.14 * kick);
            attBody.rotation.x = -0.14 * kick;
            artillery.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1,
              reveal: 1.2,
              recoil: kick * 1.4,
              tilt: 0.04 * kick,
              time: 2.2 + t * 2.2,
              opacity: 1,
            });
          });
          attacker.position.copy(engagePos);
          attBody.rotation.x = 0;

          // Fiery explosion at victim while artillery spirit dissolves in sunset sparks!
          this._shake = Math.max(this._shake, 0.22);
          spawnWesternExplosion(this.effects, victimPos, 0xff7820, 0xfff0b2, { radius: 1.15, duration: 0.78 * am, heavy: true });
          await runTween(0.28 * am, (t) => {
            const e = easeOutCubic(t);
            artillery.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1 + t * 0.1,
              reveal: 1.2,
              recoil: 0.15 * (1 - e),
              tilt: 0,
              time: 4.4 + t * 1.5,
              opacity: 1 - e,
            });
            victim.position.copy(victimPos).addScaledVector(unitDir, e * 0.28);
            vicBody.rotation.x = -0.4 * e;
          });
        } else if (style === 'western_winchester') {
          // 5. BISHOP — "Alma do Caçador de Recompensas" (Nano Banana Duster-Coat Winchester Sniper + Scope Glint + Sonic Rings!)
          const sniper = addTempProp(createNanoBananaSpirit('bishop', move.color, { lowQuality: lowQ }));

          this.sound?.playCharge('western_winchester', move.color, 0.48 * am);
          this.effects.spawnChargeAura(engagePos, spiritMain, spiritSec, { duration: 0.48 * am, height: 1.45, arcane: true, showOrb: false });
          await runTween(0.46 * am, (t) => {
            const e = easeOutCubic(t);
            const glintPulse = t > 0.46 ? Math.sin(((t - 0.46) / 0.54) * Math.PI) : 0;
            sniper.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: e,
              reveal: 0.12 + 1.08 * e,
              glint: glintPulse,
              recoil: 0,
              tilt: 0.03 * (1 - e),
              time: t * 2.4,
              opacity: Math.min(1, t * 2.8),
            });
            attBody.rotation.x = -0.04 * e;
          });

          // Razor-sharp sniper shot + 4 sonic air-compression rings right from the Nano Banana Winchester muzzle!
          sniper.setPose({ camera: this.camera, originPos: engagePos, victimPos, rise: 1, reveal: 1.2, glint: 0, recoil: 0, tilt: 0, time: 2.4, opacity: 1 });
          const muzzlePos = sniper.getMuzzleWorld();
          this.sound?.playAttack(move.piece, 'western_winchester', move.color);
          spawnWinchesterShot(this.effects, muzzlePos, victimChest, fxMain, fxSec, { duration: 0.54 * am });
          this.effects.spawnCutLine(victimPos, moveYaw + Math.PI * 0.5, fxSec, { y: vicH * 0.56, tilt: 0.22, duration: 0.44 * am });
          this.effects.spawnImpactFlash(victimPos, fxMain, fxSec, { y: vicH * 0.56, radius: 0.62, duration: 0.34 * am });
          this.effects.spawnDustPuff(victimPos, 0xd9a466, { count: 10, scale: 0.2, duration: 0.65 });
          this._shake = Math.max(this._shake, 0.14);

          await runTween(0.38 * am, (t) => {
            const e = easeOutCubic(t);
            const kick = Math.sin(Math.min(1, t * 2.5) * Math.PI);
            sniper.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1 + t * 0.1,
              reveal: 1.2,
              glint: 0,
              recoil: kick,
              tilt: 0,
              time: 2.4 + t * 2.2,
              opacity: 1 - Math.max(0, (t - 0.48) / 0.52),
            });
            attBody.rotation.x = -0.04 * (1 - e);
            victim.position.copy(victimPos).addScaledVector(unitDir, e * 0.18);
            vicBody.rotation.z = 0.22 * e;
          });
        } else if (style === 'western_dynamite') {
          // 6. PAWN — "Alma do Bandoleiro" (Nano Banana Bandana Outlaw hurling 3D spinning Red Dynamite!)
          const bandit = addTempProp(createNanoBananaSpirit('pawn', move.color, { lowQuality: lowQ }));

          this.effects.spawnChargeAura(engagePos, spiritMain, spiritSec, { duration: 0.36 * am, height: 1.15, arcane: true, showOrb: false });
          // Wind-up: bandit emerges leaning back with red dynamite cocked high!
          await runTween(0.3 * am, (t) => {
            const e = easeOutCubic(t);
            bandit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: e,
              reveal: 0.14 + 1.06 * e,
              tilt: 0.15 * e,
              time: t * 2.0,
              opacity: Math.min(1, t * 2.9),
            });
            attBody.rotation.x = -0.2 * e;
          });

          // Whip forward to release point!
          await runTween(0.12 * am, (t) => {
            bandit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1,
              reveal: 1.2,
              tilt: 0.15 - 0.38 * t,
              time: 2.0 + t * 0.8,
              opacity: 1,
            });
            attBody.rotation.x = -0.2 + 0.35 * t;
          });

          bandit.setPose({ camera: this.camera, originPos: engagePos, victimPos, rise: 1, reveal: 1.2, tilt: -0.23, time: 2.8, opacity: 1 });
          const throwStart = bandit.getMuzzleWorld();
          const flightDur = 0.4 * am;
          this.sound?.playCharge('western_dynamite', move.color, flightDur);
          spawnDynamiteArc(this.effects, throwStart, victimChest, { duration: flightDur });

          // Follow-through crouch while spinning dynamite arcs toward enemy!
          await runTween(flightDur, (t) => {
            const e = easeOutCubic(Math.min(1, t * 2.2));
            bandit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1,
              reveal: 1.2,
              tilt: -0.23 * (1 - e * 0.45),
              time: 2.8 + t * 2.4,
              opacity: 1 - Math.max(0, (t - 0.55) / 0.45) * 0.45,
            });
            attBody.rotation.x = 0.15 * (1 - t);
          });
          attBody.rotation.x = 0;

          // Compact punchy dynamite blast while bandit spirit vanishes!
          this.sound?.playAttack(move.piece, 'western_dynamite', move.color);
          this._shake = Math.max(this._shake, 0.16);
          spawnWesternExplosion(this.effects, victimPos, 0xff7c24, 0xfff0a8, { radius: 0.92, duration: 0.65 * am, heavy: false });
          await runTween(0.22 * am, (t) => {
            const e = easeOutCubic(t);
            bandit.setPose({
              camera: this.camera,
              originPos: engagePos,
              victimPos,
              rise: 1 + t * 0.12,
              reveal: 1.2,
              tilt: -0.12 * (1 - e),
              time: 5.2 + t,
              opacity: 0.55 * (1 - e),
            });
            victim.position.set(victimPos.x, e * 0.26, victimPos.z);
            vicBody.rotation.x = -0.38 * e;
          });
        } else {
          // Fallback classic western_duel tackle
          await runTween(0.16 * am, (t) => {
            const e = easeOutCubic(t);
            attBody.rotation.x = -0.22 * e;
            attacker.position.lerpVectors(engagePos, engagePos.clone().addScaledVector(unitDir, -0.14), e);
          });
          this.sound?.playAttack(move.piece, 'western_duel', move.color);
          const windPos = attacker.position.clone();
          await runTween(0.14 * am, (t) => {
            const e = easeInOutCubic(t);
            attBody.rotation.x = -0.22 + 0.44 * e;
            attacker.position.lerpVectors(windPos, victimPos.clone().addScaledVector(unitDir, -0.24), e);
          });
          this._shake = Math.max(this._shake, 0.1);
          this.effects.spawnShockwave(victimPos, fxMain, { maxRadius: 1.65, duration: 0.45 });
          this.effects.spawnDustPuff(victimPos, 0xd9a466, { count: 14, scale: 0.22, duration: 0.72 });
          this.effects.spawnImpactFlash(victimPos, fxMain, fxSec, { y: 0.58, radius: 0.58, duration: 0.36 });
        }

        // Shatter victim into weighted 3D bone/obsidian + silver/copper debris!
        const shatterPos = victim.position.clone().setY(style === 'western_lasso' ? 0.36 : 0);
        this.sound?.playDestruction(pieceSpec.damageType, victim.userData.type, move.color, victim.userData.color);
        this.effects.spawnDestruction(shatterPos, unitDir, {
          recipe,
          victimType: victim.userData.type,
          debrisColor: vicFac.palette.debris,
          metalColor: vicFac.palette.metal,
          vfxColor: fxMain,
          vfxSecondary: fxSec,
          speedScale: Math.max(0.55, am),
        });

        this.scene.remove(victim);
        disposePieceInstance(victim);
        this.pieces.delete(capturedSq);

        // Brief dramatic pause so player enjoys the tumbling desert debris, then claim square
        await runTween(0.28 * am, () => {});
        resetPiecePose(attacker);
        await moveSegment(attacker.position.clone(), toPos);
        resetPiecePose(attacker);
      } finally {
        for (const p of tempProps) {
          this.scene.remove(p.group);
          p.dispose?.();
        }
      }
    } else if (victim) {
      if (engagePos.distanceTo(fromPos) > 0.15) {
        await moveSegment(fromPos, engagePos);
      }
      if (camPromise) await camPromise;

      const am = cfg.attackMult;
      const rig = attacker.userData.rig;
      const hasBones = Boolean(rig.bones);
      const anchors = rig.anchors || null;
      const isMounted = Boolean(rig.bones?.mount) || move.piece === 'n';
      const isTower = hasBones && !rig.bones.armR && !rig.bones.mount;
      const isFrontWeapon = FRONT_WEAPON_ARCHETYPES.has(arch);
      const isLeftWeapon = (rig.weaponSide || 'R') === 'L';
      const isDualClaw = arch === 'hp_b_pawn';
      const style = pieceSpec.attackStyle;
      const wBase = attacker.userData.baseWeaponRot;
      const wlBase = attacker.userData.baseWeaponLRot;

      // Per-character spell/weapon colors (Harry scarlet-gold, Voldemort emerald, Gandalf pure white-gold, Sting sky-blue, etc.)
      const fxMain = arch === 'hp_w_bishop' ? 0xff5a36
        : arch === 'hp_b_king' ? 0x2ee59d
        : isHagrid ? 0xff9ad5
        : arch === 'lotr_w_king' ? 0xfff3c4
        : arch === 'lotr_w_queen' ? 0x9fe0ff
        : arch === 'lotr_w_knight' ? 0x5ec8ff
        : arch === 'lotr_b_queen' ? 0xff5510
        : arch === 'lotr_b_knight' ? 0x3be8b0
        : arch === 'lotr_b_rook' ? 0x7b8cff
        : attFac.vfxColor;
      const fxSec = arch === 'hp_w_bishop' ? 0xffe89e
        : arch === 'hp_b_king' ? 0xd2ffec
        : isHagrid ? 0xffe6a8
        : arch === 'lotr_w_king' ? 0xffffff
        : arch === 'lotr_w_queen' ? 0xffffff
        : arch === 'lotr_w_knight' ? 0xdcf6ff
        : arch === 'lotr_b_queen' ? 0xffd266
        : arch === 'lotr_b_knight' ? 0xc6ffec
        : arch === 'lotr_b_rook' ? 0xe0e6ff
        : attFac.vfxSecondary;
      const victimChest = new THREE.Vector3(victimPos.x, vicH * 0.56, victimPos.z);
      const tipFallback = () => new THREE.Vector3(attacker.position.x, isTower ? attH * 0.98 : attH * 0.72, attacker.position.z);

      // Track live weapon ribbon trail inside try/finally so it can never leak
      let activeTrail = null;
      const stopTrail = (fade = 0.3) => {
        if (activeTrail) { activeTrail.stop(fade); activeTrail = null; }
      };

      try {
        // Beat 1: Face-off — victim turns toward attacker and braces guard
        const vStartYaw = victim.rotation.y;
        const vFaceYaw = moveYaw + Math.PI;
        const vGuardPose = victim.userData.rig?.bones?.armL
          ? { chest: [-6, 16, 0], head: [4, -14, 0], armL: [-20, -24, 12], armR: [-10, -10, 14] }
          : victim.userData.rig?.bones?.mount
            ? { mount: [-8, 0, 0], chest: [-4, 10, 0] }
            : { chest: [-3, 6, 0] };
        await runTween(0.22 * am, (t) => {
          const e = easeOutCubic(t);
          victim.rotation.y = vStartYaw + shortestAngleDelta(vStartYaw, vFaceYaw) * e * 0.72;
          applyBonePose(victim, null, vGuardPose, e);
        });

        let strikePose = {};
        let holdPose = {};

        if (isWandCaster && hasBones) {
          // === WAND CASTERS: 2-phase "Swish-and-Flick" casting right from the wand tip (supports R or L hand)! ===
          const isHermione = arch === 'hp_w_queen';
          const isBellatrix = arch === 'hp_b_queen';
          const sgn = isLeftWeapon ? -1 : 1;
          const wArm = isLeftWeapon ? 'armL' : 'armR';
          const oArm = isLeftWeapon ? 'armR' : 'armL';
          const offIdle = isHermione ? [-16, -28 * sgn, -14 * sgn] : [6, 10 * sgn, -12 * sgn];
          const swishStart = { spine: [-6, -12 * sgn, 0], chest: [-10, -22 * sgn, 0], head: [8, 30 * sgn, 0],   [wArm]: [-18, -28 * sgn, -18 * sgn], [oArm]: offIdle };
          const swishArc   = { spine: [-3, 8 * sgn, 0],   chest: [-5, 16 * sgn, 0],   head: [4, -20 * sgn, 0],  [wArm]: [-36, 32 * sgn, -26 * sgn],  [oArm]: offIdle };
          strikePose       = { spine: [8, 12 * sgn, 0],   chest: [12, 24 * sgn, 0],   head: [-10, -32 * sgn, 0],[wArm]: [10, 56 * sgn, 8 * sgn],     [oArm]: isHermione ? [-22, -32 * sgn, -16 * sgn] : [-10, -14 * sgn, -10 * sgn] };
          holdPose         = { spine: [5, 8 * sgn, 0],    chest: [8, 18 * sgn, 0],    head: [-6, -24 * sgn, 0], [wArm]: [8, 48 * sgn, 12 * sgn],     [oArm]: offIdle };

          const chargeDur = 0.62 * am;
          this.sound?.playCharge('beam_cast', move.color, chargeDur);
          if (anchors?.weaponTip) {
            this.effects.spawnWandTipGlow(anchors.weaponTip, fxMain, fxSec, { duration: 1.25 * am, radius: 0.14 });
            if (anchors.weaponBase) {
              activeTrail = this.effects.startWeaponTrail(anchors.weaponTip, anchors.weaponBase, fxMain, { secondary: fxSec, maxPoints: 20 });
            }
          }
          if (am >= 0.45) {
            this.effects.spawnChargeAura(engagePos, fxMain, fxSec, { duration: chargeDur, height: attH * 0.72, arcane: true, showOrb: false });
          }

          // Phase A: raise wand wide back-right
          await runTween(0.28 * am, (t) => {
            applyBonePose(attacker, null, swishStart, easeOutCubic(t));
            attacker.position.y = easeOutCubic(t) * 0.1;
            activeTrail?.sample();
          });
          // Phase B: sweeping high swish arc tracing a glowing 3D ribbon + crisp wand flick sound
          this.sound?.playWandFlick(move.color);
          let wispTick = -1;
          await runTween(0.32 * am, (t) => {
            applyBonePose(attacker, swishStart, swishArc, easeInOutCubic(t));
            activeTrail?.sample();
            if (isHermione && anchors?.offhandTip) {
              const b = Math.floor(t * 4);
              if (b !== wispTick) {
                wispTick = b;
                const wp = getAnchorWorld(anchors.offhandTip, engagePos);
                this.effects.spawnMagicWisp(wp, fxSec, { y: wp.y, size: 0.065, duration: 0.55 });
              }
            }
          });
          // Crisp apex anticipation pause
          await runTween(0.11 * am, () => { activeTrail?.sample(); });

          // Phase C: snap wand straight forward pointing dead at victim & release crackling bolt!
          this.sound?.playAttack(move.piece, move.color === 'w' ? 'beam_cast' : 'staff_pulse', move.color);
          await runTween(0.16 * am, (t) => {
            const e = t * t;
            applyBonePose(attacker, swishArc, strikePose, e);
            attacker.position.y = (1 - e) * 0.1;
            activeTrail?.sample();
          });
          const tipPos = getAnchorWorld(anchors?.weaponTip, tipFallback());
          this.effects.spawnLightningBolt(tipPos, victimChest, fxMain, fxSec, { duration: 0.62 * am, segments: 11, jitter: 0.17, radius: 0.048 });
          this.effects.spawnBeam(tipPos, victimPos, fxMain, { secondary: fxSec, duration: 0.44 * am, startY: tipPos.y, endY: victimChest.y, radius: 0.055 });
          stopTrail(0.34 * am);

          if (isBellatrix && am >= 0.45) {
            await runTween(0.18 * am, () => {});
            const flick2 = { spine: [9, 6, 0], chest: [14, 16, 0], head: [-10, -22, 0], armR: [-6, 62, 2], armL: [-28, -28, 8] };
            this.sound?.playWandFlick('b');
            await runTween(0.12 * am, (t) => applyBonePose(attacker, strikePose, flick2, t * t));
            const tip2 = getAnchorWorld(anchors?.weaponTip, tipFallback());
            this.effects.spawnLightningBolt(tip2, victimChest.clone().add(new THREE.Vector3(0, 0.14, 0)), fxSec, fxMain, { duration: 0.5 * am, segments: 9, jitter: 0.2, radius: 0.042 });
            strikePose = flick2;
          }
          await runTween(0.18 * am, () => {});
        } else if (isCelebrimbor && hasBones) {
          // === CELEBRIMBOR: summon glowing floating ring & strike it with his golden hammer! ===
          const ringPos = engagePos.clone().lerp(victimPos, 0.42);
          const wind = { spine: [-6, -12, 0], chest: [-12, -26, 0], head: [8, 30, 0], armR: [-48, -22, -32], armL: [-22, -26, -10] };
          strikePose = { spine: [10, 14, 0], chest: [16, 30, 0], head: [-10, -34, 0], armR: [34, 52, 16], armL: [-26, -30, -8] };
          holdPose   = { spine: [4, 6, 0],   chest: [6, 14, 0],  head: [-4, -14, 0], armR: [18, 36, 12], armL: [-18, -22, -8] };
          this.sound?.playCharge('ring_pulse', 'w', 0.54 * am);
          this.effects.spawnFloatingRing(ringPos, moveYaw, fxMain, fxSec, { y: attH * 0.62, duration: 1.05 * am });
          if (anchors?.weaponTip) this.effects.spawnWandTipGlow(anchors.weaponTip, fxMain, fxSec, { duration: 0.85 * am, radius: 0.11 });
          if (anchors?.weaponTip && anchors?.weaponBase) {
            activeTrail = this.effects.startWeaponTrail(anchors.weaponTip, anchors.weaponBase, fxMain, { secondary: fxSec, maxPoints: 16 });
          }
          await runTween(0.52 * am, (t) => {
            applyBonePose(attacker, null, wind, easeOutCubic(t));
            activeTrail?.sample();
          });
          await runTween(0.1 * am, () => { activeTrail?.sample(); });
          this.sound?.playAttack('b', 'ring_pulse', 'w');
          await runTween(0.2 * am, (t) => {
            applyBonePose(attacker, wind, strikePose, t * t);
            activeTrail?.sample();
          });
          stopTrail(0.32 * am);
          const tipPos = getAnchorWorld(anchors?.weaponTip, tipFallback());
          this.effects.spawnBeam(tipPos, victimPos, fxMain, { secondary: fxSec, duration: 0.56 * am, startY: tipPos.y, endY: victimChest.y, radius: 0.09 });
          this.effects.spawnShockwave(ringPos, fxMain, { maxRadius: 2.35, duration: 0.68 * am, y: 0.14 });
          this.effects.spawnShockwave(victimPos, fxSec, { maxRadius: 1.65, duration: 0.56 * am, y: 0.1 });
          await runTween(0.18 * am, () => {});
        } else if (isDweller && hasBones) {
          // === THE DWELLER: blazing fiery staff-orb beam straight from the orb! ===
          const wind = { spine: [-6, -12, 0], chest: [-14, -22, 0], head: [8, 26, 0], armR: [-28, -20, -20], armL: [-18, -18, -10] };
          strikePose = { spine: [8, 12, 0], chest: [12, 22, 0], head: [-8, -26, 0], armR: [12, 54, 10], armL: [14, 16, -6] };
          holdPose   = { spine: [4, 6, 0],  chest: [6, 12, 0],  head: [-4, -14, 0], armR: [8, 46, 12], armL: [8, 10, -8] };
          this.sound?.playCharge('beacon_beam', 'b', 0.58 * am);
          if (anchors?.weaponTip) this.effects.spawnWandTipGlow(anchors.weaponTip, 0xff5a0a, 0xffe07a, { duration: 1.15 * am, radius: 0.17 });
          if (am >= 0.45) this.effects.spawnChargeAura(engagePos, 0xff5a0a, 0xffcf6b, { duration: 0.58 * am, height: attH * 0.78, arcane: true, showOrb: false });
          await runTween(0.56 * am, (t) => {
            applyBonePose(attacker, null, wind, easeOutCubic(t));
            attacker.position.y = easeOutCubic(t) * 0.16;
          });
          await runTween(0.1 * am, () => {});
          this.sound?.playAttack('q', 'beacon_beam', 'b');
          await runTween(0.18 * am, (t) => {
            const e = t * t;
            applyBonePose(attacker, wind, strikePose, e);
            attacker.position.y = (1 - e) * 0.16;
          });
          const orbPos = getAnchorWorld(anchors?.weaponTip, tipFallback());
          this.effects.spawnBeam(orbPos, victimPos, 0xff5a0a, { secondary: 0xffe694, duration: 0.64 * am, startY: orbPos.y, endY: victimChest.y, radius: 0.12 });
          this.effects.spawnLightningBolt(orbPos, victimChest, 0xffcf6b, 0xff4500, { duration: 0.48 * am, segments: 9, jitter: 0.18, radius: 0.036 });
          await runTween(0.2 * am, () => {});
        } else if (isHagrid && hasBones) {
          // === HAGRID: warm lantern glow in left hand + pink umbrella spark slam in right! ===
          const wind = { spine: [-6, -12, 0], chest: [-12, -24, 0], head: [8, 28, 0], armR: [-52, -24, -30], armL: [-28, -22, 6] };
          strikePose = { spine: [12, 14, 0], chest: [16, 28, 0], head: [-10, -32, 0], armR: [42, 48, 18], armL: [10, 12, -10] };
          holdPose   = { spine: [5, 6, 0],   chest: [6, 12, 0],  head: [-4, -14, 0], armR: [24, 34, 14], armL: [0, 0, -10] };
          this.sound?.playCharge('griffin_dive', 'w', 0.52 * am);
          if (anchors?.offhandTip) this.effects.spawnWandTipGlow(anchors.offhandTip, 0xffb347, 0xfff0b8, { duration: 1.0 * am, radius: 0.15 });
          if (anchors?.weaponTip && anchors?.weaponBase) {
            activeTrail = this.effects.startWeaponTrail(anchors.weaponTip, anchors.weaponBase, fxMain, { secondary: fxSec, maxPoints: 16 });
          }
          await runTween(0.5 * am, (t) => {
            applyBonePose(attacker, null, wind, easeOutCubic(t));
            activeTrail?.sample();
          });
          await runTween(0.1 * am, () => { activeTrail?.sample(); });
          this.sound?.playAttack('r', 'sword_slam', 'w');
          await runTween(0.22 * am, (t) => {
            const e = t * t;
            applyBonePose(attacker, wind, strikePose, e);
            attacker.position.lerpVectors(engagePos, toPos, e * 0.22);
            activeTrail?.sample();
          });
          stopTrail(0.32 * am);
          const umbPos = getAnchorWorld(anchors?.weaponTip, victimPos);
          this.effects.spawnShockwave(victimPos, fxMain, { maxRadius: 2.1, duration: 0.62 * am, y: 0.1 });
          this.effects.spawnShockwave(victimPos, fxSec, { maxRadius: 1.4, duration: 0.48 * am, y: 0.16 });
          this.effects.spawnDustPuff(victimPos, 0xd8cfbe, { count: 8, scale: 0.17, duration: 0.56 });
          this.effects.spawnLightningBolt(umbPos, victimChest, fxMain, fxSec, { duration: 0.34 * am, segments: 7, jitter: 0.16, radius: 0.032 });
        } else if (isDualClaw && hasBones) {
          // === DEMENTOR: rises eerily, draws icy wisps inward, lunges both clawed arms! ===
          const wind = { spine: [-10, 0, 0], chest: [-16, 0, 0], head: [12, 0, 0], armR: [-38, -24, -18], armL: [-38, 24, 18] };
          strikePose = { spine: [14, 0, 0], chest: [22, 0, 0], head: [-12, 0, 0], armR: [44, 34, 8], armL: [44, -34, -8] };
          holdPose   = { spine: [6, 0, 0],  chest: [8, 0, 0],  armR: [22, 18, 6], armL: [22, -18, -6] };
          this.sound?.playCharge('beam_cast', 'b', 0.56 * am);
          if (am >= 0.45) this.effects.spawnChargeAura(engagePos, 0x6ba89e, 0xd8fff6, { duration: 0.56 * am, height: attH * 0.65, arcane: true });
          let tick = -1;
          await runTween(0.54 * am, (t) => {
            const e = easeOutCubic(t);
            applyBonePose(attacker, null, wind, e);
            attacker.position.y = e * 0.36;
            const b = Math.floor(t * 5);
            if (b !== tick) {
              tick = b;
              this.effects.spawnMagicWisp(victimPos.clone().lerp(engagePos, t), 0x8ad8c8, { y: 0.55, size: 0.09, duration: 0.5 });
            }
          });
          await runTween(0.08 * am, () => {});
          this.sound?.playAttack('p', 'dual_slash', 'b');
          await runTween(0.2 * am, (t) => {
            const e = t * t;
            applyBonePose(attacker, wind, strikePose, e);
            attacker.position.lerpVectors(engagePos, toPos, e * 0.24);
            attacker.position.y = 0.36 * (1 - e * 0.7);
          });
          this.effects.spawnSlashArc(victimPos, moveYaw, 0x2ee59d, { secondary: 0xc8fff0, radius: 1.05, y: vicH * 0.56, tilt: 0.42, duration: 0.4 * am });
          this.effects.spawnSlashArc(victimPos, moveYaw, 0x8ad8c8, { secondary: 0xffffff, radius: 1.0, y: vicH * 0.56, tilt: -0.42, reverse: true, duration: 0.4 * am });
        } else {
          // === TOWERS, MOUNTED KNIGHTS, SAURON FRONT-MACE, & FREE-BLADE MELEE ===
          const sgn = isLeftWeapon ? -1 : 1;
          const wArm = isLeftWeapon ? 'armL' : 'armR';
          const oArm = isLeftWeapon ? 'armR' : 'armL';
          let windPose = {};

          if (isTower) {
            windPose   = { spine: [-2, -8, 0], chest: [-5, -14, 0] };
            strikePose = { spine: [3, 10, 0],  chest: [7, 16, 0] };
            holdPose   = { spine: [1, 4, 0],   chest: [3, 6, 0] };
          } else if (isMounted) {
            windPose   = { mount: [-24, 0, 0], chest: [-8, -20 * sgn, 0], head: [6, 18 * sgn, 0], [wArm]: [-42, -16 * sgn, -16 * sgn], [oArm]: [10, 12 * sgn, 0] };
            strikePose = { mount: [8, 0, 0],   chest: [14, 24 * sgn, 0],  head: [-10, -22 * sgn, 0], [wArm]: [46, 32 * sgn, 12 * sgn], [oArm]: [-12, -10 * sgn, 0] };
            holdPose   = { mount: [-2, 0, 0],  chest: [5, 10 * sgn, 0],   head: [-4, -10 * sgn, 0], [wArm]: [20, 16 * sgn, 8 * sgn] };
          } else if (isFrontWeapon) {
            // Sauron massive two-handed mace slam
            windPose   = { spine: [-8, -16, 0], chest: [-14, -36, 0], head: [10, 40, 0], armR: [-32, -14, 0], armL: [10, 16, 0] };
            strikePose = { spine: [12, 18, 0],  chest: [16, 42, 0],   head: [-12, -44, 0], armR: [38, 22, 0], armL: [-14, -14, 0] };
            holdPose   = { spine: [4, 6, 0],    chest: [6, 16, 0],    head: [-4, -16, 0], armR: [16, 10, 0], armL: [-6, -6, 0] };
          } else if (style === 'spear_thrust' || style === 'spear_sweep') {
            windPose   = { spine: [-6, -14, 0], chest: [-8, -28, 0], head: [6, 32, 0], armR: [-36, -24, -18], armL: [-16, -20, 10] };
            strikePose = { spine: [10, 14, 0],  chest: [14, 26, 0],  head: [-10, -30, 0], armR: [32, 54, 16], armL: [14, 14, 8] };
            holdPose   = { spine: [4, 6, 0],    chest: [6, 12, 0],   head: [-4, -12, 0], armR: [18, 36, 12], armL: [6, 6, 8] };
          } else if (style === 'dual_slash') {
            // Hogwarts Armor free steel broadsword — high overhead raise into sweeping X-cut!
            windPose   = { spine: [-6, -14, 0], chest: [-12, -26, 0], head: [8, 34, 0], armR: [-52, -20, -32], armL: [-14, -18, 12] };
            strikePose = { spine: [10, 16, 0],  chest: [14, 30, 0],   head: [-10, -36, 0], armR: [40, 56, 20], armL: [12, 16, 10] };
            holdPose   = { spine: [4, 6, 0],    chest: [6, 14, 0],    head: [-4, -14, 0], armR: [20, 28, 12], armL: [4, 6, 8] };
          } else {
            // Free-hand sword / cleaver / frying pan (mirrors cleanly via sgn for left-hand weapons like Sam!)
            windPose   = { spine: [-6, -14 * sgn, 0], chest: [-12, -26 * sgn, 0], head: [10, 34 * sgn, 0], [wArm]: [-46, -20 * sgn, -28 * sgn], [oArm]: [-10, 16 * sgn, -8 * sgn] };
            strikePose = { spine: [10, 16 * sgn, 0],  chest: [14, 32 * sgn, 0],   head: [-10, -36 * sgn, 0], [wArm]: [38, 56 * sgn, 18 * sgn], [oArm]: [-14, -14 * sgn, -10 * sgn] };
            holdPose   = { spine: [4, 6 * sgn, 0],    chest: [6, 14 * sgn, 0],    head: [-4, -14 * sgn, 0], [wArm]: [18, 32 * sgn, 12 * sgn], [oArm]: [-6, -6 * sgn, -8 * sgn] };
          }

          const isArcaneCharge = isRanged || isAzkaban || isRonKnight || ['starlight_spin', 'mace_slam'].includes(style);
          const windDur = (isRanged || style === 'mace_slam' ? 0.56 : 0.48) * am;

          this.sound?.playCharge(style, move.color, windDur);
          if (anchors?.weaponTip && (isRonKnight || isTower || isAzkaban || ['lotr_w_knight', 'lotr_b_knight', 'lotr_b_queen', 'lotr_b_king'].includes(arch) || style === 'lava_fissure' || style === 'starlight_spin')) {
            this.effects.spawnWandTipGlow(anchors.weaponTip, fxMain, fxSec, { duration: (windDur + 0.55 * am), radius: isTower ? 0.18 : 0.12 });
          }
          if (!isTower && !isFrontWeapon && anchors?.weaponTip && anchors?.weaponBase) {
            activeTrail = this.effects.startWeaponTrail(anchors.weaponTip, anchors.weaponBase, fxMain, { secondary: fxSec, maxPoints: 18 });
          }
          if (am >= 0.45) {
            this.effects.spawnChargeAura(engagePos, fxMain, fxSec, {
              duration: windDur * 1.05,
              height: isTower ? attH * 0.98 : attH * 0.72,
              arcane: isArcaneCharge,
            });
          }
          await runTween(windDur, (t) => {
            const e = easeOutCubic(t);
            if (hasBones) {
              applyBonePose(attacker, null, windPose, e);
              if (isMounted) attacker.position.y = e * 0.24;
            } else {
              if (rig.weapon && wBase) {
                rig.weapon.rotation.x = wBase.x - e * 1.25;
                rig.weapon.rotation.z = wBase.z + e * 0.35;
              }
              if (rig.weaponL && wlBase) rig.weaponL.rotation.x = wlBase.x - e * 0.95;
              rig.body.rotation.x = isMounted ? -e * 0.34 : -e * 0.14;
              if (isMounted) attacker.position.y = e * 0.25;
            }
            activeTrail?.sample();
          });

          await runTween(0.1 * am, () => { activeTrail?.sample(); });

          const isDoubleHit = style === 'dual_slash' && am >= 0.45;
          const isSpinSlash = style === 'starlight_spin';
          const strikeDur = (isDoubleHit ? 0.17 : isSpinSlash ? 0.28 : 0.22) * am;

          if (isDoubleHit) {
            // Hit 1: right-to-left broadsword slash with live ribbon trail
            this.sound?.playAttack(move.piece, 'spear_thrust', move.color);
            await runTween(strikeDur, (t) => {
              const e = t * t;
              if (hasBones) applyBonePose(attacker, windPose, strikePose, e);
              attacker.position.lerpVectors(engagePos, toPos, e * 0.18);
              activeTrail?.sample();
            });
            this.effects.spawnSlashArc(victimPos, moveYaw, fxMain, { secondary: fxSec, radius: 1.0, y: vicH * 0.56, tilt: 0.48, duration: 0.36 * am });
            this.effects.spawnImpactFlash(victimPos, fxMain, fxSec, { y: vicH * 0.56, radius: 0.4, duration: 0.24 * am });
            this.sound?.playHit(pieceSpec.damageType, move.color);
            this._shake = Math.max(this._shake, 0.06);

            // Counter-coil while victim flinches
            const wind2 = { spine: [-4, 18, 0], chest: [-8, 34, 0], head: [6, -34, 0], armR: [18, 60, 12], armL: [-18, -22, 8] };
            const strike2 = { spine: [8, -14, 0], chest: [12, -26, 0], head: [-8, 28, 0], armR: [16, -24, -14], armL: [14, 14, 12] };
            await runTween(0.16 * am, (t) => {
              const e = easeOutCubic(t);
              if (hasBones) applyBonePose(attacker, strikePose, wind2, e);
              applyBonePose(victim, vGuardPose, { chest: [-18, -22, 0], head: [-12, 18, 0] }, Math.sin(t * Math.PI));
              activeTrail?.sample();
            });

            // Hit 2: backhand left-to-right broadsword cross-slash (glowing X!)
            this.sound?.playAttack(move.piece, 'spear_thrust', move.color);
            await runTween(strikeDur, (t) => {
              const e = t * t;
              if (hasBones) applyBonePose(attacker, wind2, strike2, e);
              attacker.position.lerpVectors(engagePos, toPos, 0.18 + e * 0.1);
              activeTrail?.sample();
            });
            this.effects.spawnSlashArc(victimPos, moveYaw, fxSec, { secondary: fxMain, radius: 1.08, y: vicH * 0.56, tilt: -0.48, reverse: true, duration: 0.42 * am });
            stopTrail(0.32 * am);
            strikePose = strike2;
          } else {
            this.sound?.playAttack(move.piece, style, move.color);
            await runTween(strikeDur, (t) => {
              const e = t * t;
              if (hasBones) {
                applyBonePose(attacker, windPose, strikePose, e);
                if (!isRanged && !isTower) {
                  attacker.position.lerpVectors(engagePos, toPos, e * (isMounted ? 0.3 : 0.2));
                  attacker.position.y = isMounted ? (1 - e) * 0.24 + Math.sin(t * Math.PI) * 0.22 : 0;
                }
              } else {
                if (rig.weapon && wBase) rig.weapon.rotation.x = wBase.x - 1.25 + e * 2.45;
                if (rig.weaponL && wlBase) rig.weaponL.rotation.x = wlBase.x - 0.95 + e * 1.95;
                rig.body.rotation.x = -0.14 + e * 0.38;
                attacker.position.y = (1 - e) * (isMounted ? 0.25 : 0);
              }
              activeTrail?.sample();
            });
            stopTrail(0.32 * am);

            const tipPos = getAnchorWorld(anchors?.weaponTip, tipFallback());
            if (isAzkaban) {
              // Azkaban tower blasts twin crackling emerald lightning bolts from its top spire!
              this.effects.spawnLightningBolt(tipPos, victimChest, fxMain, fxSec, { duration: 0.62 * am, segments: 11, jitter: 0.22, radius: 0.055 });
              this.effects.spawnLightningBolt(tipPos, victimChest.clone().add(new THREE.Vector3(0, 0.16, 0)), fxSec, fxMain, { duration: 0.54 * am, segments: 9, jitter: 0.26, radius: 0.038 });
              await runTween(0.18 * am, () => {});
            } else if (isRonKnight) {
              // Ron flicks wand aloft while Buckbeak swoops and claws!
              this.sound?.playWandFlick('w');
              this.effects.spawnLightningBolt(tipPos, victimChest, 0xff5a36, 0xffe89e, { duration: 0.48 * am, segments: 9, jitter: 0.16, radius: 0.038 });
              this.effects.spawnSlashArc(victimPos, moveYaw, fxMain, { secondary: fxSec, radius: 1.28, y: vicH * 0.56, tilt: 0.38, duration: 0.44 * am });
            } else if (style === 'lava_fissure') {
              this.effects.spawnFissure(engagePos, victimPos, fxMain, fxSec, { duration: 0.72 * am });
              await runTween(0.22 * am, () => {});
            } else if (isRanged || isTower) {
              this.effects.spawnBeam(tipPos, victimPos, fxMain, {
                secondary: fxSec,
                duration: 0.64 * am,
                startY: tipPos.y,
                endY: victimChest.y,
                radius: style === 'beacon_beam' ? 0.14 : 0.11,
              });
              await runTween(0.16 * am, () => {});
            } else if (isSpinSlash) {
              this.effects.spawnSlashArc(victimPos, moveYaw, fxMain, { secondary: fxSec, radius: 1.24, y: vicH * 0.52, tilt: 0.22, duration: 0.46 * am });
              this.effects.spawnSlashArc(victimPos, moveYaw, fxSec, { secondary: fxMain, radius: 1.04, y: vicH * 0.72, tilt: -0.35, reverse: true, duration: 0.42 * am });
              this.effects.spawnSlashArc(victimPos, moveYaw, fxMain, { secondary: fxSec, radius: 1.12, y: vicH * 0.36, tilt: 0.48, duration: 0.4 * am });
            } else if (['horse_cleave', 'spear_sweep', 'cleaver_chop', 'spear_thrust', 'warg_pounce'].includes(style)) {
              this.effects.spawnSlashArc(victimPos, moveYaw, fxMain, {
                secondary: fxSec,
                radius: isMounted ? 1.25 : 1.08,
                y: vicH * 0.58,
                tilt: style === 'spear_thrust' ? 0.08 : style === 'cleaver_chop' ? 0.68 : 0.42,
                duration: 0.44 * am,
              });
            } else {
              // Sauron massive dark-ember mace slam — triple shockwave & heavy shake!
              this.effects.spawnShockwave(victimPos, fxMain, { maxRadius: 2.35, duration: 0.68 * am, y: 0.08 });
              this.effects.spawnShockwave(victimPos, fxSec, { maxRadius: 1.65, duration: 0.54 * am, y: 0.14 });
              this.effects.spawnShockwave(victimPos, fxMain, { maxRadius: 1.05, duration: 0.42 * am, y: 0.2 });
              this.effects.spawnDustPuff(victimPos, 0x4c433e, { count: 9, scale: 0.18, duration: 0.6 });
              this._shake = Math.max(this._shake, 0.22);
            }
          }
        }

        // Impact flash & hitstop sound
        const vicFac = this.theme.factions[victim.userData.color];
        const matrixRow = this.theme.destructionMatrix[pieceSpec.damageType] || this.theme.destructionMatrix.slash || {};
        const recipe = matrixRow[victim.userData.type] || 'fan_burst';

        this.effects.spawnImpactFlash(victimPos, fxMain, fxSec, {
          y: vicH * 0.56,
          radius: ['sovereign', 'shockwave', 'crush'].includes(pieceSpec.damageType) ? 0.72 : 0.52,
          duration: 0.36 * am,
        });
        this.sound?.playHit(pieceSpec.damageType, move.color);
        this._shake = Math.max(this._shake, victim.userData.type === 'p' ? 0.09 : 0.18);

        // Beat 4: Dramatic victim pre-shatter reaction (so the player clearly reads the blow!)
        const isMagicReact = ['levitate_pop', 'spiral_dust', 'implode'].includes(recipe);
        const isCrushReact = ['flatten_pop', 'domino_shatter', 'shatter_base'].includes(recipe);
        const isSlashReact = ['clean_slide', 'split_waist', 'cleave_open', 'split_three'].includes(recipe);
        if (isSlashReact && am >= 0.45) {
          this.effects.spawnCutLine(victimPos, moveYaw + Math.PI * 0.5, fxSec, { y: vicH * 0.56, tilt: 0.38, duration: 0.44 * am });
        }
        const reactDur = (isMagicReact ? 0.42 : 0.32) * am;
        const vHolder = victim.userData.statueHolder;
        const vBaseScale = victim.userData.baseScale || 1.0;
        const vHitPose = { spine: [-10, 0, 0], chest: [-26, 12, 0], head: [-20, -14, 0], armR: [-30, -28, 0], armL: [-30, 28, 0] };

        const vTurnedYaw = victim.rotation.y;
        await runTween(reactDur, (t) => {
          const e = easeOutCubic(t);
          const jitter = Math.sin(t * 58) * (1 - t * 0.3) * 0.045;
          if (hasBones) applyBonePose(attacker, strikePose, holdPose, e * 0.65);

          if (isMagicReact) {
            victim.position.set(victimPos.x + jitter, e * 0.52, victimPos.z + jitter);
            victim.rotation.y = vTurnedYaw + t * Math.PI * 1.4;
            if (vHolder && recipe === 'implode') vHolder.scale.setScalar(vBaseScale * (1 - e * 0.28));
            applyBonePose(victim, vGuardPose, vHitPose, e);
          } else if (isCrushReact) {
            victim.position.set(victimPos.x + jitter * 1.4, 0, victimPos.z + jitter * 1.4);
            if (vHolder) vHolder.scale.set(vBaseScale * (1 + e * 0.26), vBaseScale * (1 - e * 0.36), vBaseScale * (1 + e * 0.26));
          } else if (isSlashReact) {
            const slip = t > 0.6 ? (t - 0.6) / 0.4 : 0;
            victim.position.set(victimPos.x + jitter, 0, victimPos.z + jitter);
            applyBonePose(victim, vGuardPose, { chest: [8, 22 * slip, 0], head: [-14, -18 * slip, 0] }, e);
          } else {
            victim.position.copy(victimPos).addScaledVector(unitDir, e * 0.22);
            victim.position.x += jitter;
            applyBonePose(victim, vGuardPose, vHitPose, e);
            if (!victim.userData.rig?.bones) victim.userData.rig.body.rotation.x = -e * 0.32;
          }
        });

        // Shatter victim into weighted 3D debris!
        const shatterPos = victim.position.clone().setY(isMagicReact ? 0.35 : 0);
        this._shake = Math.max(this._shake, victim.userData.type === 'p' ? 0.1 : 0.22);
        this.sound?.playDestruction(pieceSpec.damageType, victim.userData.type, move.color, victim.userData.color);
        this.effects.spawnDestruction(shatterPos, unitDir, {
          recipe,
          victimType: victim.userData.type,
          debrisColor: vicFac.palette.debris,
          metalColor: vicFac.palette.metal,
          vfxColor: fxMain,
          vfxSecondary: fxSec,
          speedScale: Math.max(0.5, am),
        });

        this.scene.remove(victim);
        disposePieceInstance(victim);
        this.pieces.delete(capturedSq);

        // Beat 5: Linger to watch debris tumble & smoothly recover attacker pose (back to relaxed idle tuck!)
        const curAttPos = attacker.position.clone();
        await runTween(0.42 * am, (t) => {
          if (hasBones) applyBonePose(attacker, holdPose, null, easeInOutCubic(Math.max(0, (t - 0.3) / 0.7)));
        });
        resetPiecePose(attacker);

        // Step cleanly into destination square
        await runTween(0.32 * cfg.moveMult, (t) => {
          attacker.position.lerpVectors(curAttPos, toPos, easeInOutCubic(t));
        });
      } finally {
        stopTrail(0.12);
      }
    } else {
      await moveSegment(fromPos, toPos);
      if (camPromise) await camPromise;
    }

    // Update map entry for moved piece
    this.pieces.delete(move.from);
    this.pieces.set(move.to, attacker);
    attacker.position.copy(toPos);

    // 3. Castling rook slide (check flags so O-O+/O-O-O+/O-O#/O-O-O# are handled too!)
    const isKingsideCastle = typeof move.flags === 'string'
      ? move.flags.includes('k')
      : /^O-O(?:[+#]|$)/.test(move.san || '');
    const isQueensideCastle = typeof move.flags === 'string'
      ? move.flags.includes('q')
      : /^O-O-O(?:[+#]|$)/.test(move.san || '');
    if (isKingsideCastle || isQueensideCastle) {
      const rank = move.color === 'w' ? '1' : '8';
      const rFrom = (isKingsideCastle ? 'h' : 'a') + rank;
      const rTo = (isKingsideCastle ? 'f' : 'd') + rank;
      const rook = this.pieces.get(rFrom);
      if (rook) {
        this.sound?.playCastle(move.color);
        const rp0 = squareToWorld(rFrom, 0);
        const rp1 = squareToWorld(rTo, 0);
        await runTween(0.45 * cfg.moveMult, (t) => {
          rook.position.lerpVectors(rp0, rp1, easeInOutCubic(t));
          rook.position.y = Math.sin(t * Math.PI) * 0.72;
        });
        rook.position.copy(rp1);
        this.pieces.delete(rFrom);
        this.pieces.set(rTo, rook);
      }
    }

    // 4. Promotion pillar & statue swap
    if (move.promotion) {
      this.sound?.playPromotion(move.color);
      this.effects.spawnPromotionPillar(toPos, attFac.vfxColor, 0.8 * Math.max(0.5, cfg.attackMult));
      await runTween(0.28 * Math.max(0.4, cfg.attackMult), (t) => {
        attacker.scale.setScalar(1 - t * 0.65);
      });
      this.scene.remove(attacker);
      disposePieceInstance(attacker);
      const promoted = createPieceMesh(this.theme, move.color, move.promotion, this.nextPieceId++, this.pieceStyle, this.resolvedQuality === 'low');
      promoted.position.copy(toPos);
      promoted.scale.setScalar(0.35);
      this.scene.add(promoted);
      this.pieces.set(move.to, promoted);
      await runTween(0.34 * Math.max(0.4, cfg.attackMult), (t) => {
        promoted.scale.setScalar(0.35 + easeOutCubic(t) * 0.65);
      });
      promoted.scale.setScalar(1);
    } else {
      // Return to calm forward facing orientation
      const curYaw = attacker.rotation.y;
      await runTween(0.18 * cfg.moveMult, (t) => {
        attacker.rotation.y = curYaw + shortestAngleDelta(curYaw, restYaw) * easeOutCubic(t);
      });
      attacker.rotation.y = restYaw;
      resetPiecePose(attacker);
    }

    // 5. Checkmate royal surrender animation on enemy king!
    if (isCheckmate) {
      const enemyColor = move.color === 'w' ? 'b' : 'w';
      for (const p of this.pieces.values()) {
        if (p.userData.color === enemyColor && p.userData.type === 'k') {
          this.effects.spawnShockwave(p.position, attFac.vfxColor, { maxRadius: 2.2, duration: 0.9 });
          await runTween(0.85, (t) => {
            const e = easeInOutCubic(t);
            p.userData.rig.body.rotation.x = e * 0.72;
            p.userData.rig.body.position.y = -e * 0.22;
            if (p.userData.rig.crown) {
              p.userData.rig.crown.position.y = 0.12 - e * 0.12;
              p.userData.rig.crown.rotation.z = e * 0.9;
            }
          });
          break;
        }
      }
    } else if (isCheck) {
      this.sound?.playCheck(move.color);
    }

    } finally {
      // 6. Always glide camera smoothly back to its exact pre-attack pose unless checkmate or user reset
      if (savedCam && !this._disposed && !isCheckmate && !this._cameraResetRequested && (this._boardGen || 0) === boardGen) {
        await runTween(0.28, () => {});
        if (!this._disposed && !this._cameraResetRequested && (this._boardGen || 0) === boardGen) {
          await this._swoopCameraTo(savedCam.pos, savedCam.target, 0.78);
        }
      }
      this._inCinematicSwoop = false;
      if (this.controls) {
        this.controls.enabled = true;
        this.controls.update();
      }
    }
  }

  _getSquareFromEvent(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    // Fast AABB picking against each piece's bounding volume (avoids CPU skinning 180k+ triangles on pointermove!)
    let bestSq = null;
    let bestDistSq = Infinity;
    const camPos = this.camera.position;
    for (const [sq, mesh] of this.pieces.entries()) {
      const h = (PIECE_HEIGHTS[mesh.userData.type] || 1.0) * 0.85;
      const half = mesh.userData.type === 'p' ? 0.28 : 0.34;
      const p = mesh.position;
      this._pickBox.min.set(p.x - half, p.y, p.z - half);
      this._pickBox.max.set(p.x + half, p.y + h, p.z + half);
      if (this.raycaster.ray.intersectBox(this._pickBox, this._pickHit)) {
        const dSq = camPos.distanceToSquared(this._pickHit);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSq = sq;
        }
      }
    }
    if (bestSq) return bestSq;

    // Fallback to exact board plane y = 0
    const pt = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.boardPlane, pt)) {
      return worldToSquare(pt.x, pt.z);
    }
    return null;
  }

  _bindEvents() {
    const el = this.renderer.domElement;

    this._onPointerDown = (e) => {
      if (e.button !== 0) return;
      this._pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    this._onPointerUp = (e) => {
      if (!this._pointerDownPos || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
      this._pointerDownPos = null;
      if (moved > 7) return; // was an orbit drag, not a click
      const sq = this._getSquareFromEvent(e);
      if (sq && this.onSquareClick) this.onSquareClick(sq);
    };

    this._onPointerMove = (e) => {
      const sq = this._getSquareFromEvent(e);
      if (sq !== this.hoveredSquare) {
        this.hoveredSquare = sq;
        el.style.cursor = sq && (this.pieces.has(sq) || this.legalTargets.has(sq)) ? 'pointer' : 'grab';
        this.refreshHighlights();
        if (this.onHoverPiece) {
          const p = sq ? this.pieces.get(sq) : null;
          this.onHoverPiece(p ? { square: sq, color: p.userData.color, type: p.userData.type } : null);
        }
      }
    };

    this._lastIsPortrait = this._getViewportAspect() < 1;
    this._onResize = () => {
      if (this._disposed) return;
      const w = Math.max(1, this.container.clientWidth);
      const h = Math.max(1, this.container.clientHeight);
      const isPortrait = w / h < 1;
      this._applyResponsiveCamera();
      this.renderer.setSize(w, h);
      if (isPortrait !== this._lastIsPortrait) {
        this._lastIsPortrait = isPortrait;
        this.setOrientation(this.playerColor, false);
      }
    };

    el.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointerup', this._onPointerUp);
    el.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('resize', this._onResize);
  }

  _updateGlyphOverlay() {
    if (!this.glyphLayer) return;
    if (this.visualAid === 'immersive') {
      if (this.glyphLayer.childElementCount > 0) this.glyphLayer.innerHTML = '';
      return;
    }

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const showAll = this.visualAid === 'high';
    const visible = [];

    for (const [sq, mesh] of this.pieces.entries()) {
      if (!showAll && sq !== this.hoveredSquare && sq !== this.selectedSquare) continue;
      const world = new THREE.Vector3(mesh.position.x, 0.25, mesh.position.z);
      world.project(this.camera);
      if (world.z > 1) continue;
      const sx = (world.x * 0.5 + 0.5) * w;
      const sy = (-world.y * 0.5 + 0.5) * h;
      visible.push({ sq, sx, sy, color: mesh.userData.color, type: mesh.userData.type });
    }

    // Reuse DOM nodes for smooth rendering
    while (this.glyphLayer.childElementCount > visible.length) {
      this.glyphLayer.lastElementChild.remove();
    }
    while (this.glyphLayer.childElementCount < visible.length) {
      const span = document.createElement('span');
      span.className = 'piece-glyph-badge';
      this.glyphLayer.appendChild(span);
    }
    visible.forEach((v, i) => {
      const el = this.glyphLayer.children[i];
      el.textContent = PIECE_GLYPHS[v.color][v.type];
      el.dataset.color = v.color;
      el.style.transform = `translate(${v.sx}px, ${v.sy}px) translate(-50%, -50%)`;
    });
  }

  _animate() {
    if (this._disposed) return;
    requestAnimationFrame(() => this._animate());
    if (document.hidden) {
      this._lastFrameMs = 0;
      return;
    }

    const nowMs = performance.now();
    // Adaptive fallback in 'auto' mode: if frames stay slower than ~15 FPS for 20 consecutive frames, switch to Low
    if (this._lastFrameMs > 0 && this.qualityMode === 'auto' && this.resolvedQuality === 'high' && !this._autoDemotedLow) {
      const frameMs = nowMs - this._lastFrameMs;
      if (frameMs > 65 && frameMs < 250) {
        this._slowFrameStreak++;
        if (this._slowFrameStreak >= 20) {
          this._autoDemotedLow = true;
          this.setQuality('auto');
        }
      } else if (frameMs <= 50) {
        this._slowFrameStreak = 0;
      }
    }
    this._lastFrameMs = nowMs;

    // Gentle FPS cap in Low mode (~30 FPS idle, ~4 FPS briefly while AI worker thinks so it gets CPU)
    const minFrameMs = this._aiThinking ? 250 : 32;
    if (this.resolvedQuality === 'low' && nowMs - this._lastRenderMs < minFrameMs) {
      return;
    }
    this._lastRenderMs = nowMs;

    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;

    if (this.env) {
      this.env.update(time, dt, { advantage: this.advantage, inCheck: Boolean(this.checkSquare) });
    }

    // Subtle idle life for beacons and selected piece
    for (const [sq, mesh] of this.pieces.entries()) {
      const rig = mesh.userData.rig;
      if (rig?.beacon) {
        const f = 0.92 + Math.sin(time * 6.5 + mesh.userData.phase) * 0.1;
        rig.beacon.scale.set(0.85 * f, 1.45 * f, 0.85 * f);
      }
      if (sq === this.selectedSquare) {
        mesh.position.y = Math.sin(time * 4.5) * 0.045 + 0.05;
      } else if (mesh.position.y > 0.001 && !this._isBusy) {
        mesh.position.y *= 0.8;
      }
    }

    this.effects.update(time, dt);
    if (!this._cameraAnimCancel) {
      this.controls.update();
    }

    // Micro impact shake
    if (this._shake > 0.002) {
      const ox = (Math.random() - 0.5) * this._shake;
      const oy = (Math.random() - 0.5) * this._shake;
      this.camera.position.x += ox;
      this.camera.position.y += oy;
      this.renderer.render(this.scene, this.camera);
      this.camera.position.x -= ox;
      this.camera.position.y -= oy;
      this._shake *= Math.pow(0.015, dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this._updateGlyphOverlay();
  }
}
