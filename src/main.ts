import './styles.css';
import * as THREE from 'three';
import { QUALITY_PRESETS, detectDefaultQuality, detectIsMobile, type QualityTierId } from './config/quality';
import { WorldManager, createWorldRenderer } from './world/worldManager';
import { TrainController } from './train/trainController';
import { SteamAudioEngine } from './audio/index';
import { EventBus, type GameEvents } from './core/events';
import type { GameLifecycle } from './core/lifecycle';
import type { CameraMode } from './core/types';
import { CAM_ORDER, CameraRig } from './app/cameraRig';
import { InputBinder } from './app/inputBinder';
import { GameSession } from './app/session';
import { DevTools } from './app/devTools';
import { RunDirector } from './app/runDirector';
import { UiManager, setLoading } from './ui/uiManager';

/** Thin composition root owning EventBus, coordinators, rAF loop, and lifecycle. */
class HighlandSteamApp implements GameLifecycle {
  private readonly isMobile = detectIsMobile();
  private readonly devMode = new URLSearchParams(window.location.search).get('dev') === '1';
  private readonly bus = new EventBus<GameEvents>();
  private readonly world = new WorldManager();
  private readonly clock = new THREE.Clock();

  private qualityId: QualityTierId = detectDefaultQuality();
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private train!: TrainController;
  private audio!: SteamAudioEngine;
  private session!: GameSession;
  private cameraRig!: CameraRig;
  private run!: RunDirector;
  private ui!: UiManager;
  private inputBinder!: InputBinder;
  private devTools!: DevTools;

  private contextLost = false;
  private rafId: number | null = null;
  private destroyed = false;
  private fpsFrames = 0;
  private lastFpsTime = performance.now();
  private currentFps = 60;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  /** Phase 21 slow-motion Wreck Cam multiplier (default 1.0). */
  public get simTimeScale(): number { return this.train ? this.train.simTimeScale : 1.0; }
  public set simTimeScale(scale: number) { this.train?.setSimTimeScale(scale); }

  public async init(): Promise<void> {
    const qParam = new URLSearchParams(window.location.search).get('quality') as QualityTierId | null;
    if (qParam && qParam in QUALITY_PRESETS) this.qualityId = qParam;

    this.renderer = createWorldRenderer(this.canvas, this.qualityId);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.18, QUALITY_PRESETS[this.qualityId].cameraFar);
    await this.world.init(this.renderer, this.scene, this.camera, this.qualityId, this.isMobile, setLoading);

    setLoading('Erecting semaphores, speed boards & stopping zones…', 82);
    this.session = new GameSession(this.world.route);
    const startS = this.world.route.stations[0].s;
    this.audio = new SteamAudioEngine();
    this.cameraRig = new CameraRig(this.world.route, startS);

    this.bus.on('audio:unlock', () => this.audio.unlock());
    this.bus.on('train:shovel', () => this.audio.playShovelCoal());
    this.bus.on('ui:modalChanged', ({ paused }) => {
      this.train?.controls.setPaused(paused);
      this.audio?.setPaused(paused);
    });

    setLoading('Assembling Highland No. 42, valve gear, cab & carriages…', 94);
    this.train = new TrainController({
      bus: this.bus, route: this.world.route, scene: this.scene,
      textures: this.world.textures!, qualityId: this.qualityId, startS,
      callbacks: {
        onRequestProSteam: () => { if (!this.ui.settings.proSteam) this.ui.accessibility.setProSteam(true); },
        onModeCycle: () => this.ui.cycleDrivingMode(),
        onModeChangeToast: (m) => { this.ui.setModeVisual(m, this.run.callum.mode); this.run.announceModeChange(m); },
        onHoverTip: (tip, x, y) => this.ui.hud.setFloatingTip(tip, x, y),
        onSoundCaption: (k, t, c) => this.ui.triggerSoundCaption(k, t, c),
        onLeverClank: (p) => this.audio.playLeverClank(p),
      },
    });

    this.run = new RunDirector({
      bus: this.bus, world: this.world, train: this.train, session: this.session, cameraRig: this.cameraRig, scene: this.scene,
      getProSteam: () => this.ui.settings.proSteam,
      onShowFiremanLine: (t) => this.ui.showFiremanLine(t),
      onShowSoundCaption: (t) => this.ui.hud.showSoundCaption(t),
      onTriggerSoundCaption: (k, t, c) => this.ui.triggerSoundCaption(k, t, c),
      onShowResults: (title, res, best, nextTitle, meta) => this.ui.showResults(title, res, best, nextTitle, meta),
      onCloseResults: () => this.ui.resultsModal.setOpen(false),
      onSetCameraMode: (m) => this.setCameraMode(m),
      onSyncPaused: () => this.ui.syncPausedState(),
      onAudioReset: () => this.audio?.reset(this.train.physics.state),
      onPlayBagpipes: () => this.audio.playBagpipes(),
      onPlayMailCatch: () => this.audio.playMailCatch(),
      onPlayArrivalFanfare: (pinpoint) => this.audio.playStationArrivalFanfare(pinpoint),
    });

