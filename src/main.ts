import './styles.css';
import * as THREE from 'three';
import {
  QUALITY_PRESETS,
  detectDefaultQuality,
  detectIsMobile,
  type QualityTierId,
} from './config/quality';
import { BIOME_LABELS, WorldManager } from './world/worldManager';
import { RailwayOperations } from './world/operations';
import { collectHorizonMarkers } from './world/operationsLogic';
import type { CabControlId } from './train/cab';
import { TrainController } from './train/trainController';
import { SteamAudioEngine } from './audio/index';
import { DrivingHud, type CameraMode } from './ui/hud';
import { PhotoModeOverlay } from './ui/photoMode';
import { LogbookModal } from './ui/logbook';
import { DepotModal } from './ui/depot';
import { RouteMapModal } from './ui/routeMap';
import { AccessibilityModal } from './ui/accessibility';
import { ResultsModal } from './ui/resultsModal';
import { PauseMenu } from './ui/pauseMenu';
import { CallumFireman, shouldShowCutoffTip } from './career/fireman';
import { HighlandMoments, type MomentsCallbacks } from './career/moments';
import { getFullLevelById, getNextFullLevel } from './game/levels/index';
import type { LevelDef } from './game/levelTypes';
import type { CareerRunDef, LocoSpec, UpgradeLevels } from './career/runs';
import { clamp, wrapMod } from './world/noise';
import { formatMMSS } from './core/time';
import { EventBus, type GameEvents } from './core/events';
import type { GameLifecycle } from './core/lifecycle';
import { CAM_ORDER, CameraRig } from './app/cameraRig';
import { InputBinder } from './app/inputBinder';
import { GameSession } from './app/session';
import { DevTools } from './app/devTools';

function setLoading(text: string, pct: number): void {
  const s = document.getElementById('loading-status');
  const f = document.getElementById('loading-fill');
  if (s) s.textContent = text;
  if (f) f.style.width = `${pct}%`;
}

/**
 * Top-level game orchestrator with explicit init / update(dt) / render / reset / destroy lifecycle.
 */
class HighlandSteamApp implements GameLifecycle {
  private readonly canvas: HTMLCanvasElement;
  private readonly isMobile: boolean;
  private readonly devMode: boolean;

  private qualityId: QualityTierId;
  private quality: (typeof QUALITY_PRESETS)[QualityTierId];

  private readonly bus = new EventBus<GameEvents>();
  private readonly world = new WorldManager();
  private train!: TrainController;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;

  private get route() { return this.world.route; }
  private get atmosphere() { return this.world.atmosphere; }
  private get weather() { return this.world.weather; }
  private get physics() { return this.train.physics; }
  private get controls() { return this.train.controls; }
  private get cab() { return this.train.cab; }
  private get consist() { return this.train.consist; }

  public get simTimeScale(): number { return this.train ? this.train.simTimeScale : 1.0; }
  public set simTimeScale(scale: number) { this.train?.setSimTimeScale(scale); }

  private operations!: RailwayOperations;
  private audio!: SteamAudioEngine;
  private callum!: CallumFireman;
  private moments!: HighlandMoments;
  private session!: GameSession;
  private cameraRig!: CameraRig;
  private inputBinder!: InputBinder;
  private devTools!: DevTools;

  private hud!: DrivingHud;
  private photoMode!: PhotoModeOverlay;
  private logbook!: LogbookModal;
  private depot!: DepotModal;
  private routeMap!: RouteMapModal;
  private accessibility!: AccessibilityModal;
  private resultsModal!: ResultsModal;
  private pauseMenu!: PauseMenu;
  private momentCallbacks!: MomentsCallbacks;
  private pendingNextLevel: LevelDef | null = null;

  private contextLost = false;
  private isPaused = false;
  private reducedMotion = false;
  private readonly captionCooldowns = new Map<string, number>();
  private rafId: number | null = null;
  private destroyed = false;
  private loaderTimer: number | null = null;
  private titleCurtainOpen = false;
  private titleCurtainEl: HTMLElement | null = null;
  private titleCurtainTimer: number | null = null;
  private onTitleKeyDown: ((e: KeyboardEvent) => void) | null = null;

  private readonly clock = new THREE.Clock();
  private readonly tmpToCam = new THREE.Vector3();

