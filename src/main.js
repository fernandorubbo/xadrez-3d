import { Chess } from 'chess.js';
import pkg from '../package.json';
import {
  DEFAULT_THEME_ID,
  PIECE_GLYPHS,
  PIECE_NAMES_PT,
  PIECE_ORDER,
  PIECE_VALUES,
  THEMES,
  resolveTheme,
} from './themes/index.js';
import { ChessScene } from './scene/chessScene.js';
import { SoundEngine } from './audio/soundEngine.js';
import { AIClient, DIFFICULTY_LEVELS } from './engine/aiClient.js';
import { detectOpening } from './engine/openings.js';
import { evaluatePlayerBlunder, explainMove } from './engine/coach.js';
import { LESSONS } from './engine/lessons.js';
import {
  createEmptyStats,
  detectDeviceLabel,
  generateStatsTips,
  getDerivedMetrics,
  recordGame,
  sanitizeDeviceLabel,
  sanitizeStats,
} from './engine/stats.js';
import { CloudSync, mergeCloudState } from './engine/cloudSync.js';

function escHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatDurationPt(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

const STORAGE_KEY = 'xadrez3d.prefs.v2';
const LEGACY_STORAGE_KEY = 'xadrez3d.prefs.v1';
const HAS_LOCAL_PREFS_API = typeof location !== 'undefined'
  && location.hostname === '127.0.0.1'
  && location.port === '4173';

function sanitizeSavedGame(rawSaved) {
  if (!rawSaved || typeof rawSaved !== 'object') return null;
  if (typeof rawSaved.pgn !== 'string' || rawSaved.pgn.trim().length === 0 || rawSaved.pgn.length > 32768) return null;
  if (!['ai-w', 'ai-b', 'pvp'].includes(rawSaved.gameMode)) return null;
  const rawMs = rawSaved.matchStats && typeof rawSaved.matchStats === 'object' ? rawSaved.matchStats : null;
  const rev = Math.max(0, Math.floor(Number(rawSaved.rev) || 0));
  return {
    gameId: typeof rawSaved.gameId === 'string' && rawSaved.gameId.trim() ? rawSaved.gameId.trim().slice(0, 48) : null,
    rev,
    pgn: rawSaved.pgn,
    gameMode: rawSaved.gameMode,
    lastOpeningName: typeof rawSaved.lastOpeningName === 'string' ? rawSaved.lastOpeningName.slice(0, 120) : null,
    matchStats: rawMs ? {
      elapsedSec: Math.max(0, Math.floor(Number(rawMs.elapsedSec) || 0)),
      captures: Math.max(0, Math.floor(Number(rawMs.captures) || 0)),
      blunders: Math.max(0, Math.floor(Number(rawMs.blunders) || 0)),
      hintsUsed: Math.max(0, Math.floor(Number(rawMs.hintsUsed) || 0)),
      undosUsed: Math.max(0, Math.floor(Number(rawMs.undosUsed) || 0)),
    } : null,
  };
}

function sanitizeCameraPose(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.pos) || !Array.isArray(raw.target)) return null;
  if (raw.pos.length !== 3 || raw.target.length !== 3) return null;
  const pos = raw.pos.map((n) => Number(n));
  const target = raw.target.map((n) => Number(n));
  if (!pos.every(Number.isFinite) || !target.every(Number.isFinite)) return null;
  const dx = pos[0] - target[0];
  const dy = pos[1] - target[1];
  const dz = pos[2] - target[2];
  const dist = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(dist) || dist < 3.5 || dist > 30) return null;
  return {
    pos: [pos[0], Math.max(0.8, pos[1]), pos[2]],
    target: [Math.max(-5, Math.min(5, target[0])), Math.max(-1, Math.min(4, target[1])), Math.max(-5, Math.min(5, target[2]))],
  };
}

function sanitizeSavedCamera(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    landscape: sanitizeCameraPose(s.landscape),
    portrait: sanitizeCameraPose(s.portrait),
  };
}

function sanitizePrefs(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const clamp01 = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : def);
  const diff = Number.isInteger(s.difficulty) && s.difficulty >= 1 && s.difficulty <= DIFFICULTY_LEVELS.length ? s.difficulty : 2;
  const coachMode = ['on', 'manual', 'off'].includes(s.coachMode)
    ? s.coachMode
    : (s.coachWarnings === false ? 'off' : 'on');
  const savedGame = sanitizeSavedGame(s.savedGame);
  const savedGameUpdatedAt = Math.max(0, Math.floor(Number(s.savedGameUpdatedAt) || 0));
  return {
    themeId: typeof s.themeId === 'string' && s.themeId ? s.themeId : DEFAULT_THEME_ID,
    gameMode: ['ai-w', 'ai-b', 'pvp'].includes(s.gameMode) ? s.gameMode : 'ai-w',
    difficulty: diff,
    speedMode: ['cinematic', 'agile', 'fast'].includes(s.speedMode) ? s.speedMode : 'cinematic',
    visualAid: ['immersive', 'subtle', 'high'].includes(s.visualAid) ? s.visualAid : 'subtle',
    pieceStyle: ['3d', 'standee'].includes(s.pieceStyle) ? s.pieceStyle : '3d',
    qualityMode: ['auto', 'low', 'high'].includes(s.qualityMode) ? s.qualityMode : 'auto',
    showEnvironment: s.showEnvironment !== undefined ? Boolean(s.showEnvironment) : true,
    resolutionScale: ['auto', '1', '0.75', '0.55'].includes(String(s.resolutionScale)) ? String(s.resolutionScale) : 'auto',
    coachMode,
    coachWarnings: coachMode === 'on',
    savedGame,
    savedGameUpdatedAt,
    savedCamera: sanitizeSavedCamera(s.savedCamera),
    stats: sanitizeStats(s.stats),
    ownerUid: typeof s.ownerUid === 'string' && s.ownerUid.trim() ? s.ownerUid.trim().slice(0, 128) : null,
    ownerEmail: typeof s.ownerEmail === 'string' && s.ownerEmail.trim() ? s.ownerEmail.trim().slice(0, 160) : null,
    deviceLabel: sanitizeDeviceLabel(s.deviceLabel) || detectDeviceLabel(),
    muted: Boolean(s.muted),
    masterVol: clamp01(s.masterVol, 0.72),
    sfxVol: clamp01(s.sfxVol, 0.85),
    ambientVol: clamp01(s.ambientVol, 0.28),
    completedLessons: Array.isArray(s.completedLessons) ? s.completedLessons.filter((x) => typeof x === 'string') : [],
    themeOptions: s.themeOptions && typeof s.themeOptions === 'object' && !Array.isArray(s.themeOptions) ? s.themeOptions : {},
  };
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { data: JSON.parse(raw), fromStorage: true };
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      // Upgrade v1 users from 2.5D standee default to full 3D GLB characters
      delete parsed.pieceStyle;
      return { data: parsed, fromStorage: true };
    }
    return { data: {}, fromStorage: false };
  } catch {
    return { data: {}, fromStorage: false };
  }
}

let _diskSaveTimer = null;
let _pendingDiskPayload = null;
function flushDiskPrefs() {
  if (!HAS_LOCAL_PREFS_API || !_pendingDiskPayload) return;
  const payload = _pendingDiskPayload;
  _pendingDiskPayload = null;
  clearTimeout(_diskSaveTimer);
  _diskSaveTimer = null;
  fetch('./api/prefs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(() => {});
}
if (typeof window !== 'undefined' && HAS_LOCAL_PREFS_API) {
  window.addEventListener('pagehide', flushDiskPrefs);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushDiskPrefs();
  });
}
function savePrefs(prefs) {
  const payload = JSON.stringify(prefs);
  try {
    localStorage.setItem(STORAGE_KEY, payload);
  } catch {}
  if (HAS_LOCAL_PREFS_API) {
    // Also mirror settings & saved game to %LOCALAPPDATA%\Xadrez3D\config.json when launched via the Windows launcher
    _pendingDiskPayload = payload;
    clearTimeout(_diskSaveTimer);
    _diskSaveTimer = setTimeout(flushDiskPrefs, 180);
  }
}

class XadrezApp {
  constructor() {
    const loaded = loadPrefs();
    this.prefs = sanitizePrefs(loaded.data);
    this._hadLocalPrefs = loaded.fromStorage;

    this.theme = resolveTheme(this.prefs.themeId, this.prefs.themeOptions);
    this.chess = new Chess();
    this.uciHistory = [];
    this.selectedSquare = null;
    this.busy = false;
    this.aiThinking = false;
    this.lastOpeningName = null;
    this.activeLesson = null;
    this.lessonSolved = false;
    this.pendingPromo = null;
    this.galleryTab = 'w';
    this._gameToken = 0;
    this._gameRecorded = false;
    this._gameId = this._newGameId();
    this._gameRev = 0;
    this._maxSavedGameAt = this.prefs.savedGameUpdatedAt || 0;
    this.matchStats = this._newMatchStats();

    this.sound = new SoundEngine();
    this.sound.setProfile(this.theme.audioProfile);
    this.sound.setVolumes({
      muted: this.prefs.muted,
      master: this.prefs.masterVol,
      sfx: this.prefs.sfxVol,
      ambient: this.prefs.ambientVol,
    });

    this.ai = new AIClient();
    this._resyncAfter = false;
    this.cloud = new CloudSync({
      onStatusChange: () => this._renderSyncUI(),
      onSyncNeeded: (reason) => this._syncWithCloud(reason),
    });
    this._cacheDom();
    this._applyThemeCSS();

    this.scene = new ChessScene(this.dom.canvasContainer, this.dom.glyphLayer, {
      sound: this.sound,
      initialQuality: this.prefs.qualityMode,
      onSquareClick: (sq) => this.handleSquareClick(sq),
      onHoverPiece: (info) => this.handleHoverPiece(info),
      onQualityChange: () => { if (this.scene) this._renderSettingsUI(); },
      onCameraChange: (bucket, pose) => {
        if (bucket !== 'landscape' && bucket !== 'portrait') return;
        this.prefs.savedCamera = sanitizeSavedCamera({
          ...(this.prefs.savedCamera || {}),
          [bucket]: pose,
        });
        savePrefs(this.prefs);
      },
    });
    this.scene.setSavedCameras(this.prefs.savedCamera);
    this.scene.setSpeedMode(this.prefs.speedMode);
    this.scene.setVisualAid(this.prefs.visualAid);
    this.scene.setEnvironmentVisible(this.prefs.showEnvironment);
    this.scene.setPieceStyle(this.prefs.pieceStyle);
    this.scene.setResolutionScale(this.prefs.resolutionScale);
    this.scene.setQuality(this.prefs.qualityMode);

    this._bindUI();
    this._renderSettingsUI();
    this._renderThemesModal();
    this._renderGalleryModal();
    this._renderThemeOptionsUI();
    this._renderLessonsModal();

    this.scene.setTheme(this.theme, this.chess.board());
    if (!this._restoreSavedGame()) {
      this.startNewGame({ animateCamera: false, clearSaved: false });
    }

    // If launched via the Windows launcher and browser storage was cleared, restore from config.json on disk
    if (HAS_LOCAL_PREFS_API) {
      this._syncDiskPrefs();
    }

    // Quietly preload Firebase Auth + Firestore Lite on https:// so sign-in popup preserves the click gesture
    if (this.cloud.isAvailable()) {
      setTimeout(() => this.cloud.preload(), 1200);
    }

    // Unlock audio on first user interaction
    const unlockOnce = () => {
      this.sound.unlock();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce);
    window.addEventListener('keydown', unlockOnce);
  }