    this.ui = new UiManager({
      bus: this.bus, world: this.world, train: this.train, run: this.run, session: this.session,
      cameraRig: this.cameraRig, audio: this.audio, isMobile: this.isMobile, devMode: this.devMode,
      getQualityId: () => this.qualityId, onQualityChange: (id) => this.applyQuality(id),
      onSetCameraMode: (m) => this.setCameraMode(m),
      onCameraCycle: () => this.setCameraMode(CAM_ORDER[(CAM_ORDER.indexOf(this.cameraRig.mode) + 1) % CAM_ORDER.length]),
      onCabLeanToggle: () => { const l = this.cameraRig.toggleCabLeanOut(); this.ui.hud.setCabLeanOut(l); this.ui.showCabLeanToast(l); },
      onTitleDismiss: (action, lvl) => { this.audio.unlock(); this.cameraRig.dismissTitleOrbit(this.ui.reducedMotion); this.run.handleTitleDismiss(action, lvl); },
      onSettingsChange: (s) => { this.run.callum.mode = s.firemanMode; this.train.applyProSteamMode(s.proSteam, false); this.ui.setModeVisual(this.train.controls.mode, this.run.callum.mode); },
      onRenderFrame: () => { this.render(); return this.canvas; },
    });
    this.ui.hud.setActiveCamera(this.cameraRig.mode);
    this.ui.hud.setCabLeanOut(this.cameraRig.cabLeanOut);
    this.run.callum.mode = this.ui.settings.firemanMode;
    this.train.applyProSteamMode(this.ui.settings.proSteam, true);
    this.ui.setModeVisual(this.train.controls.mode, this.run.callum.mode);
    this.run.applyLocoAndUpgrades();
    const { initialLevel, hasBypassParam } = this.run.bootInitialMode(new URLSearchParams(window.location.search), this.devMode);
    if (initialLevel && !hasBypassParam) this.ui.openTitleCurtain(initialLevel, () => this.cameraRig.startTitleOrbit());
    this.inputBinder = new InputBinder({
      canvas: this.canvas, camera: this.camera, renderer: this.renderer, cameraRig: this.cameraRig,
      hitTestCab: (r) => this.train.cab.hitTest(r), applyCabDrag: (id, dx, dy, p) => this.train.cab.applyDrag(id, dx, dy, p),
      getPhysicsState: () => this.train.physics.state, onUnlockAudio: () => this.bus.emit('audio:unlock'),
      onSetCameraMode: (m) => this.setCameraMode(m), onTogglePhoto: () => this.ui.togglePhoto(),
      onToggleLogbook: () => this.ui.toggleLogbook(), onToggleDepot: () => this.ui.toggleDepot(),
      onToggleMap: () => this.ui.toggleMap(), onCloseModals: () => this.ui.handleEscape(),
      onToggleMinimalHud: () => { this.ui.toggleMinimalHud(); },
      onCabLeanToggle: (l) => { this.ui.hud.setCabLeanOut(l); this.ui.showCabLeanToast(l); },
      onCabQuickTap: (id) => this.train.handleCabQuickTap(id), onCabWhistleRelease: () => this.train.releaseCabWhistle(),
      onHoverTip: (tip, x, y) => this.ui.hud.setFloatingTip(tip, x, y), onHoverControl: (id) => this.train.cab.setHoveredControl(id),
      isPaused: () => this.ui.isPaused, isLookAllowedWhenPaused: () => this.ui.photoMode.isOpen,
      onResize: (w, h) => this.world.handleResize(w, h, this.renderer),
    });
    this.devTools = new DevTools({
      devMode: this.devMode, renderer: this.renderer, route: this.world.route, physics: this.train.physics,
      controls: this.train.controls, atmosphere: this.world.atmosphere, weather: this.world.weather, cameraRig: this.cameraRig,
      getFps: () => this.currentFps, onSetCameraMode: (m) => this.setCameraMode(m), onAfterJump: () => this.train.resetAccumulator(),
    });
    const startSmp = this.world.route.sampleAtS(startS);
    this.world.warmAround(startSmp.pos, startSmp.inTunnel, false);
    setLoading('Highland No. 42 steaming — all aboard!', 100);
    this.ui.dismissLoaderSoon();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private setCameraMode(mode: CameraMode): void {
    this.cameraRig.setMode(mode, this.train.physics.state.s);
    this.ui.hud.setActiveCamera(mode);
    this.train.controls.setDroneInputLocked(mode === 'drone');
    if (mode !== 'cab') this.train.cab.setHoveredControl(null);
    this.bus.emit('camera:changed', { mode, cabLeanOut: this.cameraRig.cabLeanOut });
  }