  private fpsFrames = 0;
  private lastFpsTime = performance.now();
  private currentFps = 60;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isMobile = detectIsMobile();
    this.devMode = new URLSearchParams(window.location.search).get('dev') === '1';
    this.qualityId = detectDefaultQuality();
    this.quality = QUALITY_PRESETS[this.qualityId];
  }

  public async init(): Promise<void> {
    const qParam = new URLSearchParams(window.location.search).get('quality') as QualityTierId | null;
    if (qParam && qParam in QUALITY_PRESETS) {
      this.qualityId = qParam;
      this.quality = QUALITY_PRESETS[qParam];
    }

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.quality.antialias,
      powerPreference: 'high-performance',
    });
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = this.qualityId === 'high' || this.qualityId === 'medium';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.18, this.quality.cameraFar);

    await this.world.init(this.renderer, this.scene, this.camera, this.qualityId, this.isMobile, setLoading);
    const textures = this.world.textures!;

    setLoading('Erecting semaphores, speed boards & stopping zones…', 82);
    this.session = new GameSession(this.route);
    this.operations = new RailwayOperations(this.route, {
      load: () => this.session.getOperationsSaveData(),
      save: (d) => this.session.syncOperationsSaveData(d),
    });
    this.scene.add(this.operations.group);

    setLoading('Assembling Highland No. 42, valve gear, cab & carriages…', 94);
    const startS = this.route.stations[0].s;
    this.audio = new SteamAudioEngine();
    this.callum = new CallumFireman();
    this.moments = new HighlandMoments(this.route);
    this.scene.add(this.moments.group);
    this.cameraRig = new CameraRig(this.route, startS);

    this.bus.on('audio:unlock', () => this.audio.unlock());
    this.bus.on('train:shovel', () => this.audio.playShovelCoal());
    this.bus.on('ui:toast', ({ text, kind, durationSec }) => this.operations.showToast(text, kind, durationSec));
    this.bus.on('callum:speak', ({ line }) => this.sayCallum(line));

    this.train = new TrainController({
      bus: this.bus,
      route: this.route,
      scene: this.scene,
      textures,
      qualityId: this.qualityId,
      startS,
      callbacks: {
        onRequestProSteam: () => {
          if (!this.accessibility.settings.proSteam) this.accessibility.setProSteam(true);
        },
        onModeCycle: () => this.cycleDrivingMode(),
        onModeChangeToast: (mode) => {
          this.hud.setModeVisual(mode, this.callum.mode);
          if (mode === 'driver' && this.controls.modernCore) {
            this.operations.showToast('Modern Core — 5 controls active (auto cutoff & damper, real slip).', 'info', 3.0);
          } else if (mode === 'easy') {
            this.operations.showToast('Assisted Driving — single throttle/brake control active.', 'info', 3.0);
          } else {
            const desc = this.callum.mode === 'assisting'
              ? 'Pro Steam + Callum — full levers while Callum tends fire & water.'
              : this.callum.mode === 'off'
                ? 'Pro Steam (No AI) — full manual controls, Callum silent.'
                : 'Pro Steam Manual — manual Reverser, Damper, Coal & Injector.';
            this.operations.showToast(desc, 'info', 3.2);
          }
        },
        onHoverTip: (tip, x, y) => this.hud.setFloatingTip(tip, x, y),
        onSoundCaption: (key, text, cooldownSec) => this.triggerSoundCaption(key, text, cooldownSec),
        onLeverClank: (pitch) => this.audio.playLeverClank(pitch),
      },
    });
    this.initUiModals();

    this.hud.setActiveCamera(this.cameraRig.mode);
    this.hud.setCabLeanOut(this.cameraRig.cabLeanOut);
    this.reducedMotion = this.accessibility.settings.reducedMotion;
    this.callum.mode = this.accessibility.settings.firemanMode;
    this.applyControlCoreMode(this.accessibility.settings.proSteam, true);
    this.hud.setColorblindSignals(this.accessibility.settings.colorblindSignals);
    this.hud.setVisualCaptions(this.accessibility.settings.visualCaptions);
    this.routeMap.setColorblind(this.accessibility.settings.colorblindSignals);
    this.applyLocoAndUpgrades();

    const initParams = new URLSearchParams(window.location.search);
    const initialLevelId = initParams.get('level');
    const forceFreeRoam = initParams.get('freeroam') === '1';
    const hasBypassParam = initParams.get('dev') === '1'
      || initParams.has('s')
      || initParams.has('cam')
      || initParams.has('level')
      || forceFreeRoam;
    const initialLevel = initialLevelId
      ? getFullLevelById(initialLevelId)
      : (!this.devMode && !forceFreeRoam ? getFullLevelById('glenmore_stopper') : undefined);
    if (initialLevel) {
      this.startLevel(initialLevel, { silent: !hasBypassParam });
      if (!hasBypassParam) {
        this.openTitleCurtain(initialLevel);
      }
    } else {
      this.moments.configureForNormalPlay(
        this.atmosphere.state.season,
        this.weather.state.preset,
        this.atmosphere.state.timePreset,
      );
    }

    this.inputBinder = new InputBinder({
      canvas: this.canvas,
      camera: this.camera,
      renderer: this.renderer,
      cameraRig: this.cameraRig,
      hitTestCab: (r) => this.cab.hitTest(r),
      applyCabDrag: (id, dx, dy, phys) => this.cab.applyDrag(id, dx, dy, phys),
      getPhysicsState: () => this.physics.state,
      onUnlockAudio: () => this.bus.emit('audio:unlock'),
      onSetCameraMode: (m) => this.setCameraMode(m),
      onTogglePhoto: () => {
        if (!this.photoMode.isOpen) this.closeAllModals('photo');
        this.photoMode.toggle();
      },
      onToggleLogbook: () => {
        if (!this.logbook.isOpen) {
          this.closeAllModals('logbook');
          this.logbook.setFreeRoamConditions({
            timePreset: this.atmosphere.state.timePreset,
            season: this.atmosphere.state.season,
            weather: this.weather.state.preset,
          });
        }
        this.logbook.toggle(this.session.careerSave, this.operations.pounds);
      },
      onToggleDepot: () => {
        if (!this.depot.isOpen) this.closeAllModals('depot');
        this.depot.toggle(this.session.careerSave, this.operations.pounds);
      },
      onToggleMap: () => {
        if (!this.routeMap.isOpen) this.closeAllModals('map');
        this.routeMap.toggle();
      },
      onCloseModals: () => {
        if (this.titleCurtainOpen) return;
        const subOpen = this.photoMode.isOpen
          || this.logbook.isOpen
          || this.depot.isOpen
          || this.routeMap.isOpen
          || this.accessibility.isOpen
          || this.resultsModal.isOpen;
        if (subOpen) this.closeAllModals();
        else this.togglePauseMenu();
      },
      onToggleMinimalHud: () => {
        const on = this.hud.toggleMinimalMode();
        this.operations.showToast(
          on ? 'Minimal Cinema HUD — press U to restore' : 'Full HUD restored',
          'info',
          2.2,
        );
      },
      onCabLeanToggle: (leaning) => {
        this.hud.setCabLeanOut(leaning);
        this.showCabLeanToast(leaning);
      },
      onCabQuickTap: (id) => this.handleCabQuickTap(id),
      onCabWhistleRelease: () => this.train.releaseCabWhistle(),
      onHoverTip: (tip, x, y) => this.hud.setFloatingTip(tip, x, y),
      onHoverControl: (id) => this.cab.setHoveredControl(id),
      isPaused: () => this.isPaused,
      isLookAllowedWhenPaused: () => this.photoMode.isOpen,
      onResize: (w, h) => this.world.handleResize(w, h, this.renderer),
    });

    this.devTools = new DevTools({
      devMode: this.devMode,
      renderer: this.renderer,
      route: this.route,
      physics: this.physics,
      controls: this.controls,
      atmosphere: this.atmosphere,
      weather: this.weather,
      cameraRig: this.cameraRig,
      getFps: () => this.currentFps,
      onSetCameraMode: (m) => this.setCameraMode(m),
      onAfterJump: () => this.train.resetAccumulator(),
    });

    // Warm initial chunks around Braehead Halt before dismissing loader
    const startSmp = this.route.sampleAtS(startS);
    this.world.warmAround(startSmp.pos, startSmp.inTunnel, false);
    setLoading('Highland No. 42 steaming — all aboard!', 100);
    this.loaderTimer = window.setTimeout(() => {
      document.getElementById('loading-overlay')?.classList.add('hidden');
    }, 260);

    this.rafId = requestAnimationFrame(this.loop);
  }

  private applyControlCoreMode(proSteam: boolean, silent = false): void {
    const prevCore = this.controls.modernCore;
    this.controls.modernCore = !proSteam;
    if (this.controls.mode !== 'driver') {
      const prevCb = silent;
      this.controls.mode = 'driver';
      if (this.controls.easyLever > 0.04) {
        this.controls.regulator = clamp((this.controls.easyLever - 0.04) / 0.96, 0, 1);
        this.controls.brakeCmd = 0;
      } else if (this.controls.easyLever < -0.04) {
        this.controls.regulator = 0;
        this.controls.brakeCmd = clamp((-this.controls.easyLever - 0.04) / 0.96, 0, 1);
      }
      if (!prevCb) this.hud.setModeVisual('driver', this.callum.mode);
    }
    this.hud.setModeVisual(this.controls.mode, this.callum.mode);
    if (!silent && prevCore === proSteam) {
      this.operations.showToast(
        proSteam
          ? 'Pro Steam enabled — manual Reverser & Damper unlocked.'
          : 'Modern Core active — auto cutoff & damper, real slip & resources.',
        'info',
        3.0,
      );
    }
  }

  private cycleDrivingMode(): void {
    if (!this.accessibility.settings.proSteam) {
      this.accessibility.setFiremanMode('assisting');
      this.accessibility.setProSteam(true);
      this.operations.showToast('Pro Steam + Callum — manual levers with fireman assist.', 'info', 3.2);
    } else if (this.callum.mode === 'assisting') {
      this.accessibility.setFiremanMode('advisory');
      this.hud.setModeVisual('driver', 'advisory');
      this.operations.showToast('Pro Steam Manual — Callum advisory only; full Mastery bonus active.', 'info', 3.2);
    } else {
      this.accessibility.setProSteam(false);
      this.operations.showToast('Modern Core — 5-control driving (auto cutoff & damper).', 'info', 3.0);
    }
  }

  private closeAllModals(except?: 'photo' | 'logbook' | 'depot' | 'map' | 'access' | 'results' | 'pause'): void {
    if (except !== 'photo' && this.photoMode.isOpen) this.photoMode.setOpen(false);
    if (except !== 'logbook' && this.logbook.isOpen) this.logbook.setOpen(false);
    if (except !== 'depot' && this.depot.isOpen) this.depot.setOpen(false);
    if (except !== 'map' && this.routeMap.isOpen) this.routeMap.setOpen(false);
    if (except !== 'access' && this.accessibility.isOpen) this.accessibility.setOpen(false);
    if (except !== 'results' && this.resultsModal.isOpen) this.resultsModal.setOpen(false);
    if (except !== 'pause' && this.pauseMenu.isOpen) this.pauseMenu.setOpen(false);
  }

  private togglePauseMenu(): void {
    if (this.titleCurtainOpen) return;
    if (!this.pauseMenu.isOpen) {
      this.closeAllModals('pause');
      this.pauseMenu.setContext({
        legTitle: this.session.activeLevelDef?.title ?? null,
        pounds: this.operations.pounds,
        proSteam: this.accessibility.settings.proSteam,
      });
    }
    this.pauseMenu.toggle();
  }

  private syncPausedState(): void {
    this.isPaused = this.contextLost
      || this.titleCurtainOpen
      || this.photoMode.isOpen
      || this.logbook.isOpen
      || this.depot.isOpen
      || this.resultsModal.isOpen
      || this.routeMap.isOpen
      || this.accessibility.isOpen
      || this.pauseMenu.isOpen;
    this.controls?.setPaused(this.isPaused);
    this.audio?.setPaused(this.isPaused);
  }

  private openTitleCurtain(level: LevelDef): void {
    this.titleCurtainOpen = true;
    document.body.classList.add('title-curtain-active');
    this.cameraRig.startTitleOrbit();
    this.syncPausedState();

    const el = document.createElement('div');
    el.id = 'title-curtain';
    el.innerHTML = `
      <div class="tc-lockup">
        <div class="tc-eyebrow">1936 • Caledonian Highland Division</div>
        <h1 class="tc-title">HIGHLAND STEAM <span>1936</span></h1>
        <p class="tc-tagline">Read the line. Nurse the engine. Land the stop.</p>
        <div class="tc-actions">
          <button id="btn-title-start" class="brass-btn tc-primary" type="button">All Aboard — ${level.title}</button>
          <button id="btn-title-freeroam" class="tc-secondary" type="button">Free Roam</button>
        </div>
      </div>
    `;
    document.body.appendChild(el);
    this.titleCurtainEl = el;

    el.querySelector('#btn-title-start')?.addEventListener('click', () => {
      this.dismissTitleCurtain('start', level);
    });
    el.querySelector('#btn-title-freeroam')?.addEventListener('click', () => {
      this.dismissTitleCurtain('freeroam', level);
    });

    const onKey = (e: KeyboardEvent) => {
      if (!this.titleCurtainOpen || e.repeat) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.dismissTitleCurtain('start', level);
      }
    };
    this.onTitleKeyDown = onKey;
    window.addEventListener('keydown', onKey);
  }

  private dismissTitleCurtain(action: 'start' | 'freeroam', level: LevelDef): void {
    if (!this.titleCurtainOpen) return;
    this.titleCurtainOpen = false;
    document.body.classList.remove('title-curtain-active');
    if (this.onTitleKeyDown) {
      window.removeEventListener('keydown', this.onTitleKeyDown);
      this.onTitleKeyDown = null;
    }
    const el = this.titleCurtainEl;
    if (el) {
      el.classList.add('dismissed');
      this.titleCurtainTimer = window.setTimeout(() => {
        el.remove();
        if (this.titleCurtainEl === el) this.titleCurtainEl = null;
        this.titleCurtainTimer = null;
      }, this.reducedMotion ? 10 : 520);
    }

    // Unpause BEFORE unlocking Web Audio so AudioContext resumes immediately on this user gesture
    this.syncPausedState();
    this.audio.unlock();
    this.cameraRig.dismissTitleOrbit(this.reducedMotion);

    if (action === 'start') {
      this.operations.showToast(`${level.title} — Booked ${formatMMSS(level.bookedTimeSec)}`, 'good', 4.0);
      this.sayCallum(level.briefCallout ?? `Morning, driver! ${level.title} — ${level.subtitle}. Mind the speed boards and land a smooth stop!`);
    } else {
      this.exitLevelToFreeRoam();
      this.operations.showToast('Free Roam — 20.4 km Highland loop open.', 'info', 3.0);
    }
  }

  private initUiModals(): void {
    const syncPause = () => this.syncPausedState();

    this.momentCallbacks = {
      onSpeak: (line) => this.sayCallum(line),
      onDiscover: (id, entry) => {
        this.session.recordMomentDiscovery(id, entry);
        if (id === 'ghost') this.session.activeLevelRunner?.recordGhostDiscovered();
      },
      onPenalty: (id, repLoss, msg) => {
        this.session.applyReputationPenalty(repLoss, msg);
        this.operations.showToast(msg, 'bad', 5.5);
        if (id === 'deer_hit') this.session.activeLevelRunner?.recordDeerHit();
      },
      onDeerCleared: () => this.session.activeLevelRunner?.recordDeerCleared(),
      onTriggerBagpipes: () => this.audio.playBagpipes(),
      onCaption: (txt) => this.hud.showSoundCaption(txt),
    };

    this.photoMode = new PhotoModeOverlay(document.body, {
      onTogglePause: (paused) => {
        this.syncPausedState();
        if (paused) {
          const spNow = this.route.sampleAtS(this.physics.state.s);
          let landmark = BIOME_LABELS[spNow.biome];
          for (const st of this.route.stations) {
            if (Math.abs(st.s - this.physics.state.s) < 160) landmark = st.name;
          }
          if (spNow.onBridge) {
            landmark = this.physics.state.s < 8000 ? 'Glenmore Stone Viaduct' : 'Kestrel Gorge Viaduct';
          }
          this.photoMode.updateCaption({
            landmark,
            timeLabel: this.atmosphere.state.timeLabel,
            season: this.atmosphere.state.season,
            weatherLabel: this.weather.state.label,
          });
        }
      },
      onCameraChange: (m) => {
        if (m === 'cab' && this.cameraRig.mode === 'cab') {
          this.toggleCabLeanOut();
        } else {
          this.setCameraMode(m);
        }
      },
      renderFrame: () => {
        this.render();
        return this.canvas;
      },
    });

    this.resultsModal = new ResultsModal(document.body, {
      onRetry: () => this.reset(),
      onNextLeg: () => {
        if (this.pendingNextLevel) this.startLevel(this.pendingNextLevel);
      },
      onLogbook: () => {
        this.logbook.setFreeRoamConditions({
          timePreset: this.atmosphere.state.timePreset,
          season: this.atmosphere.state.season,
          weather: this.weather.state.preset,
        });
        this.logbook.setOpen(true, this.session.careerSave, this.operations.pounds);
      },
      onFreeRoam: () => this.exitLevelToFreeRoam(),
      onMenu: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.logbook = new LogbookModal(document.body, {
      onStartRun: (run) => this.startCareerRun(run),
      onStartLevel: (lvl) => this.startLevel(lvl),
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.depot = new DepotModal(document.body, {
      onBuyUpgrade: (id: keyof UpgradeLevels) => {
        const msg = this.session.buyUpgrade(id, (cost) => this.operations.spendPounds(cost));
        if (!msg) return;
        this.applyLocoAndUpgrades();
        this.depot.render(this.session.careerSave, this.operations.pounds);
        this.operations.showToast(msg, 'good', 3.0);
      },
      onBuyOrSelectLoco: (locoSpec: LocoSpec) => {
        const res = this.session.buyOrSelectLoco(locoSpec, (cost) => this.operations.spendPounds(cost));
        if (!res.ok) return;
        this.applyLocoAndUpgrades();
        this.depot.render(this.session.careerSave, this.operations.pounds);
        this.operations.showToast(res.msg, res.kind, res.kind === 'good' ? 3.5 : 2.8);
      },
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.routeMap = new RouteMapModal(
      document.body,
      this.route,
      syncPause,
      () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
    );

    this.accessibility = new AccessibilityModal(document.body, {
      initialQuality: this.qualityId,
      initialMixer: this.audio.mixer,
      onChange: (s) => {
        this.reducedMotion = s.reducedMotion;
        this.callum.mode = s.firemanMode;
        this.applyControlCoreMode(s.proSteam, false);
        this.hud.setColorblindSignals(s.colorblindSignals);
        this.hud.setVisualCaptions(s.visualCaptions);
        this.routeMap.setColorblind(s.colorblindSignals);
      },
      onQualityChange: (id) => this.applyQuality(id),
      onAudioMixer: (patch) => {
        this.audio.unlock();
        this.audio.setMixer(patch);
      },
      onFreeRoamConditions: (patch) => {
        if (this.session.activeLevelDef) return;
        if (patch.timePreset) this.atmosphere.setTimePreset(patch.timePreset);
        if (patch.season) this.atmosphere.setSeason(patch.season);
        if (patch.weather) this.weather.setPreset(patch.weather);
        this.moments.configureForNormalPlay(
          this.atmosphere.state.season,
          this.weather.state.preset,
          this.atmosphere.state.timePreset,
        );
        this.operations.showToast(
          `Free Roam: ${this.atmosphere.state.timeLabel} • ${this.atmosphere.state.season} • ${this.weather.state.label}`,
          'info',
          2.6,
        );
      },
      onMinimalHudChange: (on) => this.hud.setMinimalMode(on),
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onBeforeOpen: () => this.accessibility.syncControls(
        this.audio.mixer,
        this.qualityId,
        {
          timePreset: this.atmosphere.state.timePreset,
          season: this.atmosphere.state.season,
          weather: this.weather.state.preset,
          inScriptedLevel: Boolean(this.session.activeLevelDef),
        },
        this.hud.isMinimalMode,
      ),
      onTogglePause: syncPause,
      onResetCareer: () => {
        this.session.resetCareer();
        this.operations.syncFromSave(this.session.getOperationsSaveData());
        this.operations.showToast('Career save reset (£100 starting balance).', 'info');
        this.applyLocoAndUpgrades();
      },
    });

    this.pauseMenu = new PauseMenu(document.body, {
      onResume: () => {},
      onRestart: () => this.reset(),
      onOpenLogbook: () => {
        this.closeAllModals('logbook');
        this.logbook.setFreeRoamConditions({
          timePreset: this.atmosphere.state.timePreset,
          season: this.atmosphere.state.season,
          weather: this.weather.state.preset,
        });
        this.logbook.setOpen(true, this.session.careerSave, this.operations.pounds);
      },
      onOpenDepot: () => {
        this.closeAllModals('depot');
        this.depot.setOpen(true, this.session.careerSave, this.operations.pounds);
      },
      onOpenMap: () => {
        this.closeAllModals('map');
        this.routeMap.setOpen(true);
      },
      onOpenPhoto: () => {
        this.closeAllModals('photo');
        this.photoMode.setOpen(true);
      },
      onOpenSettings: () => {
        this.closeAllModals('access');
        this.accessibility.setOpen(true);
      },
      onTogglePause: syncPause,
    });

    this.hud = new DrivingHud(
      document.getElementById('hud-root')!,
      this.route.totalLength,
      this.route.bookmarks,
      this.qualityId,
      this.controls.mode,
      this.isMobile,
      this.devMode,
      {
        onCameraChange: (m) => this.setCameraMode(m),
        onCameraCycle: () => {
          const next = CAM_ORDER[(CAM_ORDER.indexOf(this.cameraRig.mode) + 1) % CAM_ORDER.length];
          this.setCameraMode(next);
        },
        onCabLeanToggle: () => this.toggleCabLeanOut(),
        onPauseMenuToggle: () => this.togglePauseMenu(),
        onTriggerMoment: (id) => this.moments.triggerMoment(
          id,
          (s) => this.jumpToS(s),
          (ti, se, wx) => {
            this.atmosphere.setTimePreset(ti);
            this.atmosphere.setSeason(se);
            this.weather.setPreset(wx);
          },
          this.momentCallbacks,
        ),
        onTimePreset: (p) => this.atmosphere.setTimePreset(p),
        onSeasonChange: (s) => this.atmosphere.setSeason(s),
        onWeatherPreset: (w) => this.weather.setPreset(w),
        onAutoCycleToggle: (on) => this.atmosphere.setAutoCycle(on),
        onAutoWeatherToggle: (on) => this.weather.setAutoWeather(on),
        onJumpToS: (s, cam) => this.jumpToS(s, cam),
        onScrubS: (s) => this.jumpToS(s),
        onQualityChange: (id) => this.applyQuality(id),
        onEasyLever: (v) => {
          if (v > 0) this.controls.emergencyBrake = false;
          this.controls.easyLever = v;
        },
        onThrottle: (v) => {
          if (v > 0) this.controls.emergencyBrake = false;
          this.controls.regulator = clamp(v, 0, 1);
          this.controls.uiOverdrive = v > 1.02;
        },
        onSetBackToggle: () => {
          this.controls.easySetBack = !this.controls.easySetBack;
          if (this.controls.easySetBack) {
            this.controls.emergencyBrake = false;
            this.controls.uiOverdrive = false;
            this.controls.easyLever = 0;
            this.controls.regulator = 0;
            this.operations.showToast('Set Back engaged (reverse capped at 10 MPH). Push Throttle to back up.', 'info', 3.5);
          }
        },
        onShedRepair: () => {
          this.train.repairBoiler();
          this.audio?.reset(this.physics.state);
          this.operations.showToast('Shed fitters replaced the fusible plug — boiler re-lit and ready!', 'good', 4.2);
        },
        onRegulator: (v) => {
          if (v > 0) this.controls.emergencyBrake = false;
          if (v < 0.98) this.controls.uiOverdrive = false;
          this.controls.regulator = v;
        },
        onReverser: (v) => { this.controls.reverser = v; },
        onBrake: (v) => {
          if (v < 0.95) this.controls.emergencyBrake = false;
          if (v > 0.05) this.controls.uiOverdrive = false;
          this.controls.brakeCmd = v;
        },
        onDamper: (v) => { this.controls.damper = v; },
        onSandersToggle: (on) => {
          this.controls.uiSandersOn = on;
          this.controls.sanders = on;
        },
        onInjectorToggle: () => { this.controls.injector = !this.controls.injector; },
        onCoal: () => this.controls.triggerShovelCoal(),
        onWhistle: (down) => {
          this.controls.uiWhistleHeld = down;
          this.controls.setWhistle(down);
          if (down) this.hud.showSoundCaption('[Valley Whistle Echo]');
        },
        onEmergency: () => {
          this.controls.triggerEmergencyBrake(!this.controls.emergencyBrake);
          if (this.controls.emergencyBrake) {
            this.triggerSoundCaption('brake_hiss', '[Heavy Air Brake Exhaust — E-Stop]', 4);
          }
          this.operations.showToast(
            this.controls.emergencyBrake ? 'EMERGENCY BRAKE APPLIED!' : 'Emergency brake released.',
            this.controls.emergencyBrake ? 'bad' : 'info',
            3.0,
          );
        },
        onForceSignal: (aspect) => {
          this.operations.setUpcomingSignalAspect(aspect, this.physics.state.s);
          this.operations.showToast(`Dev: Next signal set to ${aspect.toUpperCase()}`, 'info', 2.5);
        },
        onResetSave: () => this.operations.resetSave(),
        onAudioMixer: (patch) => {
          this.audio.unlock();
          this.audio.setMixer(patch);
        },
      },
    );
  }

  private handleCabQuickTap(id: CabControlId): void {
    this.train.handleCabQuickTap(id);
  }

  private triggerSoundCaption(key: string, text: string, cooldownSec: number): void {
    const now = performance.now();
    const last = this.captionCooldowns.get(key) ?? -Infinity;
    if (now - last < cooldownSec * 1000) return;
    this.captionCooldowns.set(key, now);
    this.hud.showSoundCaption(text);
  }

  private sayCallum(line: string): void {
    this.callum.sayImmediate(line, {
      onSpeak: (t) => this.hud.showFiremanLine(t),
      onShovel: () => this.controls.triggerShovelCoal(),
    });
  }

  private applyLocoAndUpgrades(): void {
    const spec = this.session.applyPhysicsModifiers(this.physics);
    this.operations.setSpeedBonusMPH(spec.speedBonusMPH);
    this.session.activeLevelRunner?.setSpeedBonusMPH(spec.speedBonusMPH);
    this.train.applyLocoVisuals(spec);
  }

  private setCameraMode(mode: CameraMode): void {
    this.cameraRig.setMode(mode, this.physics.state.s);
    this.hud.setActiveCamera(mode);
    this.controls.setDroneInputLocked(mode === 'drone');
    if (mode !== 'cab') this.cab.setHoveredControl(null);
  }

  private showCabLeanToast(leaning: boolean): void {
    const hint = this.isMobile
      ? (leaning ? 'tap Inside Cab for interior' : 'tap Lean Out to look ahead')
      : (leaning ? 'press 1 or tap Inside Cab for interior' : 'press 1 or tap Lean Out to look ahead');
    this.operations.showToast(
      leaning ? `Cab View: Leaning Out (${hint})` : `Cab View: Inside Footplate (${hint})`,
      'info',
      2.4,
    );
  }

  private toggleCabLeanOut(): void {
    const leaning = this.cameraRig.toggleCabLeanOut();
    this.hud.setCabLeanOut(leaning);
    this.showCabLeanToast(leaning);
  }

  private applyQuality(id: QualityTierId): void {
    this.qualityId = id;
    this.quality = QUALITY_PRESETS[id];
    this.world.applyQuality(id, this.renderer, this.scene, this.camera);
    this.train.setQuality(id);
  }

  private stepActiveLevelRunner(dt: number): void {
    if (!this.session.activeLevelRunner) return;
    this.session.lastLevelSnap = this.session.activeLevelRunner.step(dt, this.physics.state, {
      onCallumSay: (line) => this.sayCallum(line),
      onPromptSeen: this.session.persistPromptSeen,
      onSignalAspect: (sigId, aspect) => this.operations.setSignalAspect(sigId, aspect),
      onWhistleSalute: (landmark) => {
        this.operations.showToast(`+5 Rep • Highland Salute (${landmark})!`, 'good', 2.8);
        this.sayCallum(`Grand whistle salute for ${landmark}, driver!`);
      },
      onMailCatch: (catcher, withWhistleFlair) => {
        this.operations.markMailCatcherCaught(catcher.id);
        this.audio.playMailCatch();
        this.operations.showToast(
          withWhistleFlair ? 'ROYAL MAIL CAUGHT! +£25 (Whistle Flair!)' : 'ROYAL MAIL CAUGHT! +£25',
          'good',
          3.4,
        );
        this.sayCallum(`Clean snag at ${catcher.label}! Royal Mail pouch aboard!`);
      },
      onFinish: (res) => {
        const { isNewPb, hadPriorBest } = this.session.persistLevelResult(
          res,
          (amt) => this.operations.addPounds(amt),
          () => { this.physics.state.waterLevel = Math.max(this.physics.state.waterLevel, 96); },
        );
        if (!res.failed) {
          this.audio.playStationArrivalFanfare(Math.abs(res.stopOffsetM) <= 2.0);
          this.train.steam.triggerArrivalSteamBurst(1.2);
        }
        this.pendingNextLevel = !res.failed && !this.session.activeLevelDef?.careerRunId
          ? getNextFullLevel(res.levelId)
          : null;
        const saveKey = this.session.getSaveKeyForLevel();
        const best = this.session.careerSave.bestScores[saveKey] ?? res.total;
        this.closeAllModals('results');
        this.resultsModal.show(
          this.session.activeLevelDef?.title ?? res.levelId,
          res,
          best,
          this.pendingNextLevel?.title ?? null,
          { isNewPb, hadPriorBest },
        );
      },
    }, {
      controlMode: this.accessibility.settings.proSteam ? 'driver' : 'easy',
      firemanMode: this.callum.mode,
      whistleHeld: this.controls.whistle,
    });
  }

  private jumpToS(s: number, suggestedCam?: CameraMode, opts?: { isLegStart?: boolean }): void {
    const wrapped = wrapMod(s, this.route.totalLength);
    this.train.resetForJump(wrapped);
    this.audio?.reset(this.physics.state);
    this.cameraRig.resetKinesthetics(this.physics.state.wheelTravelM);
    if (suggestedCam) this.setCameraMode(suggestedCam);
    else {
      this.cameraRig.resetChaseSmoothing();
      if (this.cameraRig.mode === 'trackside') this.cameraRig.tracksideAnchorS = wrapMod(wrapped + 95, this.route.totalLength);
      else if (this.cameraRig.mode === 'drone') this.cameraRig.snapDroneAbove(wrapped);
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    this.route.stations.forEach((st, idx) => {
      const d = wrapMod(st.s - wrapped, this.route.totalLength);
      if (d > 40 && d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    this.operations.setTargetStationByIndex(bestIdx, wrapped, !opts?.isLegStart);

    const sp = this.route.sampleAtS(wrapped);
    const focus = this.cameraRig.mode === 'drone' ? this.cameraRig.dronePos : sp.pos;
    this.world.warmAround(focus, sp.inTunnel, this.cameraRig.mode === 'drone');
  }

  private startLevel(level: LevelDef, opts?: { silent?: boolean }): void {
    this.pendingNextLevel = null;
    const runner = this.session.beginLevel(level);
    this.resultsModal.setOpen(false);
    this.atmosphere.setTimePreset(level.timePreset);
    this.atmosphere.setSeason(level.season);
    this.weather.setPreset(level.weather);
    this.applyLocoAndUpgrades();

    const endIdx = Math.max(0, this.route.stations.findIndex((x) => x.id === level.endStationId));
    this.train.resetForLevelStart(runner.startS);
    this.audio?.reset(this.physics.state);
    this.cameraRig.resetKinesthetics(this.physics.state.wheelTravelM);

    this.operations.setScriptedLevel(
      runner.signals.map((sg) => ({ id: sg.id, aspect: sg.aspect })),
      runner.speedZones,
      runner.endS,
      level.brakingBoardOffsetsM,
      endIdx,
      runner.startS,
      level.defaultLimitMPH,
    );
    this.operations.buildMailCatchers(level.mailCatchers ?? []);
    this.moments.configureForLevel(level.events.map((e) => ({ id: e.id, s: e.s })));
    this.setCameraMode('cab');
    const sp = this.route.sampleAtS(runner.startS);
    this.world.warmAround(sp.pos, sp.inTunnel, false);
    if (!opts?.silent) {
      this.operations.showToast(`${level.title} — Booked ${formatMMSS(level.bookedTimeSec)}`, 'good', 4.0);
      this.sayCallum(level.briefCallout ?? `Morning, driver! ${level.title} — ${level.subtitle}. Mind the speed boards and land a smooth stop!`);
    }
    this.stepActiveLevelRunner(0);
    this.syncPausedState();
  }

  private exitLevelToFreeRoam(): void {
    this.pendingNextLevel = null;
    this.session.clearLevel();
    this.resultsModal.setOpen(false);
    this.operations.clearScriptedLevel();
    this.moments.configureForNormalPlay(
      this.atmosphere.state.season,
      this.weather.state.preset,
      this.atmosphere.state.timePreset,
    );
    this.syncPausedState();
  }

  private startCareerRun(run: CareerRunDef): void {
    if (run.id !== 'free' && run.levelId) {
      const base = getFullLevelById(run.levelId);
      if (base) {
        this.startLevel({
          ...base,
          id: run.levelId,
          careerRunId: run.id,
          title: run.title,
          subtitle: run.subtitle,
          briefing: run.briefing,
          timePreset: run.timePreset,
          season: run.season,
          weather: run.weather,
          massTons: run.massTons,
          rewardBonus: run.rewardBonus,
          smoothWeight: run.smoothWeight,
          punctualityWeight: run.punctualityWeight,
          bookedTimeSec: run.bookedTimeSec ?? base.bookedTimeSec,
        });
        return;
      }
    }
    this.exitLevelToFreeRoam();
    this.session.activeRunMassTons = run.massTons;
    this.atmosphere.setTimePreset(run.timePreset);
    this.atmosphere.setSeason(run.season);
    this.weather.setPreset(run.weather);
    this.applyLocoAndUpgrades();
    const st = this.route.stations.find((x) => x.id === run.startStationId) ?? this.route.stations[0];
    this.jumpToS(st.s, 'cab', { isLegStart: true });
    this.operations.showToast(`${run.title} — ${run.subtitle}`, 'good', 4.0);
    this.sayCallum(`All aboard for ${run.title}, driver! Mind the ${run.weather} rail.`);
  }

  private readonly loop = (): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.update(dt);
    this.render();
  };

  public update(dt: number): void {
    this.fpsFrames++;
    const now = performance.now();
    if (now - this.lastFpsTime >= 450) {
      this.currentFps = Math.round((this.fpsFrames * 1000) / (now - this.lastFpsTime));
      this.fpsFrames = 0;
      this.lastFpsTime = now;
    }

    const simDt = dt * this.train.simTimeScale;
    const {
      ctrl,
      sp,
      renderS,
      renderSp,
      renderWheelAngle,
      renderWheelTravel,
      renderCabSway,
    } = this.train.stepFixed(dt, {
      isPaused: () => this.isPaused,
      railWetness: this.weather.state.railWetness,
      snowCover: this.weather.state.snowCover,
      onFixedStep: (fixedDt) => {
        this.operations.stepComfort(fixedDt, this.physics.state.accelMs2, this.physics.state.absSpeedMPH);
        this.stepActiveLevelRunner(fixedDt);
      },
    });

    const opsTel = this.operations.update(
      this.isPaused ? 0 : simDt,
      this.physics,
      (sigId) => {
        this.controls.triggerEmergencyBrake(true);
        this.session.activeLevelRunner?.recordSpad(sigId);
        this.triggerSoundCaption('spad', '[SPAD ALARM — Emergency Brake!]', 2);
      },
      () => { this.controls.easyLever = 0; this.controls.regulator = 0; this.controls.easySetBack = false; },
      () => { this.controls.easySetBack = false; },
      true,
    );
    if (this.controls.easySetBack && opsTel.signedDistanceToStationM >= 0) {
      this.controls.easySetBack = false;
      this.controls.easyLever = 0;
      this.operations.showToast('Back at stop mark — Set Back disengaged.', 'info', 2.6);
    }

    if (!this.isPaused) {
      const pst = this.physics.state;
      // One-time contextual driving tips (persisted in v2 seenPrompts)
      if (this.controls.mode === 'driver' && !this.session.lastLevelSnap?.activePrompt) {
        const tipOnce = (id: string, msg: string) => {
          if (this.session.seenPrompts.has(id)) return false;
          this.session.persistPromptSeen(id);
          this.operations.showToast(msg, 'info', 5.5);
          return true;
        };
        if (shouldShowCutoffTip({
          proSteam: this.accessibility.settings.proSteam,
          absSpeedMPH: pst.absSpeedMPH,
          effReverser: pst.effReverser,
          alreadySeen: this.session.seenPrompts.has('drv_cutoff'),
        })) {
          tipOnce('drv_cutoff', 'Pro Steam Tip: Notch reverser back (T) near 25–35% to save steam at cruise.');
        } else if (pst.coalBed < 52 && this.callum.mode !== 'assisting') {
          tipOnce('drv_fire', 'Fire Tip: Tap Coal [F] when coal dips near 50% — avoid overfiring above 85%.');
        } else if (pst.waterGlassPct < 38 && this.callum.mode !== 'assisting') {
          tipOnce('drv_injector', 'Water Tip: Open Injector [I] before sight glass drops below 25% to protect the crown sheet.');
        } else if (pst.mainReservoirPSI < 92 || pst.brakePipePSI < 48) {
          tipOnce('drv_air', 'Brake Tip: Release brakes early so the air compressor can recharge the reservoir.');
        }
      }

      this.callum.update(
        simDt,
        this.physics,
        this.controls,
        sp.grade * 100,
        opsTel.upcomingSignal?.aspect ?? null,
        opsTel.upcomingSignal?.distanceM ?? 9999,
        {
          onSpeak: (t) => this.hud.showFiremanLine(t),
          onShovel: () => this.controls.triggerShovelCoal(),
        },
        this.accessibility.settings.proSteam,
      );
    }

    const mState = this.moments.update(
      this.isPaused ? 0 : simDt,
      this.physics.state,
      ctrl.whistle,
      this.atmosphere.state.timePreset,
      this.weather.state.mistAmount,
      this.momentCallbacks,
      this.atmosphere.state.season,
      this.weather.state.snowAmount,
    );
    this.physics.mods.snowdriftDragN = mState.snowdriftDragN;
    this.routeMap.update(this.physics.state.s, opsTel.upcomingSignal?.aspect);

    this.train.locoVelWorld.copy(renderSp.tan).multiplyScalar(this.physics.state.speedMs);
    const { wx, atm } = this.world.update(simDt, {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      renderS,
      renderSp,
      speedMs: this.physics.state.speedMs,
      locoVelWorld: this.train.locoVelWorld,
      cameraMode: this.cameraRig.mode,
      isPaused: this.isPaused,
      reducedMotion: this.reducedMotion,
      auroraTarget: mState.auroraTarget,
    });

    const visualDt = (this.titleCurtainOpen && !this.contextLost) ? dt : (this.isPaused ? 0 : simDt);
    this.train.updateVisuals(visualDt, simDt, {
      isPaused: this.isPaused,
      renderS,
      renderSp,
      renderWheelAngle,
      renderWheelTravel,
      ctrl,
      cameraMode: this.cameraRig.mode,
      cabLeanOut: this.cameraRig.cabLeanOut,
      cabLeanBlend: this.cameraRig.cabLeanBlendValue,
      lampFactor: atm.lampFactor,
      headlampFactor: atm.headlampFactor,
      snowCover: wx.snowCover,
      rainAmount: wx.rainAmount,
    });

    this.cameraRig.update(
      visualDt,
      this.camera,
      renderSp,
      this.train.basisMat,
      this.physics.state,
      this.consist.getPassengerWindowObject(),
      this.reducedMotion,
      renderCabSway,
    );

    if (!this.isPaused) {
      const whistlePull = this.train.getWhistlePull(ctrl);
      let dopplerRatio = 1.0;
      if (this.cameraRig.mode === 'trackside' && this.physics.state.absSpeedMPH > 0.5) {
        this.tmpToCam.subVectors(this.camera.position, renderSp.pos);
        const dist = this.tmpToCam.length();
        if (dist > 1) {
          this.tmpToCam.multiplyScalar(1 / dist);
          const radialVel = this.train.locoVelWorld.dot(this.tmpToCam);
          dopplerRatio = clamp(343 / Math.max(250, 343 - radialVel), 0.86, 1.16);
        }
      }
      this.audio.update({
        dt: simDt,
        phys: this.physics.state,
        whistlePull,
        inTunnel: renderSp.inTunnel,
        onBridge: renderSp.onBridge,
        isCabCam: this.cameraRig.mode === 'cab',
        isTracksideCam: this.cameraRig.mode === 'trackside',
        curvature: renderSp.curvature,
        elevM: renderSp.pos.y,
        fireboxOpen: this.cab.isFireboxOpen(),
        sandersOn: ctrl.sanders,
        dopplerRatio,
        rainAmount: wx.rainAmount,
        windStrength: wx.windStrength,
      });
    }

    const horizonMarkers = collectHorizonMarkers({
      s: this.physics.state.s,
      totalLength: this.route.totalLength,
      speedZones: this.operations.speedZones,
      defaultLimitMPH: this.session.activeLevelDef?.defaultLimitMPH ?? 55,
      speedBonusMPH: this.physics.mods.locoSpeedBonusMPH ?? 0,
      viaducts: this.route.viaducts,
      tunnelStartS: this.route.tunnel.sStart,
      mailCatchers: this.session.activeLevelDef?.mailCatchers,
      upcomingSignal: opsTel.upcomingSignal,
      signedDistToStationM: opsTel.signedDistanceToStationM,
    });

    this.hud.update({
      physics: this.physics.state,
      ops: opsTel,
      audio: this.audio.getTelemetry(),
      audioMixer: this.audio.mixer,
      mode: ctrl.mode,
      proSteam: this.accessibility.settings.proSteam,
      overdrive: Boolean(ctrl.overdrive),
      easyLever: ctrl.easyLever,
      easySetBack: Boolean(ctrl.easySetBack),
      regulator: ctrl.regulator,
      reverser: ctrl.reverser,
      brakeCmd: ctrl.brakeCmd,
      damper: ctrl.damper,
      sanders: ctrl.sanders,
      injector: ctrl.injector,
      emergencyBrake: ctrl.emergencyBrake,
      onboardingComplete: ctrl.onboardingComplete,
      gamepadConnected: ctrl.gamepadConnected,
      elevM: sp.pos.y,
      gradePct: sp.grade * 100,
      bankDeg: THREE.MathUtils.radToDeg(sp.bankAngle),
      biomeLabel: BIOME_LABELS[sp.biome],
      totalLength: this.route.totalLength,
      fps: this.currentFps,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      cameraMode: this.cameraRig.mode,
      level: this.session.lastLevelSnap,
      gradientAhead: this.session.getGradientAhead(this.physics.state.s, opsTel.nextStation.s),
      horizonMarkers,
      isPaused: this.isPaused,
    });
  }

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.syncPausedState();
    this.operations?.showToast('Graphics context lost — attempting automatic recovery…', 'warn', 6.0);
  };

  private readonly onContextRestored = (): void => {
    if (this.destroyed) return;
    this.contextLost = false;
    this.world.onContextRestored(this.renderer, this.scene, this.camera);
    this.train.setQuality(this.qualityId);
    this.syncPausedState();
    this.operations?.showToast('Graphics context restored.', 'good', 3.0);
    this.clock.getDelta();
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  public render(): void {
    if (this.contextLost) return;
    this.world.render(this.renderer, this.scene, this.camera);
  }

  public reset(): void {
    if (this.session.activeLevelDef) {
      this.startLevel(this.session.activeLevelDef);
    } else {
      this.jumpToS(this.route.stations[0].s, 'cab', { isLegStart: true });
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.loaderTimer !== null) {
      window.clearTimeout(this.loaderTimer);
      this.loaderTimer = null;
    }
    if (this.titleCurtainTimer !== null) {
      window.clearTimeout(this.titleCurtainTimer);
      this.titleCurtainTimer = null;
    }
    if (this.onTitleKeyDown) {
      window.removeEventListener('keydown', this.onTitleKeyDown);
      this.onTitleKeyDown = null;
    }
    this.titleCurtainEl?.remove();
    this.titleCurtainEl = null;
    document.body.classList.remove('title-curtain-active');
    document.body.classList.remove('hud-minimal');
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.devTools?.dispose();
    this.inputBinder?.dispose();
    this.hud?.dispose();
    this.photoMode?.dispose();
    this.logbook?.dispose();
    this.depot?.dispose();
    this.routeMap?.dispose();
    this.accessibility?.dispose();
    this.resultsModal?.dispose();
    this.pauseMenu?.dispose();
    this.audio?.dispose();
    this.train?.dispose();
    this.operations?.dispose();
    this.moments?.dispose();
    this.world.dispose();
    this.bus.clear();
    this.renderer?.dispose();
  }
}

const canvas = document.getElementById('app-canvas') as HTMLCanvasElement;
const app = new HighlandSteamApp(canvas);
app.init().catch((err) => {
  console.error(err);
  setLoading(`Failed to initialize: ${err instanceof Error ? err.message : String(err)}`, 100);
});