  async _syncDiskPrefs() {
    try {
      const resp = await fetch('./api/prefs', { cache: 'no-store' });
      if (!resp.ok) return;
      const disk = await resp.json();
      if (!disk || typeof disk !== 'object' || Object.keys(disk).length === 0) {
        if (this._hadLocalPrefs) savePrefs(this.prefs);
        return;
      }
      if (!this._hadLocalPrefs) {
        this.prefs = sanitizePrefs(disk);
        this._maxSavedGameAt = Math.max(this._maxSavedGameAt || 0, this.prefs.savedGameUpdatedAt || 0);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs)); } catch {}
        this.theme = resolveTheme(this.prefs.themeId, this.prefs.themeOptions);
        this.sound.setProfile(this.theme.audioProfile);
        this.sound.setVolumes({ muted: this.prefs.muted, master: this.prefs.masterVol, sfx: this.prefs.sfxVol, ambient: this.prefs.ambientVol });
        this.scene.setSavedCameras(this.prefs.savedCamera);
        this.scene.setSpeedMode(this.prefs.speedMode);
        this.scene.setVisualAid(this.prefs.visualAid);
        this.scene.setEnvironmentVisible(this.prefs.showEnvironment);
        this.scene.setPieceStyle(this.prefs.pieceStyle);
        this.scene.setResolutionScale(this.prefs.resolutionScale);
        this.scene.setQuality(this.prefs.qualityMode);
        this._applyThemeCSS();
        this.scene.setTheme(this.theme, this.chess.board());
        this.scene.setOrientation(this.playerColor, false);
        this._renderSettingsUI();
        this._renderThemesModal();
        this._renderGalleryModal();
        this._renderLessonsModal();
        if (this.chess.history().length === 0 && this.prefs.savedGame && this._restoreSavedGame()) {
          return;
        }
        if (this.chess.history().length === 0 && this.isVsAI && this.chess.turn() !== this.playerColor) {
          this._triggerAIMove();
        }
      }
    } catch {}
  }

  get playerColor() {
    if (this.activeLesson) return this.activeLesson.playerColor;
    if (this.prefs.gameMode === 'ai-b') return 'b';
    return 'w';
  }

  get isVsAI() {
    return !this.activeLesson && this.prefs.gameMode !== 'pvp';
  }

  _cacheDom() {
    const $ = (id) => document.getElementById(id);
    this.dom = {
      canvasContainer: $('canvas-container'),
      glyphLayer: $('glyph-layer'),
      btnThemes: $('btn-themes'),
      themePillImg: $('theme-pill-img'),
      themePillName: $('theme-pill-name'),
      themePillSub: $('theme-pill-sub'),
      statusPill: $('status-pill'),
      statusDot: $('status-dot'),
      statusText: $('status-text'),
      advantageBadge: $('advantage-badge'),
      capturedBar: $('captured-bar'),
      btnNew: $('btn-new'),
      btnUndo: $('btn-undo'),
      btnHint: $('btn-hint'),
      btnLearn: $('btn-learn'),
      btnStats: $('btn-stats'),
      btnGallery: $('btn-gallery'),
      btnMute: $('btn-mute'),
      iconSoundOn: $('icon-sound-on'),
      iconSoundOff: $('icon-sound-off'),
      btnSettings: $('btn-settings'),
      hoverPill: $('hover-pill'),
      hoverGlyph: $('hover-glyph'),
      hoverTitle: $('hover-title'),
      hoverSub: $('hover-sub'),
      coachCard: $('coach-card'),
      coachTag: $('coach-tag'),
      coachTitle: $('coach-title'),
      coachBody: $('coach-body'),
      coachActions: $('coach-actions'),
      coachClose: $('coach-close'),
      levelChip: $('level-chip'),
      btnResetCam: $('btn-reset-cam'),
      drawerBackdrop: $('drawer-backdrop'),
      settingsDrawer: $('settings-drawer'),
      segMode: $('seg-mode'),
      groupDifficulty: $('group-difficulty'),
      diffReadout: $('diff-readout'),
      difficultyList: $('difficulty-list'),
      segSpeed: $('seg-speed'),
      segAid: $('seg-aid'),
      segCoach: $('seg-coach'),
      themeOptionsContainer: $('theme-options-container'),
      segEnvironment: $('seg-environment'),
      segStyle: $('seg-style'),
      segQuality: $('seg-quality'),
      segResolution: $('seg-resolution'),
      qualityHint: $('quality-hint'),
      appVersion: $('app-version'),
      volMaster: $('vol-master'),
      volSfx: $('vol-sfx'),
      volAmbient: $('vol-ambient'),
      modalThemes: $('modal-themes'),
      themesGrid: $('themes-grid'),
      modalGallery: $('modal-gallery'),
      gallerySub: $('gallery-sub'),
      segGallerySide: $('seg-gallery-side'),
      galleryGrid: $('gallery-grid'),
      modalLearn: $('modal-learn'),
      lessonsGrid: $('lessons-grid'),
      modalStats: $('modal-stats'),
      statsContent: $('stats-content'),
      modalPromo: $('modal-promo'),
      promoGrid: $('promo-grid'),
      modalGameOver: $('modal-gameover'),
      gameoverBadge: $('gameover-badge'),
      gameoverTitle: $('gameover-title'),
      gameoverDesc: $('gameover-desc'),
      btnGameOverNew: $('btn-gameover-new'),
      btnGameOverStats: $('btn-gameover-stats'),
    };
  }

  _applyThemeCSS() {
    const r = document.documentElement.style;
    const u = this.theme.ui;
    r.setProperty('--accent', u.accent);
    r.setProperty('--accent-soft', u.accentSoft);
    r.setProperty('--surface', u.surface);
    r.setProperty('--surface-solid', u.surfaceSolid);
    r.setProperty('--text', u.text);
    r.setProperty('--muted', u.muted);
    this.dom.themePillImg.src = this.theme.boardPreview;
    this.dom.themePillName.textContent = this.theme.name;
    this.dom.themePillSub.textContent = this.theme.subtitle;
  }

  _bindUI() {
    this.dom.btnThemes.addEventListener('click', () => this.openModal(this.dom.modalThemes));
    this.dom.btnGallery.addEventListener('click', () => {
      this._renderGalleryModal();
      this.openModal(this.dom.modalGallery);
    });
    this.dom.btnLearn.addEventListener('click', () => {
      this._renderLessonsModal();
      this.openModal(this.dom.modalLearn);
    });
    this.dom.btnStats?.addEventListener('click', () => {
      if (this.cloud.isAvailable() && !this.cloud.ready) this.cloud.preload();
      this._renderStatsModal();
      this.openModal(this.dom.modalStats);
    });
    this.dom.btnSettings.addEventListener('click', () => this.openDrawer());
    this.dom.drawerBackdrop.addEventListener('click', () => this.closeDrawer());
    document.querySelectorAll('[data-close-drawer]').forEach((b) => b.addEventListener('click', () => this.closeDrawer()));
    document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', () => this.closeAllModals()));
    document.querySelectorAll('.modal-wrap').forEach((w) => {
      w.addEventListener('click', (e) => {
        if (e.target === w && w !== this.dom.modalPromo) this.closeAllModals();
      });
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeAllModals();
        this.closeDrawer();
      }
    });

    this.dom.btnNew.addEventListener('click', () => {
      const abandoned = this._recordAbandonmentIfNeeded();
      this.activeLesson = null;
      this.startNewGame({ animateCamera: true, forceSave: abandoned });
    });
    this.dom.btnGameOverNew.addEventListener('click', () => {
      this.closeAllModals();
      this.activeLesson = null;
      this.startNewGame({ animateCamera: true });
    });
    this.dom.btnGameOverStats?.addEventListener('click', () => {
      this._renderStatsModal();
      this.openModal(this.dom.modalStats);
    });
    this.dom.btnUndo.addEventListener('click', () => this.undoMove());
    this.dom.btnHint.addEventListener('click', () => this.requestHint());
    this.dom.btnResetCam.addEventListener('click', () => this.scene.resetCamera());
    this.dom.coachClose.addEventListener('click', () => {
      this.scene.clearHint();
      if (this.activeLesson) {
        this.activeLesson = null;
        if (!this._restoreSavedGame()) this.startNewGame({ animateCamera: false, clearSaved: false });
      } else {
        this.awaitingCoachDecision = false;
        this.dom.coachCard.hidden = true;
        if (this.isVsAI && !this.aiThinking && !this.busy && !this.chess.isGameOver() && this.chess.turn() !== this.playerColor) {
          this._triggerAIMove();
        }
      }
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.prefs.muted = !this.prefs.muted;
      this.sound.setVolumes({ muted: this.prefs.muted });
      this._syncSoundIcon();
      savePrefs(this.prefs);
    });

    this._bindSegmented(this.dom.segMode, (val) => {
      if (val === this.prefs.gameMode && !this.activeLesson) return;
      const abandoned = this._recordAbandonmentIfNeeded();
      this.prefs.gameMode = val;
      this.activeLesson = null;
      savePrefs(this.prefs);
      this._renderSettingsUI();
      this.startNewGame({ animateCamera: true, forceSave: abandoned });
    });

    this._bindSegmented(this.dom.segSpeed, (val) => {
      this.prefs.speedMode = val;
      this.scene.setSpeedMode(val);
      savePrefs(this.prefs);
    });

    this._bindSegmented(this.dom.segAid, (val) => {
      this.prefs.visualAid = val;
      this.scene.setVisualAid(val);
      savePrefs(this.prefs);
    });

    this._bindSegmented(this.dom.segCoach, (val) => {
      this.prefs.coachMode = ['on', 'manual', 'off'].includes(val) ? val : 'on';
      this.prefs.coachWarnings = this.prefs.coachMode === 'on';
      savePrefs(this.prefs);
      if (this.prefs.coachMode !== 'on' && !this.activeLesson) {
        this.scene.clearHint();
        const wasWaiting = this.awaitingCoachDecision;
        this.awaitingCoachDecision = false;
        this.dom.coachCard.hidden = true;
        if (wasWaiting && this.isVsAI && !this.chess.isGameOver() && this.chess.turn() !== this.playerColor) {
          this._triggerAIMove();
        }
      }
      this._updateHUD();
    });

    this._bindSegmented(this.dom.segEnvironment, (val) => {
      this.prefs.showEnvironment = val === 'on';
      this.scene.setEnvironmentVisible(this.prefs.showEnvironment);
      savePrefs(this.prefs);
    });

    this._bindSegmented(this.dom.segStyle, (val) => {
      this.prefs.pieceStyle = val;
      this.scene.setPieceStyle(val);
      savePrefs(this.prefs);
    });

    this._bindSegmented(this.dom.segQuality, (val) => {
      this.prefs.qualityMode = val;
      this.scene.setQuality(val);
      savePrefs(this.prefs);
      this._renderSettingsUI();
    });

    this._bindSegmented(this.dom.segResolution, (val) => {
      this.prefs.resolutionScale = val;
      this.scene.setResolutionScale(val);
      savePrefs(this.prefs);
      this._renderSettingsUI();
    });

    this._bindSegmented(this.dom.segGallerySide, (val) => {
      this.galleryTab = val;
      this._renderGalleryModal();
    });

    this.dom.volMaster.addEventListener('input', (e) => {
      this.prefs.masterVol = parseFloat(e.target.value);
      this.prefs.muted = false;
      this.sound.setVolumes({ master: this.prefs.masterVol, muted: false });
      this._syncSoundIcon();
      savePrefs(this.prefs);
    });
    this.dom.volSfx.addEventListener('input', (e) => {
      this.prefs.sfxVol = parseFloat(e.target.value);
      this.sound.setVolumes({ sfx: this.prefs.sfxVol });
      savePrefs(this.prefs);
    });
    this.dom.volAmbient.addEventListener('input', (e) => {
      this.prefs.ambientVol = parseFloat(e.target.value);
      this.sound.setVolumes({ ambient: this.prefs.ambientVol });
      savePrefs(this.prefs);
    });
  }

  _bindSegmented(el, onChange) {
    el.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        el.querySelectorAll('button').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        onChange(btn.dataset.value);
      });
    });
  }

  _setSegmentedValue(el, val) {
    el.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.value === val);
    });
  }

  _syncSoundIcon() {
    this.dom.iconSoundOn.hidden = this.prefs.muted;
    this.dom.iconSoundOff.hidden = !this.prefs.muted;
  }

  _renderSettingsUI() {
    this._setSegmentedValue(this.dom.segMode, this.prefs.gameMode);
    this._setSegmentedValue(this.dom.segSpeed, this.prefs.speedMode);
    this._setSegmentedValue(this.dom.segAid, this.prefs.visualAid);
    this._setSegmentedValue(this.dom.segCoach, this.prefs.coachMode);
    this._renderThemeOptionsUI();
    this._setSegmentedValue(this.dom.segEnvironment, this.prefs.showEnvironment ? 'on' : 'off');
    this._setSegmentedValue(this.dom.segStyle, this.prefs.pieceStyle);
    this._setSegmentedValue(this.dom.segQuality, this.prefs.qualityMode);
    this._setSegmentedValue(this.dom.segResolution, this.prefs.resolutionScale);
    if (this.dom.qualityHint) {
      const pct = Math.round((this.scene.resolvedPixelRatio || 1) * 100);
      const reason = this.scene.qualityMode === 'auto' && this.scene.resolvedQuality === 'low'
        ? (this.scene._isSoftwareGPU ? ' · sem GPU detectada' : this.scene._isWeakGPU ? ' · GPU integrada detectada' : ' · ajustado pelo FPS')
        : '';
      const modeLabel = this.scene.resolvedQuality === 'low'
        ? `Leve${reason} · resolução ${pct}%`
        : `Alta · sombras e desfoque · resolução ${pct}%`;
      this.dom.qualityHint.textContent = `Ativo agora: ${modeLabel} · v${pkg.version}.`;
    }
    if (this.dom.appVersion) {
      this.dom.appVersion.textContent = `Xadrez 3D · v${pkg.version}`;
    }
    this.dom.volMaster.value = String(this.prefs.masterVol);
    this.dom.volSfx.value = String(this.prefs.sfxVol);
    this.dom.volAmbient.value = String(this.prefs.ambientVol);
    this._syncSoundIcon();

    this.dom.groupDifficulty.hidden = this.prefs.gameMode === 'pvp';
    const cur = DIFFICULTY_LEVELS.find((d) => d.level === this.prefs.difficulty) || DIFFICULTY_LEVELS[1];
    this.dom.diffReadout.textContent = `Nível ${cur.level} · ${cur.name}`;
    this.dom.levelChip.textContent = this.activeLesson
      ? `Lição ${this.activeLesson.title.split('.')[0]}/${LESSONS.length}`
      : this.prefs.gameMode === 'pvp'
        ? '2 Jogadores'
        : `Nível ${cur.level} · ${cur.name}`;

    this.dom.difficultyList.innerHTML = '';
    for (const d of DIFFICULTY_LEVELS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `diff-btn${d.level === this.prefs.difficulty ? ' is-active' : ''}`;
      btn.innerHTML = `
        <div class="diff-btn-top"><span>${d.level}. ${d.name}</span><span>${d.elo} Elo</span></div>
        <small>${d.desc}</small>
      `;
      btn.addEventListener('click', () => {
        this.prefs.difficulty = d.level;
        savePrefs(this.prefs);
        this._renderSettingsUI();
      });
      this.dom.difficultyList.appendChild(btn);
    }
  }

  _renderThemesModal() {
    this.dom.themesGrid.innerHTML = '';
    for (const t of THEMES) {
      const active = t.id === this.theme.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.themeId = t.id;
      card.className = `theme-card${active ? ' is-active' : ''}`;
      card.innerHTML = `
        <img class="theme-card-hero" src="${t.boardPreview}" alt="${t.name}" />
        <div class="theme-card-body">
          <div class="theme-card-title">
            <strong>${t.name}</strong>
            ${active ? '<span class="theme-active-tag">Ativo</span>' : ''}
          </div>
          <span class="theme-card-sub">${t.subtitle}</span>
          <p class="theme-card-desc">${t.description}</p>
        </div>
      `;
      card.addEventListener('click', () => {
        if (t.id !== this.theme.id) {
          this.switchTheme(t.id);
        }
        this.closeAllModals();
      });
      this.dom.themesGrid.appendChild(card);
    }
  }

  _renderGalleryModal() {
    const grid = this.dom.galleryGrid;
    grid.innerHTML = '';
    if (this.galleryTab === 'action') {
      this.dom.gallerySub.textContent = `${this.theme.name} — Cenas-chave conceituais de ataque e destruição`;
      if (!this.theme.actionPreviews || this.theme.actionPreviews.length === 0) {
        const note = document.createElement('p');
        note.className = 'setting-hint';
        note.style.gridColumn = '1 / -1';
        note.textContent = 'Este tema usa capturas diretas e leves, sem efeitos especiais de ataque.';
        grid.appendChild(note);
        return;
      }
      for (const act of this.theme.actionPreviews) {
        const card = document.createElement('div');
        card.className = 'gallery-card';
        card.innerHTML = `
          <img src="${act.src}" alt="${act.title}" />
          <div class="gallery-card-meta"><strong>${act.title}</strong><span>Conceito</span></div>
        `;
        grid.appendChild(card);
      }
      return;
    }

    const side = this.galleryTab;
    const fac = this.theme.factions[side];
    this.dom.gallerySub.textContent = `${this.theme.name} — ${fac.shortName}: ${fac.name}`;
    for (const type of PIECE_ORDER) {
      const spec = this.theme.pieces[side][type];
      const card = document.createElement('div');
      card.className = 'gallery-card';
      const media = spec.img
        ? `<img src="${spec.img}" alt="${spec.title}" />`
        : `<div class="gallery-glyph is-${side}" aria-hidden="true">${PIECE_GLYPHS[side][type]}</div>`;
      card.innerHTML = `
        ${media}
        <div class="gallery-card-meta">
          <strong>${PIECE_GLYPHS[side][type]} ${spec.title}</strong>
          <span>${PIECE_NAMES_PT[type]}</span>
        </div>
      `;
      grid.appendChild(card);
    }
  }

  _renderLessonsModal() {
    const doneSet = new Set(this.prefs.completedLessons);
    this.dom.lessonsGrid.innerHTML = '';
    for (const l of LESSONS) {
      const done = doneSet.has(l.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lesson-card${done ? ' is-done' : ''}`;
      card.innerHTML = `
        <div class="lesson-card-top">
          <span>${l.category} · ${l.level}</span>
          ${done ? '<span class="lesson-done-mark">✓ Concluída</span>' : ''}
        </div>
        <strong>${l.title}</strong>
        <p>${l.goal}</p>
      `;
      card.addEventListener('click', () => {
        this.closeAllModals();
        this.startLesson(l);
      });
      this.dom.lessonsGrid.appendChild(card);
    }
  }

  openDrawer() {
    this.closeAllModals();
    this._renderSettingsUI();
    this.dom.drawerBackdrop.hidden = false;
    this.dom.settingsDrawer.hidden = false;
  }

  closeDrawer() {
    this.dom.drawerBackdrop.hidden = true;
    this.dom.settingsDrawer.hidden = true;
  }

  openModal(el) {
    this.closeDrawer();
    this.closeAllModals();
    el.hidden = false;
  }

  closeAllModals() {
    [this.dom.modalThemes, this.dom.modalGallery, this.dom.modalLearn, this.dom.modalStats, this.dom.modalGameOver].forEach((m) => {
      if (m) m.hidden = true;
    });
  }

  _renderStatsModal() {
    const el = this.dom.statsContent;
    if (!el) return;
    const stats = sanitizeStats(this.prefs.stats);
    const t = stats.totals;
    const m = getDerivedMetrics(stats, this.prefs.completedLessons);
    const tips = generateStatsTips(stats, this.prefs.completedLessons, this.prefs.difficulty, this.prefs.coachMode);
    const fmtDec = (v) => (m.totalGames ? v.toFixed(1).replace('.', ',') : '—');
    const fmtSide = (side) => (side.total ? `${side.wins}/${side.total} (${Math.round((side.wins / side.total) * 100)}%)` : '—');
    const fmtDate = (ts) => {
      try {
        return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
      } catch {
        return '';
      }
    };
    const reasonLabel = {
      checkmate: 'Xeque-mate',
      stalemate: 'Afogamento',
      repetition: 'Repetição',
      insufficient: 'Material insuf.',
      fifty: '50 lances',
      draw: 'Empate',
      resign: 'Desistiu',
    };
    const maxLevelTotal = Math.max(1, ...DIFFICULTY_LEVELS.map((d) => {
      const r = stats.byLevel[d.level];
      return r.wins + r.losses + r.draws + r.resigns;
    }));

    const levelRows = DIFFICULTY_LEVELS.map((d) => {
      const r = stats.byLevel[d.level];
      const tot = r.wins + r.losses + r.draws + r.resigns;
      const wPct = (r.wins / maxLevelTotal) * 100;
      const dPct = (r.draws / maxLevelTotal) * 100;
      const lPct = (r.losses / maxLevelTotal) * 100;
      const rPct = (r.resigns / maxLevelTotal) * 100;
      const wr = tot ? `${Math.round((r.wins / tot) * 100)}%` : '—';
      const resTxt = r.resigns ? ` · ${r.resigns} des.` : '';
      const fast = r.fastestWinMoves ? ` · melhor: ${r.fastestWinMoves}l` : '';
      const star = r.wins > 0 ? '<span class="level-star" title="Você já venceu este nível">★</span>' : '';
      return `
        <div class="level-stat-row">
          <div class="level-stat-top">
            <strong>${d.level}. ${escHtml(d.name)}${star}</strong>
            <span class="level-stat-nums">${r.wins}V · ${r.draws}E · ${r.losses}D${resTxt} (${wr})${fast}</span>
          </div>
          <div class="level-bar" aria-hidden="true">
            <div class="seg-w" style="width:${wPct.toFixed(1)}%"></div>
            <div class="seg-d" style="width:${dPct.toFixed(1)}%"></div>
            <div class="seg-l" style="width:${lPct.toFixed(1)}%"></div>
            <div class="seg-r" style="width:${rPct.toFixed(1)}%"></div>
          </div>
        </div>
      `;
    }).join('');

    const deviceRows = m.byDevice.length === 0 ? '' : (() => {
      const maxDev = Math.max(1, ...m.byDevice.map((d) => d.total));
      return m.byDevice.map((d) => {
        const wPct = (d.wins / maxDev) * 100;
        const dPct = (d.draws / maxDev) * 100;
        const lPct = (d.losses / maxDev) * 100;
        const rPct = (d.resigns / maxDev) * 100;
        const wr = `${Math.round((d.wins / d.total) * 100)}%`;
        const resTxt = d.resigns ? ` · ${d.resigns} des.` : '';
        const isCurrent = d.device === this.prefs.deviceLabel;
        return `
          <div class="level-stat-row">
            <div class="level-stat-top">
              <strong>${escHtml(d.device)}${isCurrent ? ' <span class="device-here-tag">este aparelho</span>' : ''}</strong>
              <span class="level-stat-nums">${d.wins}V · ${d.draws}E · ${d.losses}D${resTxt} (${wr})</span>
            </div>
            <div class="level-bar" aria-hidden="true">
              <div class="seg-w" style="width:${wPct.toFixed(1)}%"></div>
              <div class="seg-d" style="width:${dPct.toFixed(1)}%"></div>
              <div class="seg-l" style="width:${lPct.toFixed(1)}%"></div>
              <div class="seg-r" style="width:${rPct.toFixed(1)}%"></div>
            </div>
          </div>
        `;
      }).join('');
    })();

    const tipsHtml = tips.map((tip) => `
      <div class="stats-tip is-${escHtml(tip.tone)}">
        <strong>${escHtml(tip.title)}</strong>
        <p>${escHtml(tip.body)}</p>
      </div>
    `).join('');

    const recentHtml = stats.games.length === 0
      ? '<p class="setting-hint">Nenhuma partida concluída ainda. Termine um jogo contra o computador para ver o histórico aqui.</p>'
      : `<div class="history-list">${stats.games.slice(0, 8).map((g) => {
          const lvl = DIFFICULTY_LEVELS.find((d) => d.level === g.level);
          const pillTxt = g.result === 'win'
            ? 'Vitória'
            : g.result === 'loss'
              ? 'Derrota'
              : g.result === 'resign'
                ? 'Desistência'
                : 'Empate';
          const sideTxt = g.playerColor === 'w' ? 'Brancas' : 'Pretas';
          const opTxt = g.opening ? ` · ${escHtml(g.opening)}` : '';
          const devTxt = g.device ? ` · ${escHtml(g.device)}` : '';
          return `
            <div class="history-row">
              <span class="res-pill is-${escHtml(g.result)}">${pillTxt}</span>
              <span><strong>Nível ${g.level}</strong> (${escHtml(lvl?.name || '')}) · ${sideTxt} · ${reasonLabel[g.reason] || 'Fim'} · ${g.moves} lances${opTxt}${devTxt}</span>
              <span class="history-date">${fmtDate(g.ts)}</span>
            </div>
          `;
        }).join('')}</div>`;

    const highLvlName = m.highestLevelWon
      ? `${m.highestLevelWon}. ${DIFFICULTY_LEVELS.find((d) => d.level === m.highestLevelWon)?.name || ''}`
      : 'Nenhum ainda';

    el.innerHTML = `
      <div id="stats-sync-slot"></div>

      <div class="stats-kpis">
        <div class="stats-kpi is-win">
          <span>Vitórias</span>
          <strong>${t.wins}</strong>
          <small>${m.totalGames ? `${m.winRate}% de ${m.totalGames} partidas` : 'Nenhuma partida ainda'}</small>
        </div>
        <div class="stats-kpi is-loss">
          <span>Derrotas</span>
          <strong>${t.losses}</strong>
          <small>${m.totalGames ? `${Math.round((t.losses / m.totalGames) * 100)}%` : '—'}</small>
        </div>
        <div class="stats-kpi">
          <span>Empates</span>
          <strong>${t.draws}</strong>
          <small>${m.totalGames ? `${Math.round((t.draws / m.totalGames) * 100)}%` : '—'}</small>
        </div>
        <div class="stats-kpi is-resign">
          <span>Desistências</span>
          <strong>${t.resigns}</strong>
          <small>${m.totalGames ? `${Math.round((t.resigns / m.totalGames) * 100)}%` : '—'}</small>
        </div>
        <div class="stats-kpi is-accent">
          <span>Sequência</span>
          <strong>${t.currentStreak}</strong>
          <small>Recorde: ${t.bestStreak} ${t.bestStreak === 1 ? 'vitória' : 'vitórias'}</small>
        </div>
      </div>

      <div class="stats-two-col">
        <section class="stats-panel">
          <h3>Desempenho por nível</h3>
          ${levelRows}
        </section>
        <section class="stats-panel">
          <h3>Métricas do seu jogo</h3>
          <div class="metrics-list">
            <div class="metric-row"><span>Maior nível vencido</span><strong>${escHtml(highLvlName)}</strong></div>
            <div class="metric-row"><span>Vitória mais rápida</span><strong>${m.fastestWinMoves ? `${m.fastestWinMoves} lances` : '—'}</strong></div>
            <div class="metric-row"><span>Média de lances / partida</span><strong>${fmtDec(m.avgMoves)}</strong></div>
            <div class="metric-row"><span>Capturas / partida</span><strong>${fmtDec(m.avgCaptures)}</strong></div>
            <div class="metric-row"><span>Peças sem proteção / partida</span><strong>${fmtDec(m.avgBlunders)}</strong></div>
            <div class="metric-row"><span>Dicas / partida</span><strong>${fmtDec(m.avgHints)}</strong></div>
            <div class="metric-row"><span>Desfazer / partida</span><strong>${fmtDec(m.avgUndos)}</strong></div>
            <div class="metric-row"><span>Lições concluídas</span><strong>${m.lessonsDone} / ${m.lessonsTotal}</strong></div>
            <div class="metric-row"><span>Vitórias de Brancas / Pretas</span><strong>${fmtSide(m.white)} · ${fmtSide(m.black)}</strong></div>
            <div class="metric-row"><span>Abertura mais jogada</span><strong>${m.topOpening ? `${escHtml(m.topOpening.name)} (${m.topOpening.count}x)` : '—'}</strong></div>
            <div class="metric-row"><span>Tempo total jogado</span><strong>${formatDurationPt(t.totalTimeSec)}</strong></div>
          </div>
        </section>
      </div>

      ${deviceRows ? `
      <section class="stats-panel">
        <div class="stats-panel-head">
          <h3>Por aparelho (últimas ${stats.games.length} partidas)</h3>
          <small>Totais acima já estão agregados · este aparelho: ${escHtml(this.prefs.deviceLabel)}</small>
        </div>
        <div class="device-stats-grid">${deviceRows}</div>
      </section>` : ''}

      <section class="stats-panel">
        <h3>Dicas para evoluir</h3>
        <div class="stats-tips-grid">${tipsHtml}</div>
      </section>

      <section class="stats-panel">
        <h3>Últimas partidas</h3>
        ${recentHtml}
      </section>

      <div class="stats-footer">
        <small>${t.pvpGames ? `Partidas em 2 Jogadores concluídas: ${t.pvpGames}` : 'Partidas contra o computador são salvas automaticamente.'}</small>
        <button id="btn-stats-reset" class="btn-secondary" type="button" ${m.totalGames === 0 && t.pvpGames === 0 ? 'disabled' : ''}>Zerar estatísticas</button>
      </div>
    `;

    this._renderSyncUI();

    el.querySelector('#btn-stats-reset')?.addEventListener('click', () => {
      const msg = this.cloud.user
        ? 'Deseja zerar todas as estatísticas de partidas (inclusive na nuvem)?'
        : 'Deseja zerar todas as estatísticas de partidas deste aparelho?';
      if (!window.confirm(msg)) return;
      this.prefs.stats = createEmptyStats(Date.now());
      savePrefs(this.prefs);
      this._renderStatsModal();
      if (this.cloud.user) this._syncWithCloud('immediate');
    });
  }

  _getLocalSyncState() {
    return {
      stats: sanitizeStats(this.prefs.stats),
      completedLessons: Array.isArray(this.prefs.completedLessons) ? this.prefs.completedLessons : [],
      savedGame: sanitizeSavedGame(this.prefs.savedGame),
      savedGameUpdatedAt: this.prefs.savedGameUpdatedAt || 0,
    };
  }

  _renderSyncUI() {
    const slot = this.dom.statsContent?.querySelector('#stats-sync-slot');
    if (!slot) return;
    if (!this.cloud.isAvailable()) {
      slot.innerHTML = '';
      slot.hidden = true;
      return;
    }
    slot.hidden = false;
    const { user, status, lastSyncAt, lastError } = this.cloud;
    const fmtTime = (ts) => {
      try {
        return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
      } catch {
        return '';
      }
    };

    if (user) {
      let badge = 'Conectado';
      let tone = '';
      if (status === 'syncing') { badge = 'Sincronizando…'; tone = 'is-accent'; }
      else if (status === 'synced') { badge = lastSyncAt ? `Sincronizado às ${fmtTime(lastSyncAt)}` : 'Sincronizado'; tone = 'is-ok'; }
      else if (status === 'offline') { badge = 'Sem internet · salvo localmente'; tone = 'is-muted'; }
      else if (status === 'error') { badge = lastError || 'Erro ao sincronizar · salvo localmente'; tone = 'is-warn'; }
      slot.innerHTML = `
        <div class="sync-banner is-connected">
          <div class="sync-info">
            <strong>Sincronização ativa · ${escHtml(user.email || user.displayName || 'Conta Google')}</strong>
            <small class="sync-status ${tone}">${escHtml(badge)} · Apenas progresso e partida atual (gráficos ficam por aparelho).</small>
          </div>
          <div class="sync-actions">
            <button id="btn-sync-now" class="btn-secondary" type="button" ${status === 'syncing' ? 'disabled' : ''}>Sincronizar agora</button>
            <button id="btn-sync-out" class="btn-secondary" type="button">Sair</button>
          </div>
        </div>
      `;
      slot.querySelector('#btn-sync-now')?.addEventListener('click', () => this._syncWithCloud('manual'));
      slot.querySelector('#btn-sync-out')?.addEventListener('click', () => this.cloud.signOut());
    } else {
      const note = status === 'preparing'
        ? 'Preparando login do Google… clique novamente em 1 segundo.'
        : status === 'signing-in'
          ? 'Abrindo janela de login do Google…'
          : (status === 'unauthorized' || status === 'error')
            ? lastError
            : 'Opcional: entre com sua conta Google para manter métricas, lições e a partida atual sincronizadas entre PC e celular. Tudo continua salvo no navegador mesmo sem entrar.';
      const noteTone = status === 'unauthorized' || status === 'error' ? 'is-warn' : '';
      slot.innerHTML = `
        <div class="sync-banner">
          <div class="sync-info">
            <strong>Sincronizar entre aparelhos</strong>
            <small class="sync-status ${noteTone}">${escHtml(note)}</small>
          </div>
          <div class="sync-actions">
            <button id="btn-sync-in" class="btn-primary" type="button" ${status === 'signing-in' ? 'disabled' : ''}>Entrar com Google</button>
          </div>
        </div>
      `;
      // Call signIn() directly inside click handler (no await before it) so mobile browsers allow the popup
      slot.querySelector('#btn-sync-in')?.addEventListener('click', () => {
        this.cloud.signIn();
      });
    }
  }

  async _syncWithCloud(reason = 'manual') {
    const user = this.cloud.user;
    if (!user) return;
    if (this.cloud._syncing) {
      this._resyncAfter = true;
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.cloud._pendingPush = true;
      this.cloud._setStatus('offline');
      return;
    }

    this.cloud._syncing = true;
    this.cloud._setStatus('syncing');
    try {
      const remoteRaw = await this.cloud.pull(user.uid);
      const remote = remoteRaw ? {
        stats: sanitizeStats(remoteRaw.stats),
        completedLessons: Array.isArray(remoteRaw.completedLessons) ? remoteRaw.completedLessons.filter((x) => typeof x === 'string') : [],
        savedGame: sanitizeSavedGame(remoteRaw.savedGame),
        savedGameUpdatedAt: Math.max(0, Math.floor(Number(remoteRaw.savedGameUpdatedAt) || 0)),
      } : null;

      const local = this._getLocalSyncState();
      this._maxSavedGameAt = Math.max(
        this._maxSavedGameAt || 0,
        local.savedGameUpdatedAt || 0,
        remote?.savedGameUpdatedAt || 0
      );
      const prevLocalPgn = local.savedGame?.pgn || null;
      let nextState;
      let shouldPush = false;

      if (this.prefs.ownerUid && this.prefs.ownerUid !== user.uid) {
        // Guard against mixing two different Google accounts on the same browser
        const prevLabel = this.prefs.ownerEmail || 'outra conta';
        const ok = window.confirm(
          `Este navegador já tem progresso vinculado a ${prevLabel}. Deseja trocar para ${user.email || 'esta conta'} (substituindo o progresso local pelos dados da sua nuvem)? Cancelar mantém desconectado.`
        );
        if (!ok) {
          await this.cloud.signOut();
          return;
        }
        nextState = remote || {
          stats: createEmptyStats(),
          completedLessons: [],
          savedGame: null,
          savedGameUpdatedAt: 0,
        };
        shouldPush = !remote;
      } else {
        // Same user (including after playing offline/logged out) or first-time link: merge deltas cleanly
        nextState = remote ? mergeCloudState(local, remote) : local;
        shouldPush = !remote || reason === 'manual' || JSON.stringify(nextState) !== JSON.stringify(remote);
      }

      this.prefs.stats = sanitizeStats(nextState.stats);
      this.prefs.completedLessons = nextState.completedLessons;
      this.prefs.savedGame = nextState.savedGame;
      this.prefs.savedGameUpdatedAt = nextState.savedGameUpdatedAt;
      this._maxSavedGameAt = Math.max(this._maxSavedGameAt || 0, nextState.savedGameUpdatedAt || 0);
      this.prefs.ownerUid = user.uid;
      this.prefs.ownerEmail = user.email || this.prefs.ownerEmail;
      savePrefs(this.prefs);

      const nextPgn = this.prefs.savedGame?.pgn || null;
      if (nextPgn !== prevLocalPgn && !this.busy && !this.aiThinking && !this.activeLesson) {
        if (this.prefs.savedGame) this._restoreSavedGame();
        else if (prevLocalPgn) this.startNewGame({ animateCamera: false, clearSaved: false });
      }

      if (shouldPush) {
        await this.cloud.push(user.uid, this._getLocalSyncState());
      }

      this.cloud.lastSyncAt = Date.now();
      this.cloud.clearPendingPush();
      this.cloud._setStatus('synced');
      if (this.dom.modalStats && !this.dom.modalStats.hidden) this._renderStatsModal();
      if (this.dom.modalLearn && !this.dom.modalLearn.hidden) this._renderLessonsModal();
    } catch (err) {
      if (this.cloud.isPermissionError(err)) {
        // Set status before signOut so onAuthStateChanged(null) doesn't reset it to 'idle',
        // and let signOut({ keepStatus: true }) emit the update once user is cleared (no flash).
        this.cloud.status = 'unauthorized';
        this.cloud.lastError = 'Esta conta não está habilitada para sincronização na nuvem. Seu progresso continua salvo normalmente neste navegador.';
        await this.cloud.signOut({ keepStatus: true });
      } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.cloud._pendingPush = true;
        this.cloud._setStatus('offline');
      } else {
        console.error('Cloud sync failed:', err);
        this.cloud._setStatus('error', 'Não foi possível sincronizar agora. Tudo segue salvo localmente.');
      }
    } finally {
      this.cloud._syncing = false;
      if (this._resyncAfter && this.cloud.user) {
        this._resyncAfter = false;
        this.cloud.scheduleSync(800);
      }
    }
  }

  _renderThemeOptionsUI() {
    const wrap = this.dom.themeOptionsContainer;
    if (!wrap) return;
    wrap.innerHTML = '';
    const opts = this.theme.options || [];
    if (!opts.length) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    const saved = this.prefs.themeOptions[this.theme.id] || {};
    for (const opt of opts) {
      const current = saved[opt.id] ?? opt.default;
      const section = document.createElement('section');
      section.className = 'setting-group';

      const label = document.createElement('label');
      label.className = 'setting-label';
      label.textContent = `${this.theme.name} · ${opt.label}`;
      section.appendChild(label);

      const seg = document.createElement('div');
      seg.className = 'segmented';
      seg.dataset.themeOption = opt.id;
      for (const choice of opt.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.value = choice.value;
        btn.textContent = choice.label;
        if (choice.value === current) btn.classList.add('is-active');
        btn.addEventListener('click', () => this.setThemeOption(opt.id, choice.value));
        seg.appendChild(btn);
      }
      section.appendChild(seg);

      if (opt.hint) {
        const hint = document.createElement('p');
        hint.className = 'setting-hint';
        hint.textContent = opt.hint;
        section.appendChild(hint);
      }
      wrap.appendChild(section);
    }
  }

  setThemeOption(optionId, value) {
    const opt = (this.theme.options || []).find((o) => o.id === optionId);
    if (!opt || !opt.choices.some((c) => c.value === value)) return;
    const tid = this.theme.id;
    this.prefs.themeOptions[tid] = { ...(this.prefs.themeOptions[tid] || {}), [optionId]: value };
    savePrefs(this.prefs);
    this.theme = resolveTheme(tid, this.prefs.themeOptions);
    this.scene.updateThemeSpecs(this.theme, opt.target ? [opt.target] : []);
    this._renderThemeOptionsUI();
    this._renderGalleryModal();
  }

  switchTheme(themeId) {
    this.theme = resolveTheme(themeId, this.prefs.themeOptions);
    this.prefs.themeId = this.theme.id;
    savePrefs(this.prefs);
    this._applyThemeCSS();
    this.sound.setProfile(this.theme.audioProfile);
    this.scene.setTheme(this.theme, this.chess.board());
    this._syncMarkers();
    this._renderThemesModal();
    this._renderGalleryModal();
    this._renderThemeOptionsUI();
  }

  _newMatchStats(saved = null) {
    return {
      startedAt: Date.now(),
      elapsedSec: saved?.elapsedSec || 0,
      captures: saved?.captures || 0,
      blunders: saved?.blunders || 0,
      hintsUsed: saved?.hintsUsed || 0,
      undosUsed: saved?.undosUsed || 0,
    };
  }

  _getMatchElapsedSec() {
    const ms = this.matchStats || this._newMatchStats();
    const delta = Math.max(0, Math.round((Date.now() - (ms.startedAt || Date.now())) / 1000));
    return Math.min(86400, (ms.elapsedSec || 0) + delta);
  }

  _newGameId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  _nextSavedGameAt() {
    const next = Math.max(Date.now(), (this._maxSavedGameAt || 0) + 1);
    this._maxSavedGameAt = next;
    return next;
  }

  _hasHumanMovedInCurrentGame() {
    if (this.activeLesson) return false;
    const hist = this.chess.history({ verbose: true });
    if (hist.length === 0) return false;
    if (!this.isVsAI) return true;
    return hist.some((m) => m.color === this.playerColor);
  }

  _recordAbandonmentIfNeeded() {
    if (this.activeLesson || !this.isVsAI || this._gameRecorded || this.chess.isGameOver()) return false;
    if (!this._hasHumanMovedInCurrentGame()) return false;
    this._gameRecorded = true;
    this.prefs.stats = recordGame(this.prefs.stats, {
      isPvP: false,
      result: 'resign',
      reason: 'resign',
      level: this.prefs.difficulty,
      playerColor: this.playerColor,
      moves: Math.ceil(this.chess.history().length / 2),
      captures: this.matchStats?.captures || 0,
      blunders: this.matchStats?.blunders || 0,
      hintsUsed: this.matchStats?.hintsUsed || 0,
      undosUsed: this.matchStats?.undosUsed || 0,
      opening: this.lastOpeningName,
      themeId: this.theme?.id,
      device: this.prefs.deviceLabel,
      durationSec: this._getMatchElapsedSec(),
    });
    return true;
  }

  _saveCurrentGame({ syncDelayMs = 3000 } = {}) {
    if (this.activeLesson) return;
    if (this.chess.history().length === 0 || this.chess.isGameOver()) {
      if (this.prefs.savedGame) {
        this.prefs.savedGame = null;
        this.prefs.savedGameUpdatedAt = this._nextSavedGameAt();
        savePrefs(this.prefs);
        if (this.cloud.user) this.cloud.scheduleSync(Math.min(1500, syncDelayMs));
      }
      return;
    }
    this.prefs.savedGame = {
      gameId: this._gameId || (this._gameId = this._newGameId()),
      rev: Math.max(1, this._gameRev || this.chess.history().length),
      pgn: this.chess.pgn(),
      gameMode: this.prefs.gameMode,
      lastOpeningName: this.lastOpeningName || null,
      matchStats: {
        elapsedSec: this._getMatchElapsedSec(),
        captures: this.matchStats?.captures || 0,
        blunders: this.matchStats?.blunders || 0,
        hintsUsed: this.matchStats?.hintsUsed || 0,
        undosUsed: this.matchStats?.undosUsed || 0,
      },
    };
    this.prefs.savedGameUpdatedAt = this._nextSavedGameAt();
    savePrefs(this.prefs);
    if (this.cloud.user) this.cloud.scheduleSync(syncDelayMs);
  }

  _restoreSavedGame() {
    const sg = this.prefs.savedGame;
    if (!sg || !sg.pgn) return false;
    const tmp = new Chess();
    try {
      tmp.loadPgn(sg.pgn);
    } catch {
      this.prefs.savedGame = null;
      savePrefs(this.prefs);
      return false;
    }
    if (tmp.history().length === 0 || tmp.isGameOver()) {
      this.prefs.savedGame = null;
      savePrefs(this.prefs);
      return false;
    }
    this._gameToken++;
    this.ai.cancelAll();
    this.awaitingCoachDecision = false;
    this.aiThinking = false;
    this.scene.setAIThinking(false);
    this.busy = false;
    this.activeLesson = null;
    this.lessonSolved = false;
    this.prefs.gameMode = sg.gameMode;
    this.chess = tmp;
    const hist = tmp.history({ verbose: true });
    this._gameId = sg.gameId || this._newGameId();
    this._gameRev = Math.max(sg.rev || 0, hist.length);
    this.uciHistory = hist.map((m) => m.from + m.to + (m.promotion || ''));
    this.lastOpeningName = sg.lastOpeningName || null;
    this._gameRecorded = false;
    this.matchStats = this._newMatchStats(sg.matchStats);
    this.selectedSquare = null;
    this.scene.clearHint();
    this.scene.effects.clearAll();
    this.scene.syncBoard(this.chess.board());
    this.scene.setSelection(null, []);
    this.scene.setOrientation(this.playerColor, false);
    this.dom.coachCard.hidden = true;
    this._renderSettingsUI();
    this._syncMarkers(hist[hist.length - 1] || null);
    this._updateHUD();
    if (this.isVsAI && this.chess.turn() !== this.playerColor && !this.chess.isGameOver()) {
      this._triggerAIMove();
    }
    return true;
  }

  startNewGame({ animateCamera = true, clearSaved = true, forceSave = false } = {}) {
    this._gameToken++;
    this.ai.cancelAll();
    this.awaitingCoachDecision = false;
    this.aiThinking = false;
    this.scene.setAIThinking(false);
    this.busy = false;
    const hadSaved = Boolean(clearSaved && this.prefs.savedGame);
    if (hadSaved) {
      this.prefs.savedGame = null;
      this.prefs.savedGameUpdatedAt = this._nextSavedGameAt();
    }
    if (hadSaved || forceSave) {
      savePrefs(this.prefs);
      if (this.cloud.user) this._syncWithCloud('immediate');
    }
    this.chess = new Chess();
    this._gameId = this._newGameId();
    this._gameRev = 0;
    this.uciHistory = [];
    this.lastOpeningName = null;
    this._gameRecorded = false;
    this.matchStats = this._newMatchStats();
    this.selectedSquare = null;
    this.lessonSolved = false;
    this.scene.clearHint();
    this.scene.effects.clearAll();
    this.scene.syncBoard(this.chess.board());
    this.scene.setSelection(null, []);
    this.scene.setOrientation(this.playerColor, animateCamera);
    this.dom.coachCard.hidden = true;
    this._renderSettingsUI();
    this._updateHUD();

    if (this.isVsAI && this.chess.turn() !== this.playerColor) {
      this._triggerAIMove();
    }
  }

  startLesson(lesson) {
    this._gameToken++;
    this.ai.cancelAll();
    this.awaitingCoachDecision = false;
    this.aiThinking = false;
    this.scene.setAIThinking(false);
    this.busy = false;
    this.activeLesson = lesson;
    this.lessonSolved = false;
    this.chess = new Chess(lesson.fen);
    this.uciHistory = [];
    this.selectedSquare = null;
    this.scene.clearHint();
    this.scene.effects.clearAll();
    this.scene.syncBoard(this.chess.board());
    this.scene.setSelection(null, []);
    this.scene.setOrientation(lesson.playerColor, true);
    this._renderSettingsUI();
    this._updateHUD();

    this._showCoach({
      tag: `Lição · ${lesson.category}`,
      title: lesson.title,
      lines: [lesson.goal],
      actions: [
        { label: 'Mostrar seta', primary: false, onClick: () => {
          this.scene.showHint(lesson.hintMove.from, lesson.hintMove.to);
          this._showCoach({
            tag: `Dica · ${lesson.category}`,
            title: lesson.title,
            lines: [lesson.goal, lesson.hintText],
            actions: [
              { label: 'Sair da lição', onClick: () => { this.activeLesson = null; if (!this._restoreSavedGame()) this.startNewGame(); } },
            ],
          });
        } },
        { label: 'Sair da lição', onClick: () => { this.activeLesson = null; if (!this._restoreSavedGame()) this.startNewGame(); } },
      ],
    });
  }

  handleHoverPiece(info) {
    if (!info || !this.dom.coachCard.hidden) {
      this.dom.hoverPill.hidden = true;
      return;
    }
    const spec = this.theme.pieces[info.color][info.type];
    this.dom.hoverGlyph.textContent = PIECE_GLYPHS[info.color][info.type];
    this.dom.hoverTitle.textContent = `${spec.title} (${info.square})`;
    this.dom.hoverSub.textContent = `${PIECE_NAMES_PT[info.type]} · ${this.theme.factions[info.color].name}`;
    this.dom.hoverPill.hidden = false;
  }

  async handleSquareClick(square) {
    this.sound.unlock();
    if (this.busy || this.aiThinking || this.pendingPromo) return;
    if (this.chess.isGameOver()) return;
    if (this.isVsAI && this.chess.turn() !== this.playerColor) return;
    if (this.activeLesson && this.lessonSolved) return;

    const turn = this.chess.turn();
    const clickedPiece = this.chess.get(square);

    // If a piece is already selected, try moving to `square`
    if (this.selectedSquare) {
      if (square === this.selectedSquare) {
        this.selectedSquare = null;
        this.scene.setSelection(null, []);
        return;
      }

      const legal = this.chess.moves({ square: this.selectedSquare, verbose: true });
      const matching = legal.filter((m) => m.to === square);
      if (matching.length > 0) {
        const from = this.selectedSquare;
        this.selectedSquare = null;
        this.scene.setSelection(null, []);
        this.scene.clearHint();

        let promotion = undefined;
        if (matching.some((m) => m.promotion)) {
          promotion = await this._askPromotion(turn);
        }
        await this._executeMove({ from, to: square, promotion }, true);
        return;
      }
    }

    // Select own piece
    if (clickedPiece && clickedPiece.color === turn) {
      const legal = this.chess.moves({ square, verbose: true });
      this.selectedSquare = square;
      this.scene.setSelection(square, legal);
      this.sound.playSelect(turn);
    } else if (this.selectedSquare) {
      this.sound.playIllegal();
      this.selectedSquare = null;
      this.scene.setSelection(null, []);
    }
  }

  _askPromotion(color) {
    return new Promise((resolve) => {
      this.pendingPromo = resolve;
      this.dom.promoGrid.innerHTML = '';
      for (const type of ['q', 'r', 'b', 'n']) {
        const spec = this.theme.pieces[color][type];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'promo-btn';
        const media = spec.img
          ? `<img src="${spec.img}" alt="${spec.title}" />`
          : `<div class="promo-glyph is-${color}" aria-hidden="true">${PIECE_GLYPHS[color][type]}</div>`;
        btn.innerHTML = `
          ${media}
          <strong>${PIECE_GLYPHS[color][type]} ${PIECE_NAMES_PT[type]}</strong>
        `;
        btn.addEventListener('click', () => {
          this.dom.modalPromo.hidden = true;
          this.pendingPromo = null;
          resolve(type);
        });
        this.dom.promoGrid.appendChild(btn);
      }
      this.dom.modalPromo.hidden = false;
    });
  }

  async _executeMove(moveInput, isHuman) {
    const token = this._gameToken;
    const fenBefore = this.chess.fen();
    let move = null;
    try {
      move = this.chess.move(moveInput);
    } catch {
      move = null;
    }
    if (!move) {
      if (isHuman) this.sound.playIllegal();
      return false;
    }

    // Lesson check
    if (this.activeLesson && isHuman) {
      const uci = move.from + move.to + (move.promotion || '');
      const ok = this.activeLesson.accepted.some((a) => uci.startsWith(a));
      if (!ok) {
        this.chess.undo();
        this.sound.playIllegal();
        this._showCoach({
          tag: 'Quase lá!',
          variant: 'warning',
          title: 'Esse lance não é o ideal da lição',
          lines: [this.activeLesson.hintText],
          actions: [
            { label: 'Mostrar seta', primary: true, onClick: () => this.scene.showHint(this.activeLesson.hintMove.from, this.activeLesson.hintMove.to) },
          ],
        });
        return;
      }
    }

    this.uciHistory.push(move.from + move.to + (move.promotion || ''));
    this._gameRev = (this._gameRev || 0) + 1;
    if (isHuman && !this.activeLesson && move.captured && this.matchStats) {
      this.matchStats.captures += 1;
    }
    this._saveCurrentGame();
    this.busy = true;
    this.dom.btnUndo.disabled = true;
    this.dom.btnHint.disabled = true;
    this.dom.hoverPill.hidden = true;
    this._updateHUD();

    const isCheckmate = this.chess.isCheckmate();
    const isCheck = this.chess.inCheck();

    try {
      await this.scene.animateMove(move, {
        isCheck,
        isCheckmate,
        nextBoard: this.chess.board(),
      });
    } catch (err) {
      console.error('Move animation failed:', err);
      if (token === this._gameToken) this.scene.syncBoard(this.chess.board());
    } finally {
      if (token === this._gameToken) this.busy = false;
    }

    if (token !== this._gameToken) return true;
    this._syncMarkers(move);
    this._updateHUD();

    // Handle lesson completion
    if (this.activeLesson && isHuman) {
      this.lessonSolved = true;
      this._updateHUD();
      if (!this.prefs.completedLessons.includes(this.activeLesson.id)) {
        this.prefs.completedLessons.push(this.activeLesson.id);
        savePrefs(this.prefs);
        if (this.cloud.user) this._syncWithCloud('immediate');
      }
      this.sound.playLessonSuccess();
      const idx = LESSONS.findIndex((l) => l.id === this.activeLesson.id);
      const next = LESSONS[idx + 1] || null;
      const actions = [];
      if (next) {
        actions.push({ label: 'Próxima lição →', primary: true, onClick: () => this.startLesson(next) });
      }
      actions.push({ label: 'Voltar ao jogo', onClick: () => { this.activeLesson = null; if (!this._restoreSavedGame()) this.startNewGame(); } });
      this._showCoach({
        tag: 'Lição concluída!',
        variant: 'success',
        title: `Parabéns! (${move.san})`,
        lines: [this.activeLesson.success],
        actions,
      });
      return;
    }

    // Check game over
    if (this.chess.isGameOver()) {
      this._handleGameOver(move);
      return;
    }

    // Coach: track blunders/openings silently for dashboard metrics; only show popups when coachMode === 'on'
    const coachAuto = this.prefs.coachMode === 'on';
    if (isHuman && this.isVsAI) {
      const blunder = evaluatePlayerBlunder(this.chess.fen(), move, move.color);
      if (blunder && blunder.severity === 'warning' && this.matchStats) {
        this.matchStats.blunders += 1;
        this._saveCurrentGame();
      }
      if (coachAuto && blunder && blunder.severity === 'warning') {
        this.awaitingCoachDecision = true;
        this._updateHUD();
        this._showCoach({
          tag: 'Treinador · Aviso',
          variant: 'warning',
          title: blunder.title,
          lines: [blunder.message],
          actions: [
            { label: 'Desfazer lance', primary: true, onClick: () => { this.awaitingCoachDecision = false; this.undoMove(); } },
            { label: 'Continuar mesmo assim', onClick: () => { this.awaitingCoachDecision = false; this.dom.coachCard.hidden = true; this._triggerAIMove(); } },
          ],
        });
        return; // Pause briefly so dad can actually undo before the AI grabs his piece!
      }

      const op = detectOpening(this.uciHistory);
      if (op && op.name !== this.lastOpeningName && this.uciHistory.length <= 8) {
        this.lastOpeningName = op.name;
        this._saveCurrentGame();
        if (coachAuto) {
          this._showCoach({
            tag: 'Abertura identificada',
            title: op.name,
            lines: [op.tip],
            actions: [],
          });
        }
      }

      this._triggerAIMove();
    } else if (isHuman && !this.isVsAI) {
      const op = detectOpening(this.uciHistory);
      if (op && op.name !== this.lastOpeningName && this.uciHistory.length <= 8) {
        this.lastOpeningName = op.name;
        this._saveCurrentGame();
        if (coachAuto) {
          this._showCoach({ tag: 'Abertura', title: op.name, lines: [op.tip] });
        }
      }
      // Also remind PvP when hint/fen changes
      void fenBefore;
    }
    return true;
  }

  _pickFallbackMove() {
    const legal = this.chess.moves({ verbose: true });
    if (legal.length === 0) return null;
    return legal.find((m) => m.captured) || legal[Math.floor(Math.random() * legal.length)];
  }

  async _triggerAIMove() {
    if (this.chess.isGameOver() || this.activeLesson || this.aiThinking || this.busy) return;
    const token = this._gameToken;
    this.awaitingCoachDecision = false;
    this.aiThinking = true;
    this.scene.setAIThinking(true);
    this._updateHUD();

    try {
      // Brief pause so the reply feels composed without dragging on slow PCs
      const pauseMs = this.prefs.speedMode === 'fast' ? 0 : 100;
      if (pauseMs > 0) await new Promise((r) => setTimeout(r, pauseMs));
      if (token !== this._gameToken) return;

      let chosen = null;
      try {
        const res = await this.ai.getBestMove(this.chess.fen(), this.prefs.difficulty);
        if (token !== this._gameToken || res.cancelled) return;
        chosen = res.move || null;
      } catch (err) {
        console.error('AI worker failed, using fallback move:', err);
      }

      if (token !== this._gameToken || this.chess.isGameOver()) return;
      if (!chosen) chosen = this._pickFallbackMove();
      if (!chosen) return;

      this.aiThinking = false;
      this.scene.setAIThinking(false);
      const applied = await this._executeMove(chosen, false);
      if (applied === false && token === this._gameToken && !this.chess.isGameOver()) {
        const fallback = this._pickFallbackMove();
        if (fallback) await this._executeMove(fallback, false);
      }
    } catch (err) {
      console.error('AI move failed:', err);
    } finally {
      if (token === this._gameToken) {
        this.aiThinking = false;
        this.scene.setAIThinking(false);
        this._updateHUD();
      }
    }
  }

  undoMove() {
    if (this.busy) return;
    if (this.activeLesson) {
      this.startLesson(this.activeLesson);
      return;
    }
    if (this.isVsAI && !this._hasHumanMovedInCurrentGame()) return;
    if (this.chess.history().length === 0) return;

    this._gameToken++;
    this.ai.cancelAll();
    this.awaitingCoachDecision = false;
    this.aiThinking = false;
    this.scene.setAIThinking(false);
    this.scene.clearHint();
    this.scene.effects.clearAll();
    this.selectedSquare = null;
    this.scene.setSelection(null, []);
    this.dom.coachCard.hidden = true;
    if (!this.dom.modalGameOver.hidden) this.dom.modalGameOver.hidden = true;
    if (this.pendingPromo) {
      this.dom.modalPromo.hidden = true;
      this.pendingPromo = null;
    }

    if (this.matchStats) this.matchStats.undosUsed += 1;
    let didUndo = false;
    if (this.isVsAI) {
      // Undo back to the human's turn
      const undone1 = this.chess.undo();
      if (undone1) { this.uciHistory.pop(); didUndo = true; }
      if (this.chess.turn() !== this.playerColor && this.chess.history().length > 0) {
        const undone2 = this.chess.undo();
        if (undone2) { this.uciHistory.pop(); didUndo = true; }
      }
    } else {
      const undone = this.chess.undo();
      if (undone) { this.uciHistory.pop(); didUndo = true; }
    }
    if (!didUndo) return;

    this._gameRev = (this._gameRev || 0) + 1;
    this._saveCurrentGame({ syncDelayMs: 1200 });
    this.scene.syncBoard(this.chess.board());
    const hist = this.chess.history({ verbose: true });
    this._syncMarkers(hist[hist.length - 1] || null);
    this._updateHUD();
    if (this.isVsAI && this.chess.turn() !== this.playerColor && !this.chess.isGameOver()) {
      this._triggerAIMove();
    }
  }

  async requestHint() {
    if (this.busy || this.aiThinking || this.chess.isGameOver()) return;
    if (!this.activeLesson && this.prefs.coachMode === 'off') return;
    if (this.activeLesson) {
      this.scene.showHint(this.activeLesson.hintMove.from, this.activeLesson.hintMove.to);
      this._showCoach({
        tag: `Dica · ${this.activeLesson.category}`,
        title: this.activeLesson.title,
        lines: [this.activeLesson.goal, this.activeLesson.hintText],
      });
      return;
    }

    if (this.matchStats) {
      this.matchStats.hintsUsed += 1;
      this._saveCurrentGame();
    }
    this.dom.btnHint.disabled = true;
    this._showCoach({
      tag: 'Treinador',
      title: 'Analisando a posição...',
      lines: ['Buscando o melhor lance e preparando a explicação.'],
    });

    try {
      const fen = this.chess.fen();
      const res = await this.ai.analyze(fen, { topN: 3, depth: 3, timeMs: 650 });
      if (res.cancelled || !res.candidates || res.candidates.length === 0) return;
      const best = res.candidates[0];
      this.scene.showHint(best.from, best.to);
      const exp = explainMove(fen, best, best.score);
      this._showCoach({
        tag: `Dica · ${exp.tag}`,
        title: exp.title,
        lines: exp.reasons,
        actions: [
          {
            label: 'Jogar esta dica',
            primary: true,
            onClick: () => {
              this.dom.coachCard.hidden = true;
              this.scene.clearHint();
              this._executeMove({ from: best.from, to: best.to, promotion: best.promotion || undefined }, true);
            },
          },
          { label: 'Entendi', onClick: () => { this.dom.coachCard.hidden = true; } },
        ],
      });
    } catch (err) {
      console.error('Hint failed:', err);
      this.dom.coachCard.hidden = true;
    } finally {
      this.dom.btnHint.disabled = false;
    }
  }

  _showCoach({ tag = 'Treinador', title = '', lines = [], actions = [], variant = '' }) {
    this.dom.hoverPill.hidden = true;
    this.dom.coachCard.className = `coach-card${variant ? ` is-${variant}` : ''}`;
    this.dom.coachTag.textContent = tag;
    this.dom.coachTitle.textContent = title;
    this.dom.coachBody.innerHTML = '';
    for (const line of lines) {
      const p = document.createElement('p');
      p.textContent = line;
      this.dom.coachBody.appendChild(p);
    }
    this.dom.coachActions.innerHTML = '';
    for (const act of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = act.primary ? 'btn-primary' : 'btn-secondary';
      b.textContent = act.label;
      b.addEventListener('click', act.onClick);
      this.dom.coachActions.appendChild(b);
    }
    this.dom.coachCard.hidden = false;
  }

  _computeMaterial() {
    const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const count = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    for (const row of this.chess.board()) {
      for (const c of row) {
        if (c && c.type !== 'k') count[c.color][c.type]++;
      }
    }
    let wScore = 0;
    let bScore = 0;
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      wScore += count.w[t] * PIECE_VALUES[t];
      bScore += count.b[t] * PIECE_VALUES[t];
    }
    const lostByB = [];
    const lostByW = [];
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      for (let i = 0; i < Math.max(0, start[t] - count.b[t]); i++) lostByB.push(PIECE_GLYPHS.b[t]);
      for (let i = 0; i < Math.max(0, start[t] - count.w[t]); i++) lostByW.push(PIECE_GLYPHS.w[t]);
    }
    return { diff: wScore - bScore, lostByB, lostByW };
  }

  _syncMarkers(lastMove = null) {
    let checkSquare = null;
    if (this.chess.inCheck()) {
      const turn = this.chess.turn();
      for (const row of this.chess.board()) {
        for (const c of row) {
          if (c && c.type === 'k' && c.color === turn) checkSquare = c.square;
        }
      }
    }
    const { diff } = this._computeMaterial();
    this.scene.setBoardMarkers({
      lastMove: lastMove ? { from: lastMove.from, to: lastMove.to } : null,
      checkSquare,
      advantage: diff,
    });
  }

  _updateHUD() {
    const turn = this.chess.turn();
    const inCheck = this.chess.inCheck();
    const isOver = this.chess.isGameOver();
    this.dom.statusDot.className = `status-dot ${turn === 'w' ? 'is-white' : 'is-black'}`;
    this.dom.statusPill.classList.toggle('is-check', inCheck && !isOver);
    this.dom.statusPill.classList.toggle('is-thinking', this.aiThinking);

    if (isOver) {
      this.dom.statusText.textContent = this.chess.isCheckmate() ? 'Xeque-Mate!' : 'Empate';
    } else if (this.aiThinking) {
      this.dom.statusText.textContent = 'Computador pensando...';
    } else if (this.busy && this.isVsAI) {
      this.dom.statusText.textContent = turn === this.playerColor
        ? 'Computador jogando...'
        : 'Executando lance...';
    } else if (this.awaitingCoachDecision) {
      this.dom.statusText.textContent = 'Veja o aviso do Treinador para continuar';
    } else if (this.activeLesson) {
      this.dom.statusText.textContent = this.lessonSolved
        ? 'Lição concluída!'
        : `Lição · Jogam ${turn === 'w' ? 'Brancas' : 'Pretas'}`;
    } else if (this.isVsAI) {
      this.dom.statusText.textContent = turn === this.playerColor
        ? `${inCheck ? 'XEQUE! ' : ''}Sua vez — ${turn === 'w' ? 'Brancas' : 'Pretas'}`
        : `Vez do computador — ${turn === 'w' ? 'Brancas' : 'Pretas'}`;
    } else {
      this.dom.statusText.textContent = `${inCheck ? 'XEQUE! ' : ''}Vez das ${turn === 'w' ? 'Brancas' : 'Pretas'}`;
    }

    const { diff, lostByB, lostByW } = this._computeMaterial();
    if (diff !== 0 && !this.activeLesson) {
      const myDiff = this.playerColor === 'w' ? diff : -diff;
      this.dom.advantageBadge.textContent = myDiff > 0 ? `+${myDiff}` : `${myDiff}`;
      this.dom.advantageBadge.hidden = false;
    } else {
      this.dom.advantageBadge.hidden = true;
    }

    if (this.activeLesson) {
      this.dom.capturedBar.textContent = '';
    } else {
      this.dom.capturedBar.textContent = [lostByB.join(''), lostByW.join('')].filter(Boolean).join('   ');
    }

    const canUndo = this.activeLesson
      ? true
      : (this.isVsAI ? this._hasHumanMovedInCurrentGame() : this.chess.history().length > 0);
    this.dom.btnUndo.disabled = this.busy || !canUndo;
    this.dom.btnHint.hidden = !this.activeLesson && this.prefs.coachMode === 'off';
    this.dom.btnHint.disabled = this.busy || this.aiThinking || isOver;
  }

  _handleGameOver(lastMove) {
    let title = 'Empate';
    let desc = 'A partida terminou empatada.';
    let badge = '½';
    let soundType = 'draw';
    let result = 'draw';
    let reason = 'draw';

    if (this.chess.isCheckmate()) {
      reason = 'checkmate';
      const winner = lastMove.color;
      badge = winner === 'w' ? '♔' : '♚';
      const winnerName = this.theme.factions[winner].name;
      if (this.isVsAI) {
        if (winner === this.playerColor) {
          title = 'Vitória por Xeque-Mate!';
          desc = `Parabéns! ${winnerName} venceu a batalha com maestria.`;
          soundType = 'win';
          result = 'win';
        } else {
          title = 'Xeque-Mate';
          desc = `O computador (${winnerName}) venceu desta vez. Que tal uma revanche?`;
          soundType = 'loss';
          result = 'loss';
        }
      } else {
        title = `Vitória das ${winner === 'w' ? 'Brancas' : 'Pretas'}!`;
        desc = `${winnerName} aplicou xeque-mate.`;
        soundType = 'win';
      }
    } else if (this.chess.isStalemate()) {
      reason = 'stalemate';
      desc = 'Afogamento — o lado da vez não tem lances legais e não está em xeque.';
    } else if (this.chess.isInsufficientMaterial()) {
      reason = 'insufficient';
      desc = 'Material insuficiente para aplicar xeque-mate.';
    } else if (this.chess.isThreefoldRepetition()) {
      reason = 'repetition';
      desc = 'Empate por repetição da mesma posição três vezes.';
    } else if (typeof this.chess.isDrawByFiftyMoves === 'function' && this.chess.isDrawByFiftyMoves()) {
      reason = 'fifty';
      desc = 'Empate pela regra dos 50 lances sem captura ou movimento de peão.';
    }

    if (!this.activeLesson && !this._gameRecorded) {
      this._gameRecorded = true;
      this.prefs.stats = recordGame(this.prefs.stats, {
        isPvP: !this.isVsAI,
        result,
        reason,
        level: this.prefs.difficulty,
        playerColor: this.playerColor,
        moves: Math.ceil(this.chess.history().length / 2),
        captures: this.matchStats?.captures || 0,
        blunders: this.matchStats?.blunders || 0,
        hintsUsed: this.matchStats?.hintsUsed || 0,
        undosUsed: this.matchStats?.undosUsed || 0,
        opening: this.lastOpeningName,
        themeId: this.theme?.id,
        device: this.prefs.deviceLabel,
        durationSec: this._getMatchElapsedSec(),
      });
      this.prefs.savedGame = null;
      this.prefs.savedGameUpdatedAt = this._nextSavedGameAt();
      savePrefs(this.prefs);
      if (this.cloud.user) this._syncWithCloud('immediate');
    }

    this.sound.playGameOver(soundType);
    this.dom.gameoverBadge.textContent = badge;
    this.dom.gameoverTitle.textContent = title;
    this.dom.gameoverDesc.textContent = desc;
    this.openModal(this.dom.modalGameOver);
  }
}

window.__xadrez = new XadrezApp();