  private applyQuality(id: QualityTierId): void {
    this.qualityId = id;
    this.world.applyQuality(id, this.renderer, this.scene, this.camera);
    this.train.setQuality(id);
    this.bus.emit('quality:changed', { tier: id });
  }

  private readonly loop = (): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);
    this.update(Math.min(this.clock.getDelta(), 0.05));
    this.render();
  };

  public update(dt: number): void {
    this.fpsFrames++;
    const now = performance.now();
    if (now - this.lastFpsTime >= 450) { this.currentFps = Math.round((this.fpsFrames * 1000) / (now - this.lastFpsTime)); this.fpsFrames = 0; this.lastFpsTime = now; }

    const simDt = dt * this.train.simTimeScale;
    const paused = this.ui.isPaused;
    const step = this.train.stepFixed(dt, { isPaused: () => this.ui.isPaused, railWetness: this.world.weather.state.railWetness, snowCover: this.world.weather.state.snowCover, onFixedStep: (fdt) => this.run.stepFixed(fdt) });
    const { opsTel, horizonMarkers, auroraTarget } = this.run.updateFrame(simDt, paused, step.ctrl, step.sp);
    this.train.locoVelWorld.copy(step.renderSp.tan).multiplyScalar(this.train.physics.state.speedMs);
    const { wx, atm } = this.world.update(simDt, { renderer: this.renderer, scene: this.scene, camera: this.camera, renderS: step.renderS, renderSp: step.renderSp, speedMs: this.train.physics.state.speedMs, locoVelWorld: this.train.locoVelWorld, cameraMode: this.cameraRig.mode, isPaused: paused, reducedMotion: this.ui.reducedMotion, auroraTarget });
    const vDt = this.ui.titleCurtain.isOpen && !this.contextLost ? dt : (paused ? 0 : simDt);
    this.train.updateVisuals(vDt, simDt, { isPaused: paused, renderS: step.renderS, renderSp: step.renderSp, renderWheelAngle: step.renderWheelAngle, renderWheelTravel: step.renderWheelTravel, ctrl: step.ctrl, cameraMode: this.cameraRig.mode, cabLeanOut: this.cameraRig.cabLeanOut, cabLeanBlend: this.cameraRig.cabLeanBlendValue, lampFactor: atm.lampFactor, headlampFactor: atm.headlampFactor, snowCover: wx.snowCover, rainAmount: wx.rainAmount });
    this.cameraRig.update(vDt, this.camera, step.renderSp, this.train.basisMat, this.train.physics.state, this.train.consist.getPassengerWindowObject(), this.ui.reducedMotion, step.renderCabSway);

    if (!paused) {
      this.audio.update({
        dt: simDt, phys: this.train.physics.state, whistlePull: this.train.getWhistlePull(step.ctrl),
        inTunnel: step.renderSp.inTunnel, onBridge: step.renderSp.onBridge,
        isCabCam: this.cameraRig.mode === 'cab', isTracksideCam: this.cameraRig.mode === 'trackside',
        curvature: step.renderSp.curvature, elevM: step.renderSp.pos.y, fireboxOpen: this.train.cab.isFireboxOpen(),
        sandersOn: step.ctrl.sanders, dopplerRatio: this.train.computeDopplerRatio(this.camera.position, step.renderSp.pos, this.cameraRig.mode === 'trackside'),
        rainAmount: wx.rainAmount, windStrength: wx.windStrength,
      });
    }
    this.ui.updateFrame({ opsTel, horizonMarkers, ctrl: step.ctrl, sp: step.sp, fps: this.currentFps, drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles });
  }

  private readonly onContextLost = (e: Event): void => { e.preventDefault(); this.contextLost = true; if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; } this.ui.setContextLost(true); this.bus.emit('ui:toast', { text: 'Graphics context lost — attempting automatic recovery…', kind: 'warn', durationSec: 6.0 }); };
  private readonly onContextRestored = (): void => { if (this.destroyed) return; this.contextLost = false; this.world.onContextRestored(this.renderer, this.scene, this.camera); this.train.setQuality(this.qualityId); this.ui.setContextLost(false); this.bus.emit('ui:toast', { text: 'Graphics context restored.', kind: 'good', durationSec: 3.0 }); this.clock.getDelta(); if (this.rafId === null) this.rafId = requestAnimationFrame(this.loop); };
  public render(): void { if (!this.contextLost) this.world.render(this.renderer, this.scene, this.camera); }
  public reset(): void { this.run.resetRun(); }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.devTools?.dispose(); this.inputBinder?.dispose(); this.ui?.dispose(); this.audio?.dispose();
    this.train?.dispose(); this.run?.dispose(); this.world.dispose(); this.bus.clear(); this.renderer?.dispose();
  }
}

const app = new HighlandSteamApp(document.getElementById('app-canvas') as HTMLCanvasElement);
app.init().catch((err) => { console.error(err); setLoading(`Failed to initialize: ${err instanceof Error ? err.message : String(err)}`, 100); });
