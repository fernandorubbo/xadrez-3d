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
  recordOnlineGame,
  sanitizeDeviceLabel,
  sanitizePlayerName,
  sanitizeStats,
} from './engine/stats.js';
import { CloudSync, mergeCloudState } from './engine/cloudSync.js';
import {
  OnlineRoomClient,
  buildRoomUrl,
  buildWhatsAppShareUrl,
  clearRoomIdFromUrl,
  detectInAppBrowser,
  getRoomIdFromUrl,
  getRoomUpdatedAtMs,
  setRoomIdInUrl,
} from './engine/onlineRoom.js';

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
    playerName: typeof s.playerName === 'string' && s.playerName.trim() ? sanitizePlayerName(s.playerName, '') : '',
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
    this._onlineRound = 0;
    this._onlineAppliedPly = 0;
    this._onlineRoundRecorded = null;
    this._onlinePendingRoom = null;
    this._onlineInvite = null;
    this._onlineError = '';
    this._onlineBusy = false;
    this._onlineUndoToastPly = -1;
    this._onlineShowGuide = false;

    this.cloud = new CloudSync({
      onStatusChange: () => {
        this._renderSyncUI();
        if (this.dom?.modalOnline && !this.dom.modalOnline.hidden) this._renderOnlineModal();
      },
      onSyncNeeded: (reason) => this._syncWithCloud(reason),
    });
    this.online = new OnlineRoomClient({
      onRoomUpdate: (room, prev, myColor) => this._handleOnlineRoomUpdate(room, prev, myColor),
      onStatusChange: () => this._syncOnlineButtons(),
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
    this._syncOnlineButtons();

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

    // If opened from a WhatsApp room invite link (?sala=XXXX), open the invite screen immediately
    const initialSala = getRoomIdFromUrl();
    if (initialSala && this.online.isAvailable()) {
      this._openInviteByRoomId(initialSala);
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

  get isOnline() {
    return Boolean(this.online?.isActive);
  }

  get playerColor() {
    if (this.activeLesson) return this.activeLesson.playerColor;
    if (this.isOnline) return this.online.myColor;
    if (this.prefs.gameMode === 'ai-b') return 'b';
    return 'w';
  }

  get isVsAI() {
    return !this.activeLesson && !this.isOnline && this.prefs.gameMode !== 'pvp';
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
      btnOnline: $('btn-online'),
      onlineDot: $('online-dot'),
      btnDrawerOnline: $('btn-drawer-online'),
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
      modalOnline: $('modal-online'),
      onlineModalSub: $('online-modal-sub'),
      onlineContent: $('online-content'),
      modalPromo: $('modal-promo'),
      promoGrid: $('promo-grid'),
      modalGameOver: $('modal-gameover'),
      gameoverBadge: $('gameover-badge'),
      gameoverTitle: $('gameover-title'),
      gameoverDesc: $('gameover-desc'),
      btnGameOverNew: $('btn-gameover-new'),
      btnGameOverLeave: $('btn-gameover-leave'),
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
      if (this.isOnline) {
        if (!window.confirm('Sair da partida online atual para abrir as lições?')) return;
        this._leaveOnlineRoom({ restoreSolo: false });
      }
      this._renderLessonsModal();
      this.openModal(this.dom.modalLearn);
    });
    this.dom.btnStats?.addEventListener('click', () => {
      if (this.cloud.isAvailable() && !this.cloud.ready) this.cloud.preload();
      this._renderStatsModal();
      this.openModal(this.dom.modalStats);
    });
    const openOnlinePanel = () => {
      if (this.cloud.isAvailable() && !this.cloud.ready) this.cloud.preload();
      this.closeDrawer();
      this._onlineError = '';
      this._onlineShowGuide = false;
      this._openRoomsLoadedOnce = false;
      this._renderOnlineModal();
      this.openModal(this.dom.modalOnline);
    };
    this.dom.btnOnline?.addEventListener('click', openOnlinePanel);
    this.dom.btnDrawerOnline?.addEventListener('click', openOnlinePanel);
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
      if (this.isOnline) {
        this._onlineError = '';
        this._renderOnlineModal();
        this.openModal(this.dom.modalOnline);
        return;
      }
      const abandoned = this._recordAbandonmentIfNeeded();
      this.activeLesson = null;
      this.startNewGame({ animateCamera: true, forceSave: abandoned });
    });
    this.dom.btnGameOverNew.addEventListener('click', () => {
      if (this.isOnline) {
        this._requestOnlineRematch();
        return;
      }
      this.closeAllModals();
      this.activeLesson = null;
      this.startNewGame({ animateCamera: true });
    });
    this.dom.btnGameOverLeave?.addEventListener('click', () => {
      this.closeAllModals();
      this._leaveOnlineRoom({ restoreSolo: true });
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
      } else if (this.isOnline && this.online.room?.undoRequest && this._coachUndoKind === 'sent') {
        this._cancelOnlineUndo();
      } else if (this.isOnline && this.online.room?.undoRequest && this._coachUndoKind === 'received') {
        this._respondOnlineUndo(false);
      } else {
        this._coachUndoKind = null;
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
      if (this.isOnline) {
        if (!window.confirm('Sair da sala online para voltar ao modo local?')) return;
        this._leaveOnlineRoom({ restoreSolo: false });
      } else if (val === this.prefs.gameMode && !this.activeLesson) {
        return;
      }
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

    this.dom.groupDifficulty.hidden = this.isOnline || this.prefs.gameMode === 'pvp';
    const cur = DIFFICULTY_LEVELS.find((d) => d.level === this.prefs.difficulty) || DIFFICULTY_LEVELS[1];
    this.dom.diffReadout.textContent = `Nível ${cur.level} · ${cur.name}`;
    const opp = this.isOnline ? this.online.getOpponentInfo() : null;
    this.dom.levelChip.textContent = this.activeLesson
      ? `Lição ${this.activeLesson.title.split('.')[0]}/${LESSONS.length}`
      : this.isOnline
        ? (opp ? `Online · vs ${opp.name}` : 'Online · Aguardando')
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
    [this.dom.modalThemes, this.dom.modalGallery, this.dom.modalLearn, this.dom.modalStats, this.dom.modalOnline, this.dom.modalGameOver].forEach((m) => {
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

      ${(() => {
        const on = stats.online || { wins: 0, losses: 0, draws: 0, resigns: 0, games: [] };
        const onTotal = on.wins + on.losses + on.draws + on.resigns;
        if (onTotal === 0) return '';
        const onRows = on.games.slice(0, 8).map((g) => {
          const pillTxt = g.result === 'win'
            ? 'Vitória'
            : g.result === 'loss'
              ? 'Derrota'
              : g.result === 'resign'
                ? 'Desistência'
                : 'Empate';
          const sideTxt = g.playerColor === 'w' ? 'Brancas' : 'Pretas';
          const themeObj = THEMES.find((x) => x.id === g.themeId);
          const themeTxt = themeObj ? ` · ${escHtml(themeObj.name)}` : '';
          return `
            <div class="history-row">
              <span class="res-pill is-${escHtml(g.result)}">${pillTxt}</span>
              <span><strong>vs ${escHtml(g.opponent)}</strong> · ${sideTxt} · ${reasonLabel[g.reason] || 'Fim'} · ${g.moves} lances${themeTxt}</span>
              <span class="history-date">${fmtDate(g.ts)}</span>
            </div>
          `;
        }).join('');
        return `
          <section class="stats-panel">
            <div class="stats-panel-head">
              <h3>Partidas Online (Família)</h3>
              <small>Separado das estatísticas contra o computador · ${onTotal} ${onTotal === 1 ? 'partida' : 'partidas'}</small>
            </div>
            <div class="online-stats-kpis">
              <div class="online-stats-kpi"><span>Vitórias</span><strong>${on.wins}</strong></div>
              <div class="online-stats-kpi"><span>Derrotas</span><strong>${on.losses}</strong></div>
              <div class="online-stats-kpi"><span>Empates</span><strong>${on.draws}</strong></div>
              <div class="online-stats-kpi"><span>Desistências</span><strong>${on.resigns}</strong></div>
            </div>
            ${onRows ? `<div class="history-list">${onRows}</div>` : ''}
          </section>
        `;
      })()}

      <section class="stats-panel">
        <h3>Dicas para evoluir</h3>
        <div class="stats-tips-grid">${tipsHtml}</div>
      </section>

      <section class="stats-panel">
        <h3>Últimas partidas (contra o computador)</h3>
        ${recentHtml}
      </section>

      <div class="stats-footer">
        <small>${t.pvpGames ? `Partidas locais (2 Jogadores): ${t.pvpGames}` : 'Partidas contra o computador e online são salvas separadamente.'}</small>
        <button id="btn-stats-reset" class="btn-secondary" type="button" ${m.totalGames === 0 && t.pvpGames === 0 && ((stats.online?.wins || 0) + (stats.online?.losses || 0) + (stats.online?.draws || 0) + (stats.online?.resigns || 0)) === 0 ? 'disabled' : ''}>Zerar estatísticas</button>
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
      const inApp = detectInAppBrowser();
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
        ${inApp.isInApp ? this._renderInAppGuideHtml('Para entrar com o Google') : ''}
      `;
      this._bindCopyLinkInContainer(slot);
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
      if (nextPgn !== prevLocalPgn && !this.busy && !this.aiThinking && !this.activeLesson && !this.isOnline) {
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
    if (this.activeLesson || this.isOnline) return;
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
    if (this.isOnline) {
      if (this.online.room?.status !== 'playing') return;
      if (this.chess.turn() !== this.online.myColor) return;
    } else if (this.isVsAI && this.chess.turn() !== this.playerColor) {
      return;
    }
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

  _buildOnlineGameResult(lastMove) {
    if (!this.chess.isGameOver()) return null;
    if (this.chess.isCheckmate()) return { winner: lastMove.color, reason: 'checkmate' };
    if (this.chess.isStalemate()) return { winner: 'draw', reason: 'stalemate' };
    if (this.chess.isInsufficientMaterial()) return { winner: 'draw', reason: 'insufficient' };
    if (this.chess.isThreefoldRepetition()) return { winner: 'draw', reason: 'repetition' };
    if (typeof this.chess.isDrawByFiftyMoves === 'function' && this.chess.isDrawByFiftyMoves()) {
      return { winner: 'draw', reason: 'fifty' };
    }
    return { winner: 'draw', reason: 'draw' };
  }

  async _executeMove(moveInput, isHuman, { fromRemote = false } = {}) {
    const token = this._gameToken;
    const fenBefore = this.chess.fen();
    const expectedPly = this.chess.history().length;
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

    // Online local move: commit transactionally BEFORE playing animation so both boards stay authoritative!
    let onlineCommittedRoom = null;
    if (this.isOnline && !fromRemote) {
      this.busy = true;
      this._updateHUD();
      try {
        const gameResult = this._buildOnlineGameResult(move);
        this._onlineAppliedPly = expectedPly + 1;
        onlineCommittedRoom = await this.online.submitMove({
          expectedPly,
          expectedRound: this._onlineRound || this.online.room?.matchRound || 1,
          nextPgn: this.chess.pgn(),
          nextTurn: this.chess.turn(),
          lastMove: move,
          gameResult,
        });
      } catch (err) {
        this.chess.undo();
        this._onlineAppliedPly = expectedPly;
        this.busy = false;
        this.scene.syncBoard(this.chess.board());
        this._updateHUD();
        this.sound.playIllegal();
        const msg = err?.code === 'stale-turn'
          ? 'A posição foi atualizada. Tente novamente na sua vez.'
          : 'Não foi possível enviar o lance (verifique a internet) e tente novamente.';
        this._showCoach({ tag: 'Sala Online', variant: 'warning', title: 'Lance não enviado', lines: [msg] });
        return false;
      }
    } else if (this.isOnline && fromRemote) {
      this._onlineAppliedPly = expectedPly + 1;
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

    // Online mode post-move handling (never run AI or solo game-over recording)
    if (this.isOnline) {
      if (this.chess.isGameOver()) {
        const roomSnap = onlineCommittedRoom || this.online.room;
        if (roomSnap && roomSnap.status === 'finished' && roomSnap.result) {
          this._recordOnlineMatchResult(roomSnap, this.online.myColor);
          this._showOnlineGameOver(roomSnap, this.online.myColor);
        }
      }
      if (this._onlinePendingRoom) {
        const queued = this._onlinePendingRoom;
        this._onlinePendingRoom = null;
        this._applyOnlineSnapshot(queued.room, queued.prev, queued.myColor);
      }
      return true;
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
    if (this.isOnline) {
      if (this.online.room?.undoRequest?.by === this.online.myColor) {
        this._cancelOnlineUndo();
      } else {
        this._requestOnlineUndo();
      }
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
    if (this.isOnline) {
      if (!this.online.room?.allowHints) return;
      if (this.online.room?.status !== 'playing' || this.chess.turn() !== this.online.myColor) return;
    } else if (!this.activeLesson && this.prefs.coachMode === 'off') {
      return;
    }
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

  _showCoach({ tag = 'Treinador', title = '', lines = [], actions = [], variant = '', undoKind = null }) {
    this._coachUndoKind = undoKind;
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
    const isOnlineFinished = this.isOnline && this.online.room?.status === 'finished';
    const isOver = this.chess.isGameOver() || isOnlineFinished;
    this.dom.statusDot.className = `status-dot ${turn === 'w' ? 'is-white' : 'is-black'}`;
    this.dom.statusPill.classList.toggle('is-check', inCheck && !isOver);
    this.dom.statusPill.classList.toggle('is-thinking', this.aiThinking);

    if (this.isOnline) {
      const room = this.online.room;
      const opp = this.online.getOpponentInfo(room);
      const oppName = opp?.name || 'Adversário';
      if (room?.status === 'waiting') {
        this.dom.statusText.textContent = 'Sala criada · Aguardando…';
      } else if (room?.status === 'finished') {
        const res = room.result;
        if (!res || res.winner === 'draw') this.dom.statusText.textContent = 'Empate';
        else if (res.winner === this.online.myColor) this.dom.statusText.textContent = 'Você venceu!';
        else this.dom.statusText.textContent = `${oppName} venceu`;
      } else if (this.online.status === 'reconnecting') {
        this.dom.statusText.textContent = 'Reconectando…';
      } else if (turn === this.online.myColor) {
        this.dom.statusText.textContent = `${inCheck ? 'XEQUE! ' : ''}Sua vez · vs ${oppName}`;
      } else {
        this.dom.statusText.textContent = `Vez de ${oppName}…`;
      }
    } else if (isOver) {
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

    const myPendingUndo = this.isOnline
      && this.online.room?.status === 'playing'
      && this.online.room?.undoRequest?.by === this.online.myColor;
    const canUndo = this.activeLesson
      ? true
      : this.isOnline
        ? (this.online.room?.status === 'playing' && this.chess.history().length > 0 && (!this.online.room?.undoRequest || myPendingUndo))
        : (this.isVsAI ? this._hasHumanMovedInCurrentGame() : this.chess.history().length > 0);
    this.dom.btnUndo.disabled = this.busy || !canUndo;
    this.dom.btnUndo.title = myPendingUndo ? 'Cancelar pedido de desfazer' : 'Desfazer último lance';

    if (this.isOnline) {
      const allowHints = Boolean(this.online.room?.allowHints);
      this.dom.btnHint.hidden = !allowHints;
      this.dom.btnHint.disabled = this.busy || isOver || this.online.room?.status !== 'playing' || turn !== this.online.myColor;
    } else {
      this.dom.btnHint.hidden = !this.activeLesson && this.prefs.coachMode === 'off';
      this.dom.btnHint.disabled = this.busy || this.aiThinking || isOver;
    }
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
    this.dom.btnGameOverNew.textContent = 'Jogar Novamente';
    this.dom.btnGameOverNew.disabled = false;
    if (this.dom.btnGameOverLeave) this.dom.btnGameOverLeave.hidden = true;
    this.openModal(this.dom.modalGameOver);
  }

  /* =========================================================================
   *  ONLINE MULTIPLAYER (Família / WhatsApp — Firestore Realtime)
   * ========================================================================= */

  _syncOnlineButtons() {
    const avail = this.online.isAvailable();
    if (this.dom.btnOnline) {
      this.dom.btnOnline.hidden = !avail;
      this.dom.btnOnline.classList.toggle('is-online-active', this.isOnline);
    }
    if (this.dom.btnDrawerOnline) {
      this.dom.btnDrawerOnline.hidden = !avail;
      this.dom.btnDrawerOnline.textContent = this.isOnline
        ? '🌐 Sala Online ativa (ver opções)'
        : '🌐 Jogar Online à Distância (WhatsApp)';
    }
    if (this.dom.onlineDot) {
      this.dom.onlineDot.hidden = !this.isOnline;
      this.dom.onlineDot.classList.toggle('is-waiting', this.online.status === 'waiting');
      this.dom.onlineDot.classList.toggle('is-reconnecting', this.online.status === 'reconnecting' || this.online.status === 'error');
    }
    if (this.isOnline) {
      this._renderSettingsUI();
      this._updateHUD();
    }
  }

  _defaultPlayerName() {
    if (this.prefs.playerName) return this.prefs.playerName;
    if (this.cloud.user?.displayName) return sanitizePlayerName(this.cloud.user.displayName.split(' ')[0], '');
    return '';
  }

  _renderInAppGuideHtml(headline = 'Para abrir no navegador normal') {
    const info = detectInAppBrowser();
    const steps = info.os === 'ios'
      ? `
        <li>Toque no ícone de <strong>bússola (Safari)</strong> no canto inferior direito da tela.</li>
        <li>No Safari, toque em <strong>Entrar com Google</strong> normalmente.</li>
      `
      : `
        <li>Toque nos <strong>3 pontinhos (⋮)</strong> no canto superior direito da tela.</li>
        <li>Escolha <strong>Abrir no Chrome</strong> (ou <em>Abrir no navegador</em>).</li>
        <li>No Chrome, toque em <strong>Entrar com Google</strong> normalmente.</li>
      `;
    return `
      <div class="online-guide-box">
        <strong>📱 ${escHtml(headline)} (saindo do ${escHtml(info.appName || 'WhatsApp')})</strong>
        <ol>${steps}</ol>
        <button type="button" class="btn-secondary" data-copy-page-url>Copiar link desta página</button>
      </div>
    `;
  }

  _bindCopyLinkInContainer(container, urlOverride = '') {
    container?.querySelectorAll('[data-copy-page-url]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = urlOverride || (typeof location !== 'undefined' ? location.href : '');
        try {
          if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(target);
          btn.textContent = '✓ Link copiado!';
          setTimeout(() => { btn.textContent = 'Copiar link desta página'; }, 2200);
        } catch {
          window.prompt('Copie o link abaixo:', target);
        }
      });
    });
  }

  async _openInviteByRoomId(roomId) {
    this._onlineError = '';
    this._onlineInvite = { roomId, loading: true, room: null, myExistingColor: null };
    this._renderOnlineModal();
    this.openModal(this.dom.modalOnline);

    try {
      const info = await this.online.peekRoom(roomId);
      if (info.myExistingColor) {
        // Same device reopening its WhatsApp link -> rejoin immediately with zero friction!
        this._onlineInvite = null;
        await this._joinOnlineRoom(roomId, this._defaultPlayerName() || (info.myExistingColor === 'w' ? info.room.white?.name : info.room.black?.name) || 'Jogador');
        return;
      }
      this._onlineInvite = { roomId, loading: false, room: info.room, myExistingColor: null };
      this._renderOnlineModal();
    } catch (err) {
      this._onlineInvite = null;
      const code = err?.code || err?.message || '';
      if (code === 'room-expired') {
        clearRoomIdFromUrl();
        this._onlineError = 'Esta sala expirou (ficou mais de 7 dias sem jogadas) e foi excluída. Crie uma nova sala ou peça um novo link pelo WhatsApp.';
      } else if (code === 'room-not-found') {
        clearRoomIdFromUrl();
        this._onlineError = 'Esta sala já foi excluída ou não existe mais. Crie uma nova sala ou peça um novo link pelo WhatsApp.';
      } else {
        this._onlineError = 'Não foi possível abrir o convite agora. Verifique a internet e tente novamente.';
      }
      this._renderOnlineModal();
    }
  }

  _renderOnlineModal() {
    const el = this.dom.onlineContent;
    if (!el) return;
    const sub = this.dom.onlineModalSub;
    const errHtml = this._onlineError ? `<div class="online-error">${escHtml(this._onlineError)}</div>` : '';

    // 1. Invite landing card (Grandpa taps the WhatsApp link -> 1 giant green button, NO login!)
    if (this._onlineInvite && !this.isOnline) {
      const inv = this._onlineInvite;
      if (sub) sub.textContent = 'Você recebeu um convite para jogar à distância — não precisa fazer login.';
      if (inv.loading) {
        el.innerHTML = `<div class="online-status-banner is-waiting">Carregando convite da sala…</div>`;
        return;
      }
      const r = inv.room;
      const hostSeat = r.white || r.black;
      const hostName = hostSeat?.name || 'Alguém da família';
      const themeObj = THEMES.find((x) => x.id === r.themeId);
      const themeName = themeObj ? themeObj.name : 'Faroeste';
      const isFull = Boolean(r.white && r.black);
      const mySideTxt = !r.white ? 'Brancas' : 'Pretas';

      if (isFull) {
        el.innerHTML = `
          ${errHtml}
          <div class="online-invite-hero">
            <div class="invite-icon">♟️</div>
            <h3>Esta sala já está com 2 jogadores</h3>
            <p>${escHtml(r.white.name)} (Brancas) vs ${escHtml(r.black.name)} (Pretas).</p>
          </div>
          <button id="btn-online-dismiss-invite" class="btn-secondary" type="button">Voltar ao tabuleiro</button>
        `;
        el.querySelector('#btn-online-dismiss-invite')?.addEventListener('click', () => {
          this._onlineInvite = null;
          clearRoomIdFromUrl();
          this.closeAllModals();
        });
        return;
      }

      el.innerHTML = `
        ${errHtml}
        <div class="online-invite-hero">
          <div class="invite-icon">♟️</div>
          <h3>${escHtml(hostName)} te convidou para jogar!</h3>
          <p>Tema: <strong>${escHtml(themeName)}</strong> · Você joga de <strong>${mySideTxt}</strong>${r.allowHints ? ' · Dicas liberadas' : ''}</p>
        </div>
        <div class="online-field">
          <label for="online-guest-name">Seu nome (opcional)</label>
          <input id="online-guest-name" class="online-input" type="text" maxlength="24" placeholder="Ex.: Vô, Pai, Maria…" value="${escHtml(this._defaultPlayerName())}" />
        </div>
        <button id="btn-online-join-now" class="online-btn-big online-join-btn" type="button" ${this._onlineBusy ? 'disabled' : ''}>
          ${this._onlineBusy ? 'Entrando…' : '▶ Entrar na Partida'}
        </button>
        <button id="btn-online-cancel-invite" class="btn-secondary" type="button">Agora não</button>
      `;

      el.querySelector('#btn-online-join-now')?.addEventListener('click', () => {
        this.sound.unlock();
        const nameVal = el.querySelector('#online-guest-name')?.value || '';
        this._joinOnlineRoom(inv.roomId, nameVal);
      });
      el.querySelector('#btn-online-cancel-invite')?.addEventListener('click', () => {
        this._onlineInvite = null;
        clearRoomIdFromUrl();
        this.closeAllModals();
      });
      return;
    }

    // 2. Active room view (waiting for opponent, playing, or finished)
    if (this.isOnline && this.online.room) {
      const r = this.online.room;
      const myColor = this.online.myColor;
      const mySeat = this.online.getMyInfo(r, myColor);
      const oppSeat = this.online.getOpponentInfo(r, myColor);
      const roomUrl = buildRoomUrl(this.online.roomId);
      const themeObj = THEMES.find((x) => x.id === this.theme.id);
      const waUrl = buildWhatsAppShareUrl(roomUrl, mySeat?.name || 'Alguém', themeObj?.name || '');

      if (sub) sub.textContent = `Sala ${this.online.roomId} · Rodada ${r.matchRound || 1}${r.allowHints ? ' · Dicas liberadas' : ''}`;

      const banner = r.status === 'waiting'
        ? `<div class="online-status-banner is-waiting">Aguardando seu adversário tocar no link do WhatsApp…</div>`
        : r.status === 'finished'
          ? `<div class="online-status-banner">Partida encerrada — você pode propor uma revanche na mesma sala!</div>`
          : `<div class="online-status-banner">Partida em andamento · ${r.turn === myColor ? 'É a sua vez!' : `Vez de ${escHtml(oppSeat?.name || 'adversário')}`}</div>`;

      const iRequestedRematch = Boolean(r.rematch?.[myColor]);
      const oppRequestedRematch = Boolean(r.rematch?.[myColor === 'w' ? 'b' : 'w']);
      const rematchLabel = iRequestedRematch
        ? 'Aguardando revanche…'
        : oppRequestedRematch
          ? `Aceitar revanche de ${oppSeat?.name || 'adversário'}!`
          : 'Jogar Revanche';

      el.innerHTML = `
        ${errHtml}
        ${banner}
        <div class="online-room-summary">
          <div class="online-seat-card ${myColor === 'w' ? 'is-me' : ''}">
            <small>♔ Brancas${myColor === 'w' ? ' (Você)' : ''}</small>
            <strong>${escHtml(r.white?.name || 'Aguardando…')}</strong>
          </div>
          <div class="online-seat-card ${myColor === 'b' ? 'is-me' : ''}">
            <small>♚ Pretas${myColor === 'b' ? ' (Você)' : ''}</small>
            <strong>${escHtml(r.black?.name || 'Aguardando…')}</strong>
          </div>
        </div>
        ${r.status === 'waiting' || !oppSeat ? `
          <button id="btn-online-wa" class="online-btn-big online-wa-btn" type="button">
            📲 Enviar link no WhatsApp
          </button>
          <div class="online-link-box">
            <input type="text" class="online-input" readonly value="${escHtml(roomUrl)}" aria-label="Link da sala" />
            <button id="btn-online-copy" class="btn-secondary" type="button">Copiar</button>
          </div>
        ` : `
          <div class="online-link-box">
            <input type="text" class="online-input" readonly value="${escHtml(roomUrl)}" aria-label="Link da sala" />
            <button id="btn-online-copy" class="btn-secondary" type="button">Copiar link</button>
          </div>
        `}
        <div class="online-actions-row">
          ${r.status === 'playing' ? `<button id="btn-online-resign" class="btn-secondary" type="button">Desistir</button>` : ''}
          ${r.status === 'finished' ? `<button id="btn-online-rematch" class="btn-primary" type="button" ${iRequestedRematch ? 'disabled' : ''}>${escHtml(rematchLabel)}</button>` : ''}
          <button id="btn-online-leave" class="btn-secondary" type="button">Sair da Sala</button>
          ${(this.cloud.user || this.online._customAdapter) ? `<button id="btn-online-close-room" class="btn-secondary" type="button" title="Fechar e apagar esta sala">✕ Fechar sala</button>` : ''}
        </div>
      `;

      el.querySelector('#btn-online-wa')?.addEventListener('click', async () => {
        if (navigator.share) {
          try {
            await navigator.share({
              title: 'Xadrez 3D — Convite de Partida',
              text: `${mySeat?.name || 'Alguém'} te convidou para jogar Xadrez 3D!`,
              url: roomUrl,
            });
            return;
          } catch (err) {
            if (err?.name === 'AbortError') return;
          }
        }
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      });

      el.querySelector('#btn-online-copy')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        try {
          if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(roomUrl);
          btn.textContent = '✓ Copiado!';
          setTimeout(() => { btn.textContent = 'Copiar'; }, 2000);
        } catch {
          window.prompt('Copie o link da sala:', roomUrl);
        }
      });

      el.querySelector('#btn-online-resign')?.addEventListener('click', () => this._resignOnlineRoom());
      el.querySelector('#btn-online-rematch')?.addEventListener('click', () => this._requestOnlineRematch());
      el.querySelector('#btn-online-leave')?.addEventListener('click', () => {
        if (r.status === 'playing' && this.chess.history().length > 0) {
          if (!window.confirm('A partida está em andamento. Deseja apenas sair da sala agora? (Você pode voltar pelo mesmo link depois.)')) return;
        }
        this.closeAllModals();
        this._leaveOnlineRoom({ restoreSolo: true });
      });
      el.querySelector('#btn-online-close-room')?.addEventListener('click', async () => {
        if (!window.confirm(`Fechar e apagar permanentemente a sala ${this.online.roomId}?`)) return;
        const targetId = this.online.roomId;
        this.closeAllModals();
        await this._deleteRoomById(targetId, { leaveAfter: true });
      });
      return;
    }

    // 3. Create / Join Lobby (not currently in a room)
    if (sub) sub.textContent = 'Crie uma sala e envie o link no WhatsApp — quem recebe entra direto sem login.';
    const needsAuthForCreate = !this.online._customAdapter && !this.cloud.user;
    const inApp = detectInAppBrowser();
    const showGuide = inApp.isInApp || this._onlineShowGuide;

    const createBlock = needsAuthForCreate
      ? `
        <div class="online-invite-hero">
          <div class="invite-icon">🔒</div>
          <h3>Entre com o Google para criar uma sala</h3>
          <p>Apenas quem <strong>cria</strong> a sala precisa estar logado (protege seu Firebase). Quem <strong>recebe o link</strong> no WhatsApp entra sem login!</p>
        </div>
        ${showGuide ? this._renderInAppGuideHtml('Para conseguir entrar com o Google') : ''}
        <button id="btn-online-google-in" class="online-btn-big btn-primary" type="button" ${this.cloud.status === 'signing-in' ? 'disabled' : ''}>
          ${this.cloud.status === 'signing-in' ? 'Abrindo login do Google…' : 'Entrar com Google'}
        </button>
      `
      : `
        <div class="online-field">
          <label for="online-host-name">Seu nome na partida</label>
          <input id="online-host-name" class="online-input" type="text" maxlength="24" placeholder="Ex.: Julia, Fernando, Vô…" value="${escHtml(this._defaultPlayerName())}" />
        </div>
        <div class="online-field">
          <label>Escolha suas peças</label>
          <div class="segmented" id="seg-online-color">
            <button type="button" data-value="w" class="is-active">♔ Brancas</button>
            <button type="button" data-value="b">♚ Pretas</button>
            <button type="button" data-value="random">🎲 Aleatório</button>
          </div>
        </div>
        <label class="online-check-row">
          <input id="online-allow-hints" type="checkbox" />
          <span>Permitir botão de <strong>Dica</strong> nesta partida (modo treino)</span>
        </label>
        <button id="btn-online-create" class="online-btn-big online-wa-btn" type="button" ${this._onlineBusy ? 'disabled' : ''}>
          ${this._onlineBusy ? 'Criando sala…' : '🌐 Criar Sala e Gerar Link'}
        </button>
      `;

    const openRoomsHtml = needsAuthForCreate ? '' : this._renderOpenRoomsSectionHtml();

    el.innerHTML = `
      ${errHtml}
      ${createBlock}
      ${openRoomsHtml}
      <div class="online-field" style="margin-top:4px;padding-top:12px;border-top:1px solid var(--border)">
        <label for="online-join-code">Já recebeu um código de sala?</label>
        <div class="online-link-box">
          <input id="online-join-code" class="online-input" type="text" maxlength="12" placeholder="Ex.: K7M9P4X2" style="text-transform:uppercase" />
          <button id="btn-online-join-code" class="btn-secondary" type="button">Entrar</button>
        </div>
      </div>
    `;

    this._bindCopyLinkInContainer(el);
    this._bindOpenRoomsHandlers(el);

    if (!needsAuthForCreate && !this._openRoomsLoadedOnce && !this._openRoomsLoading) {
      this._refreshOpenRooms();
    }

    el.querySelector('#btn-online-google-in')?.addEventListener('click', () => {
      this.cloud.signIn().then((res) => {
        if (res && !res.ok && !res.cancelled && !res.preparing) {
          this._onlineShowGuide = true;
          this._onlineError = res.error || 'O navegador bloqueou o login. Siga o passo a passo acima para abrir no Chrome ou Safari.';
          this._renderOnlineModal();
        }
      });
    });

    let chosenColor = 'w';
    const segColor = el.querySelector('#seg-online-color');
    if (segColor) {
      this._bindSegmented(segColor, (val) => { chosenColor = val; });
    }

    el.querySelector('#btn-online-create')?.addEventListener('click', () => {
      const hostName = el.querySelector('#online-host-name')?.value || this._defaultPlayerName() || 'Jogador';
      const allowHints = Boolean(el.querySelector('#online-allow-hints')?.checked);
      this._createOnlineRoom({ hostName, hostColor: chosenColor, allowHints });
    });

    el.querySelector('#btn-online-join-code')?.addEventListener('click', () => {
      const raw = el.querySelector('#online-join-code')?.value || '';
      const code = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length < 8) {
        this._onlineError = 'Digite o código de 8 letras/números da sala (ou abra direto o link do WhatsApp).';
        this._renderOnlineModal();
        return;
      }
      this._openInviteByRoomId(code);
    });
  }

  _formatRelativeAgePt(tsMs) {
    if (!tsMs) return '';
    const diffSec = Math.max(0, Math.round((Date.now() - tsMs) / 1000));
    if (diffSec < 60) return 'agora';
    const m = Math.floor(diffSec / 60);
    if (m < 60) return `há ${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `há ${h}h`;
    const d = Math.floor(h / 24);
    return `há ${d} ${d === 1 ? 'dia' : 'dias'}`;
  }

  _renderOpenRoomsSectionHtml() {
    const list = Array.isArray(this._openRooms) ? this._openRooms : [];
    let body = '';
    if (this._openRoomsLoading) {
      body = `<p class="setting-hint" style="margin:0">Buscando salas abertas…</p>`;
    } else if (list.length === 0) {
      body = `<p class="setting-hint" style="margin:0">Nenhuma sala aberta no momento (salas inativas expiram em 7 dias).</p>`;
    } else {
      body = `<div class="online-rooms-list">${list.map(({ roomId, room }) => {
        const wName = room.white?.name || 'Aguardando…';
        const bName = room.black?.name || 'Aguardando…';
        const title = room.white && room.black
          ? `${wName} vs ${bName}`
          : `${room.white?.name || room.black?.name || 'Sala'} · aguardando`;
        const themeObj = THEMES.find((x) => x.id === room.themeId);
        const age = this._formatRelativeAgePt(getRoomUpdatedAtMs(room));
        const statusTxt = room.status === 'finished'
          ? 'Encerrada'
          : room.status === 'playing'
            ? `${room.ply || 0} lances`
            : 'Sem adversário';
        const subLine = [roomId, themeObj?.name || 'Faroeste', statusTxt, age].filter(Boolean).join(' · ');
        return `
          <div class="online-room-item">
            <div class="online-room-meta">
              <strong>${escHtml(title)}</strong>
              <small>${escHtml(subLine)}</small>
            </div>
            <div class="online-room-btns">
              <button type="button" class="online-room-open" data-open-room="${escHtml(roomId)}">Abrir</button>
              <button type="button" class="online-room-del" data-del-room="${escHtml(roomId)}" title="Fechar e apagar sala" aria-label="Fechar sala ${escHtml(roomId)}">✕</button>
            </div>
          </div>
        `;
      }).join('')}</div>`;
    }

    return `
      <div class="online-rooms-section">
        <div class="online-rooms-head">
          <strong>Salas abertas da família (${list.length})</strong>
          <button id="btn-online-refresh-rooms" class="btn-secondary" type="button" style="padding:4px 9px;font-size:12px" ${this._openRoomsLoading ? 'disabled' : ''}>Atualizar</button>
        </div>
        ${body}
      </div>
    `;
  }

  _bindOpenRoomsHandlers(container) {
    container.querySelector('#btn-online-refresh-rooms')?.addEventListener('click', () => {
      this._refreshOpenRooms();
    });
    container.querySelectorAll('[data-open-room]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.openRoom;
        if (id) this._openInviteByRoomId(id);
      });
    });
    container.querySelectorAll('[data-del-room]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delRoom;
        if (!id) return;
        if (!window.confirm(`Fechar e apagar a sala ${id}?`)) return;
        btn.disabled = true;
        await this._deleteRoomById(id, { leaveAfter: false });
      });
    });
  }

  async _refreshOpenRooms() {
    if (this._openRoomsLoading) return;
    this._openRoomsLoading = true;
    this._openRoomsLoadedOnce = true;
    if (!this.dom.modalOnline.hidden && !this.isOnline && !this._onlineInvite) this._renderOnlineModal();
    try {
      this._openRooms = await this.online.listRooms(20);
    } catch (err) {
      console.error('Failed to list open rooms:', err);
      this._openRooms = [];
    } finally {
      this._openRoomsLoading = false;
      if (!this.dom.modalOnline.hidden && !this.isOnline && !this._onlineInvite) this._renderOnlineModal();
    }
  }

  async _deleteRoomById(roomId, { leaveAfter = false } = {}) {
    try {
      await this.online.deleteRoom(roomId);
      if (Array.isArray(this._openRooms)) {
        this._openRooms = this._openRooms.filter((x) => x.roomId !== roomId);
      }
      if (leaveAfter) {
        this._leaveOnlineRoom({ restoreSolo: true });
      } else if (!this.dom.modalOnline.hidden) {
        this._renderOnlineModal();
      }
    } catch (err) {
      console.error('Failed to delete room:', err);
      this._onlineError = 'Não foi possível fechar a sala agora. Verifique se está conectado e tente novamente.';
      if (!this.dom.modalOnline.hidden) this._renderOnlineModal();
    }
  }

  async _createOnlineRoom({ hostName, hostColor, allowHints }) {
    if (this._onlineBusy) return;
    this._onlineBusy = true;
    this._onlineError = '';
    const cleanName = sanitizePlayerName(hostName, 'Jogador');
    this.prefs.playerName = cleanName;
    savePrefs(this.prefs);
    this._renderOnlineModal();

    try {
      const res = await this.online.createRoom({
        hostName: cleanName,
        hostColor,
        themeId: this.theme?.id || DEFAULT_THEME_ID,
        allowHints,
      });
      this._onlineBusy = false;
      setRoomIdInUrl(res.roomId);
      this._startOnlineSession(res.room, res.myColor, { applyRoomTheme: false });
      this._renderOnlineModal();
    } catch (err) {
      this._onlineBusy = false;
      this._onlineError = err?.code === 'permission-denied'
        ? 'Permissão negada no Firebase. Confirme que seu e-mail está autorizado e que as novas regras do Firestore (rooms) foram publicadas.'
        : 'Não foi possível criar a sala agora. Verifique sua conexão e tente novamente.';
      this._renderOnlineModal();
    }
  }

  async _joinOnlineRoom(roomId, guestName) {
    if (this._onlineBusy) return;
    this._onlineBusy = true;
    this._onlineError = '';
    const cleanName = sanitizePlayerName(guestName, 'Convidado');
    if (guestName && guestName.trim()) {
      this.prefs.playerName = cleanName;
      savePrefs(this.prefs);
    }
    this._renderOnlineModal();

    try {
      const res = await this.online.joinRoom(roomId, { guestName: cleanName });
      this._onlineBusy = false;
      this._onlineInvite = null;
      setRoomIdInUrl(res.roomId);
      this._startOnlineSession(res.room, res.myColor, { applyRoomTheme: !res.reconnected });
      this.closeAllModals();
      const opp = this.online.getOpponentInfo(res.room, res.myColor);
      if (res.room.status === 'playing') {
        this._showCoach({
          tag: 'Partida Online',
          variant: 'success',
          title: `Conectado contra ${opp?.name || 'adversário'}!`,
          lines: [
            `Você joga de ${res.myColor === 'w' ? 'Brancas' : 'Pretas'}. ${res.room.turn === res.myColor ? 'É a sua vez!' : `Aguardando ${opp?.name || 'adversário'} jogar…`}`,
          ],
        });
      }
    } catch (err) {
      this._onlineBusy = false;
      if (err?.code === 'room-expired') {
        clearRoomIdFromUrl();
        this._onlineError = 'Esta sala expirou (ficou mais de 7 dias sem jogadas) e foi excluída. Crie uma nova sala ou peça um novo link pelo WhatsApp.';
      } else {
        this._onlineError = err?.code === 'room-full'
          ? 'Esta sala já está cheia com 2 jogadores.'
          : err?.code === 'room-not-found'
            ? 'Esta sala já foi excluída ou não existe mais. Crie uma nova sala ou peça um novo link pelo WhatsApp.'
            : err?.code === 'permission-denied'
              ? 'As regras de sala online ainda não foram publicadas no console do Firebase.'
              : 'Não foi possível entrar na sala agora. Tente novamente.';
      }
      this._renderOnlineModal();
    }
  }

  _startOnlineSession(room, myColor, { applyRoomTheme = true } = {}) {
    this._gameToken++;
    this.ai.cancelAll();
    this.awaitingCoachDecision = false;
    this.aiThinking = false;
    this.scene.setAIThinking(false);
    this.busy = false;
    this.activeLesson = null;
    this.lessonSolved = false;
    this.selectedSquare = null;
    this.dom.coachCard.hidden = true;
    this.scene.clearHint();
    this.scene.effects.clearAll();

    if (applyRoomTheme && room.themeId && room.themeId !== this.theme?.id && THEMES.some((t) => t.id === room.themeId)) {
      this.switchTheme(room.themeId);
    }

    const tmp = new Chess();
    if (room.pgn) {
      try { tmp.loadPgn(room.pgn); } catch {}
    }
    this.chess = tmp;
    const hist = tmp.history({ verbose: true });
    this.uciHistory = hist.map((m) => m.from + m.to + (m.promotion || ''));
    this._onlineRound = room.matchRound || 1;
    this._onlineAppliedPly = hist.length;
    this._onlineRoundRecorded = null;
    this._onlinePendingRoom = null;
    this._onlineUndoToastPly = -1;
    this._onlineUndoSelfCanceled = false;
    this._coachUndoKind = null;
    this.matchStats = this._newMatchStats();

    this.scene.syncBoard(this.chess.board());
    this.scene.setSelection(null, []);
    this.scene.setOrientation(myColor, true);
    this._syncMarkers(hist[hist.length - 1] || null);
    this._syncOnlineButtons();
    this._renderSettingsUI();
    this._updateHUD();

    if (room.status === 'finished' && room.result) {
      this._recordOnlineMatchResult(room, myColor);
      this._showOnlineGameOver(room, myColor);
    } else if (room.undoRequest && room.status === 'playing') {
      if (room.undoRequest.by !== myColor) {
        this._onlineUndoToastPly = room.undoRequest.atPly;
        this._showOnlineUndoPrompt(room, myColor);
      } else {
        this._showOnlineUndoSentCard(room, myColor);
      }
    }
  }

  _handleOnlineRoomUpdate(room, prevRoom, myColor) {
    if (!this.isOnline) return;
    if (this.busy) {
      this._onlinePendingRoom = { room, prev: prevRoom, myColor };
      return;
    }
    this._applyOnlineSnapshot(room, prevRoom, myColor);
  }

  async _applyOnlineSnapshot(room, prevRoom, myColor) {
    if (!this.isOnline || !room) return;

    // 1. Rematch started a new round (colors swapped automatically!)
    if ((room.matchRound || 1) !== this._onlineRound) {
      this.closeAllModals();
      this._startOnlineSession(room, myColor, { applyRoomTheme: false });
      const opp = this.online.getOpponentInfo(room, myColor);
      this._showCoach({
        tag: `Revanche · Rodada ${room.matchRound}`,
        variant: 'success',
        title: `Você agora joga de ${myColor === 'w' ? 'Brancas' : 'Pretas'}!`,
        lines: [room.turn === myColor ? 'É a sua vez de começar!' : `Aguardando ${opp?.name || 'adversário'} fazer o primeiro lance…`],
      });
      return;
    }

    // 2. Guest just joined our waiting room!
    if (prevRoom?.status === 'waiting' && room.status === 'playing') {
      if (!this.dom.modalOnline.hidden) this.closeAllModals();
      this.sound.playSelect(myColor);
      const opp = this.online.getOpponentInfo(room, myColor);
      this._showCoach({
        tag: 'Partida Online',
        variant: 'success',
        title: `${opp?.name || 'Adversário'} entrou na sala!`,
        lines: [room.turn === myColor ? 'Sua vez de jogar.' : `Vez de ${opp?.name || 'adversário'}.`],
      });
    }

    // 3. Remote move(s) arrived!
    const remotePly = Number(room.ply) || 0;
    const prevAppliedPly = this._onlineAppliedPly;
    if (remotePly === this._onlineAppliedPly + 1 && room.lastMove) {
      await this._executeMove(
        { from: room.lastMove.from, to: room.lastMove.to, promotion: room.lastMove.promotion || undefined },
        false,
        { fromRemote: true }
      );
    } else if (remotePly !== this._onlineAppliedPly) {
      // Multi-move catch-up (e.g. after screen unlock) OR agreed undo rollback!
      const wasUndo = remotePly < this._onlineAppliedPly;
      const tmp = new Chess();
      if (room.pgn) {
        try { tmp.loadPgn(room.pgn); } catch {}
      }
      this.chess = tmp;
      const hist = tmp.history({ verbose: true });
      this.uciHistory = hist.map((m) => m.from + m.to + (m.promotion || ''));
      this._onlineAppliedPly = hist.length;
      this.selectedSquare = null;
      this.scene.setSelection(null, []);
      this.scene.clearHint();
      this.scene.syncBoard(this.chess.board());
      this._syncMarkers(hist[hist.length - 1] || null);
      if (wasUndo) {
        this._onlineUndoToastPly = -1;
        this._onlineUndoSelfCanceled = false;
        this._showCoach({
          tag: 'Desfazer aceito',
          variant: 'success',
          title: 'Último lance desfeito!',
          lines: [this.chess.turn() === myColor ? 'Agora é a sua vez.' : 'Vez do adversário.'],
        });
      }
    }

    // 4. Undo request prompt (or decline/cancel notifications)
    if (room.undoRequest && room.status === 'playing') {
      if (room.undoRequest.by !== myColor && this._onlineUndoToastPly !== room.undoRequest.atPly) {
        this._onlineUndoToastPly = room.undoRequest.atPly;
        this._showOnlineUndoPrompt(room, myColor);
      }
    } else {
      if (
        prevRoom?.undoRequest?.by === myColor
        && !room.undoRequest
        && room.status === 'playing'
        && remotePly === prevAppliedPly
      ) {
        if (this._onlineUndoSelfCanceled) {
          this._onlineUndoSelfCanceled = false;
        } else {
          const opp = this.online.getOpponentInfo(room, myColor);
          this._showCoach({
            tag: 'Desfazer recusado',
            variant: 'warning',
            title: `${opp?.name || 'Adversário'} recusou o pedido de desfazer`,
            lines: [this.chess.turn() === myColor ? 'A partida continua — é a sua vez.' : `A partida continua — vez de ${opp?.name || 'adversário'}.`],
          });
        }
      } else if (
        prevRoom?.undoRequest
        && prevRoom.undoRequest.by !== myColor
        && !room.undoRequest
        && room.status === 'playing'
        && remotePly === prevAppliedPly
        && this._coachUndoKind === 'received'
      ) {
        const opp = this.online.getOpponentInfo(room, myColor);
        this._showCoach({
          tag: 'Pedido cancelado',
          title: `${opp?.name || 'Adversário'} cancelou o pedido de desfazer`,
          lines: [this.chess.turn() === myColor ? 'A partida continua — é a sua vez.' : `A partida continua — vez de ${opp?.name || 'adversário'}.`],
        });
      }
      this._onlineUndoToastPly = -1;
    }

    // 4b. Two-party checkmate/draw confirmation (verified automatically by local chess.js!)
    if (room.pendingOutcome && room.status === 'playing' && room.pendingOutcome.proposedBy !== myColor) {
      const hist = this.chess.history({ verbose: true });
      const last = hist[hist.length - 1] || null;
      const localRes = last ? this._buildOnlineGameResult(last) : null;
      const matches = Boolean(
        localRes
        && localRes.winner === room.pendingOutcome.winner
        && localRes.reason === room.pendingOutcome.reason
        && hist.length === room.pendingOutcome.atPly
      );
      this.online.confirmOutcome({ accept: matches, expectedRound: this._onlineRound }).catch((err) => {
        console.error('Online outcome confirmation failed:', err);
      });
    }

    // 5. Finished (e.g. resignation or confirmed checkmate/draw) or rematch status updated
    if (room.status === 'finished' && room.result) {
      this._recordOnlineMatchResult(room, myColor);
      if (this.dom.modalGameOver.hidden || prevRoom?.status !== 'finished') {
        this._showOnlineGameOver(room, myColor);
      } else {
        this._updateOnlineGameOverButtons(room, myColor);
      }
    }

    if (!this.dom.modalOnline.hidden) this._renderOnlineModal();
    this._syncOnlineButtons();
    this._renderSettingsUI();
    this._updateHUD();
  }

  _showOnlineUndoSentCard(room = this.online.room, myColor = this.online.myColor) {
    const opp = this.online.getOpponentInfo(room, myColor);
    this._showCoach({
      tag: 'Pedido enviado',
      title: 'Pedido para desfazer enviado',
      lines: [`Aguardando ${opp?.name || 'adversário'} aceitar ou recusar…`],
      actions: [
        { label: 'Cancelar pedido', onClick: () => this._cancelOnlineUndo() },
      ],
      undoKind: 'sent',
    });
  }

  async _requestOnlineUndo() {
    if (!this.isOnline || !this.online.room) return;
    const ply = this.chess.history().length;
    if (ply <= 0 || this.online.room.status !== 'playing' || this.online.room.undoRequest) return;
    this.dom.btnUndo.disabled = true;
    try {
      await this.online.requestUndo({ atPly: ply, expectedRound: this._onlineRound });
      this._onlineUndoSelfCanceled = false;
      this._showOnlineUndoSentCard();
      this._updateHUD();
    } catch (err) {
      console.error('Online undo request failed:', err);
      this._showCoach({
        tag: 'Desfazer',
        variant: 'warning',
        title: 'Não foi possível pedir para desfazer agora',
        lines: ['Verifique a conexão e tente novamente em alguns instantes.'],
      });
      this._updateHUD();
    }
  }

  async _cancelOnlineUndo() {
    if (!this.isOnline || !this.online.room) return;
    this._coachUndoKind = null;
    this.dom.coachCard.hidden = true;
    this._onlineUndoSelfCanceled = true;
    try {
      await this.online.cancelUndo({ expectedRound: this._onlineRound });
      this._showCoach({
        tag: 'Pedido cancelado',
        title: 'Pedido de desfazer cancelado',
        lines: ['A partida continua normalmente.'],
      });
      this._updateHUD();
    } catch (err) {
      console.error('Online undo cancel failed:', err);
      this._onlineUndoSelfCanceled = false;
      this._showCoach({
        tag: 'Desfazer',
        variant: 'warning',
        title: 'Não foi possível cancelar o pedido agora',
        lines: ['Verifique a conexão e tente novamente.'],
      });
      this._updateHUD();
    }
  }

  _showOnlineUndoPrompt(room, myColor) {
    const opp = this.online.getOpponentInfo(room, myColor);
    this._showCoach({
      tag: 'Pedido de Desfazer',
      variant: 'warning',
      title: `${opp?.name || 'Adversário'} quer desfazer o último lance`,
      lines: ['Se você aceitar, os dois tabuleiros voltam 1 lance juntos.'],
      actions: [
        { label: 'Aceitar', primary: true, onClick: () => this._respondOnlineUndo(true) },
        { label: 'Recusar', onClick: () => this._respondOnlineUndo(false) },
      ],
      undoKind: 'received',
    });
  }

  async _respondOnlineUndo(accept) {
    if (!this.isOnline || !this.online.room) return;
    this._coachUndoKind = null;
    this.dom.coachCard.hidden = true;
    try {
      if (!accept) {
        await this.online.respondUndo({ accept: false, expectedRound: this._onlineRound });
        return;
      }
      const tmp = new Chess();
      if (this.online.room.pgn) tmp.loadPgn(this.online.room.pgn);
      const undone = tmp.undo();
      if (!undone) {
        await this.online.respondUndo({ accept: false, expectedRound: this._onlineRound });
        return;
      }
      const hist = tmp.history({ verbose: true });
      const prev = hist[hist.length - 1] || null;
      await this.online.respondUndo({
        accept: true,
        nextPgn: hist.length === 0 ? '' : tmp.pgn(),
        nextTurn: tmp.turn(),
        nextPly: hist.length,
        nextLastMove: prev ? { from: prev.from, to: prev.to, promotion: prev.promotion || null, san: prev.san, color: prev.color, ply: hist.length } : null,
        expectedRound: this._onlineRound,
      });
    } catch (err) {
      console.error('Online undo response failed:', err);
      this._onlineUndoToastPly = -1;
      this._showCoach({
        tag: 'Desfazer',
        variant: 'warning',
        title: 'Não foi possível responder ao pedido de desfazer',
        lines: ['Tente novamente em alguns instantes.'],
      });
    }
  }

  async _resignOnlineRoom() {
    if (!this.isOnline || this.online.room?.status !== 'playing') return;
    if (!window.confirm('Tem certeza que deseja desistir desta partida online?')) return;
    this.closeAllModals();
    try {
      await this.online.resign({ expectedRound: this._onlineRound });
    } catch (err) {
      console.error('Online resign failed:', err);
    }
  }

  async _requestOnlineRematch() {
    if (!this.isOnline || this.online.room?.status !== 'finished') return;
    this.dom.btnGameOverNew.disabled = true;
    this.dom.btnGameOverNew.textContent = 'Aguardando revanche…';
    try {
      await this.online.requestRematch({ expectedRound: this._onlineRound });
    } catch (err) {
      console.error('Online rematch failed:', err);
      this._updateOnlineGameOverButtons(this.online.room, this.online.myColor);
    }
  }

  _recordOnlineMatchResult(room, myColor) {
    const roundKey = `${this.online.roomId}-r${room.matchRound || 1}`;
    if (this._onlineRoundRecorded === roundKey || !room.result) return;
    this._onlineRoundRecorded = roundKey;

    const opp = this.online.getOpponentInfo(room, myColor);
    const res = room.result;
    let myResult = 'draw';
    if (res.winner === myColor) myResult = 'win';
    else if (res.winner === 'draw') myResult = 'draw';
    else if (res.reason === 'resign' && res.resignedBy === myColor) myResult = 'resign';
    else myResult = 'loss';

    this.prefs.stats = recordOnlineGame(this.prefs.stats, {
      id: `online-${roundKey}`,
      ts: Date.now(),
      opponent: opp?.name || 'Adversário',
      result: myResult,
      reason: res.reason || 'draw',
      playerColor: myColor,
      moves: Math.ceil((Number(room.ply) || this.chess.history().length) / 2),
      themeId: this.theme?.id || room.themeId || 'faroeste',
      durationSec: this._getMatchElapsedSec(),
    });
    savePrefs(this.prefs);
    if (this.cloud.user) this._syncWithCloud('immediate');
  }

  _updateOnlineGameOverButtons(room, myColor) {
    const opp = this.online.getOpponentInfo(room, myColor);
    const iAsked = Boolean(room?.rematch?.[myColor]);
    const oppAsked = Boolean(room?.rematch?.[myColor === 'w' ? 'b' : 'w']);
    this.dom.btnGameOverNew.textContent = iAsked
      ? `Aguardando ${opp?.name || 'adversário'}…`
      : oppAsked
        ? `Aceitar Revanche de ${opp?.name || 'adversário'}!`
        : 'Jogar Revanche';
    this.dom.btnGameOverNew.disabled = iAsked;
    if (this.dom.btnGameOverLeave) this.dom.btnGameOverLeave.hidden = false;
  }

  _showOnlineGameOver(room, myColor) {
    const opp = this.online.getOpponentInfo(room, myColor);
    const oppName = opp?.name || 'Adversário';
    const res = room.result || { winner: 'draw', reason: 'draw' };
    let title = 'Empate';
    let desc = 'A partida online terminou empatada.';
    let badge = '½';
    let soundType = 'draw';

    if (res.winner === myColor) {
      badge = myColor === 'w' ? '♔' : '♚';
      soundType = 'win';
      title = res.reason === 'resign' ? 'Vitória por Desistência!' : 'Vitória por Xeque-Mate!';
      desc = res.reason === 'resign'
        ? `${oppName} desistiu da partida. Que tal uma revanche trocando as cores?`
        : `Parabéns! Você venceu ${oppName} com maestria.`;
    } else if (res.winner && res.winner !== 'draw') {
      badge = res.winner === 'w' ? '♔' : '♚';
      soundType = 'loss';
      title = res.reason === 'resign' ? 'Você desistiu' : `${oppName} venceu!`;
      desc = res.reason === 'resign'
        ? `Vitória registrada para ${oppName}. Quer jogar uma revanche?`
        : `${oppName} aplicou xeque-mate desta vez. Que tal uma revanche?`;
    }

    this.sound.playGameOver(soundType);
    this.dom.gameoverBadge.textContent = badge;
    this.dom.gameoverTitle.textContent = title;
    this.dom.gameoverDesc.textContent = desc;
    this._updateOnlineGameOverButtons(room, myColor);
    this.openModal(this.dom.modalGameOver);
  }

  _leaveOnlineRoom({ restoreSolo = true } = {}) {
    this._onlineInvite = null;
    this._onlinePendingRoom = null;
    this._onlineRound = 0;
    this._onlineAppliedPly = 0;
    this._onlineRoundRecorded = null;
    this._onlineUndoToastPly = -1;
    this._onlineError = '';
    this.online.leave();
    clearRoomIdFromUrl();
    this.dom.coachCard.hidden = true;
    this._syncOnlineButtons();
    if (restoreSolo) {
      if (!this._restoreSavedGame()) {
        this.startNewGame({ animateCamera: true, clearSaved: false });
      }
    } else {
      this._renderSettingsUI();
      this._updateHUD();
    }
  }
}

window.__xadrez = new XadrezApp();

