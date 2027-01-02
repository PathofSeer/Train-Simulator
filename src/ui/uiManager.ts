import * as THREE from 'three';
import type { QualityTierId } from '../config/quality';
import type { SteamAudioEngine } from '../audio/index';
import type { RunDirector } from '../app/runDirector';
import type { GameSession } from '../app/session';
import type { CameraRig } from '../app/cameraRig';
import type { TrainController } from '../train/trainController';
import type { ControlsSnapshot } from '../train/controls';
import type { ControlMode } from '../train/physics';
import { BIOME_LABELS, type WorldManager } from '../world/worldManager';
import type { OperationsTelemetry, SignalAspect } from '../world/operations';
import type { HorizonMarker } from '../world/operationsLogic';
import type { RouteSample } from '../world/routeData';
import type { FiremanMode } from '../career/fireman';
import type { LevelDef, LevelScoreBreakdown } from '../game/levelTypes';
import type { EventBus, GameEvents, ModalId } from '../core/events';
import type { Disposable } from '../core/lifecycle';
import type { CameraMode } from '../core/types';
import { DrivingHud } from './hud';
import { PhotoModeOverlay } from './photoMode';
import { LogbookModal } from './logbook';
import { DepotModal } from './depot';
import { RouteMapModal } from './routeMap';
import { AccessibilityModal, type AccessibilitySettings } from './accessibility';
import { ResultsModal } from './resultsModal';
import { PauseMenu } from './pauseMenu';
import { TitleCurtain } from './titleCurtain';

export function setLoading(text: string, pct: number): void {
  const s = document.getElementById('loading-status');
  const f = document.getElementById('loading-fill');
  if (s) s.textContent = text;
  if (f) f.style.width = `${pct}%`;
}

export interface UiManagerOptions {
  bus: EventBus<GameEvents>;
  world: WorldManager;
  train: TrainController;
  run: RunDirector;
  session: GameSession;
  cameraRig: CameraRig;
  audio: SteamAudioEngine;
  isMobile: boolean;
  devMode: boolean;
  getQualityId(): QualityTierId;
  onQualityChange(tier: QualityTierId): void;
  onSetCameraMode(mode: CameraMode): void;
  onCameraCycle(): void;
  onCabLeanToggle(): void;
  onTitleDismiss(action: 'start' | 'freeroam', level: LevelDef): void;
  onSettingsChange(s: AccessibilitySettings): void;
  onRenderFrame(): HTMLCanvasElement;
}

export interface UiFrameContext {
  opsTel: OperationsTelemetry;
  horizonMarkers: HorizonMarker[];
  ctrl: ControlsSnapshot;
  sp: RouteSample;
  fps: number;
  drawCalls: number;
  triangles: number;
}

/**
 * Owns DrivingHud, PauseMenu, all 5 modals, PhotoModeOverlay, TitleCurtain,
 * modal exclusivity, pause-state synchronization, and toast/Callum/caption routing.
 */
export class UiManager implements Disposable {
  public readonly hud: DrivingHud;
  public readonly photoMode: PhotoModeOverlay;
  public readonly logbook: LogbookModal;
  public readonly depot: DepotModal;
  public readonly routeMap: RouteMapModal;
  public readonly accessibility: AccessibilityModal;
  public readonly resultsModal: ResultsModal;
  public readonly pauseMenu: PauseMenu;
  public readonly titleCurtain = new TitleCurtain();

  public isPaused = false;
  public reducedMotion = false;

  private readonly bus: EventBus<GameEvents>;
  private readonly opts: UiManagerOptions;
  private contextLost = false;
  private loaderTimer: number | null = null;
  private readonly captionCooldowns = new Map<string, number>();

  constructor(opts: UiManagerOptions) {
    this.opts = opts;
    this.bus = opts.bus;
    const { world, train, run, session, cameraRig, audio } = opts;
    const syncPause = () => this.syncPausedState();
    const freeRoamSnap = () => ({
      timePreset: world.atmosphere.state.timePreset,
      season: world.atmosphere.state.season,
      weather: world.weather.state.preset,
    });

    this.photoMode = new PhotoModeOverlay(document.body, {
      onTogglePause: (paused) => {
        this.syncPausedState();
        if (paused) {
          this.photoMode.updateCaption({
            landmark: world.getLandmarkAt(train.physics.state.s),
            timeLabel: world.atmosphere.state.timeLabel,
            season: world.atmosphere.state.season,
            weatherLabel: world.weather.state.label,
          });
        }
      },
      onCameraChange: (m) => {
        if (m === 'cab' && cameraRig.mode === 'cab') opts.onCabLeanToggle();
        else opts.onSetCameraMode(m);
      },
      renderFrame: () => opts.onRenderFrame(),
    });

    this.resultsModal = new ResultsModal(document.body, {
      onRetry: () => run.resetRun(),
      onNextLeg: () => { if (run.pendingNextLevel) run.startLevel(run.pendingNextLevel); },
      onLogbook: () => {
        this.logbook.setFreeRoamConditions(freeRoamSnap());
        this.logbook.setOpen(true, session.careerSave, run.operations.pounds);
      },
      onFreeRoam: () => run.exitLevelToFreeRoam(),
      onMenu: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.logbook = new LogbookModal(document.body, {
      onStartRun: (r) => run.startCareerRun(r),
      onStartLevel: (lvl) => run.startLevel(lvl),
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.depot = new DepotModal(document.body, {
      onBuyUpgrade: (id) => {
        const msg = run.buyUpgrade(id);
        if (!msg) return;
        this.depot.render(session.careerSave, run.operations.pounds);
        this.bus.emit('ui:toast', { text: msg, kind: 'good', durationSec: 3.0 });
      },
      onBuyOrSelectLoco: (spec) => {
        const res = run.buyOrSelectLoco(spec);
        if (!res.ok) return;
        this.depot.render(session.careerSave, run.operations.pounds);
        this.bus.emit('ui:toast', {
          text: res.msg,
          kind: res.kind,
          durationSec: res.kind === 'good' ? 3.5 : 2.8,
        });
      },
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.routeMap = new RouteMapModal(
      document.body,
      world.route,
      syncPause,
      () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
    );

    this.accessibility = new AccessibilityModal(document.body, {
      initialQuality: opts.getQualityId(),
      initialMixer: audio.mixer,
      onChange: (s) => {
        this.reducedMotion = s.reducedMotion;
        this.hud.setColorblindSignals(s.colorblindSignals);
        this.hud.setVisualCaptions(s.visualCaptions);
        this.routeMap.setColorblind(s.colorblindSignals);
        opts.onSettingsChange(s);
      },
      onQualityChange: (id) => opts.onQualityChange(id),
      onAudioMixer: (patch) => {
        this.bus.emit('audio:unlock');
        audio.setMixer(patch);
      },
      onFreeRoamConditions: (patch) => run.applyFreeRoamConditions(patch),
      onMinimalHudChange: (on) => this.hud.setMinimalMode(on),
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onBeforeOpen: () => this.accessibility.syncControls(
        audio.mixer,
        opts.getQualityId(),
        { ...freeRoamSnap(), inScriptedLevel: Boolean(session.activeLevelDef) },
        this.hud.isMinimalMode,
      ),
      onTogglePause: syncPause,
      onResetCareer: () => run.resetCareer(),
    });

    this.pauseMenu = new PauseMenu(document.body, {
      onResume: () => {},
      onRestart: () => run.resetRun(),
      onOpenLogbook: () => this.toggleLogbook(true),
      onOpenDepot: () => this.toggleDepot(true),
      onOpenMap: () => this.toggleMap(true),
      onOpenPhoto: () => this.togglePhoto(true),
      onOpenSettings: () => {
        this.closeAllModals('access');
        this.accessibility.setOpen(true);
      },
      onTogglePause: syncPause,
    });

    this.hud = new DrivingHud(
      document.getElementById('hud-root')!,
      world.route.totalLength,
      world.route.bookmarks,
      opts.getQualityId(),
      train.controls.mode,
      opts.isMobile,
      opts.devMode,
      {
        onCameraChange: (m) => opts.onSetCameraMode(m),
        onCameraCycle: () => opts.onCameraCycle(),
        onCabLeanToggle: () => opts.onCabLeanToggle(),
        onPauseMenuToggle: () => this.togglePauseMenu(),
        onTriggerMoment: (id) => run.triggerMoment(id),
        onTimePreset: (p) => world.atmosphere.setTimePreset(p),
        onSeasonChange: (s) => world.atmosphere.setSeason(s),
        onWeatherPreset: (w) => world.weather.setPreset(w),
        onAutoCycleToggle: (on) => world.atmosphere.setAutoCycle(on),
        onAutoWeatherToggle: (on) => world.weather.setAutoWeather(on),
        onJumpToS: (s, cam) => run.jumpToS(s, cam),
        onScrubS: (s) => run.jumpToS(s),
        onQualityChange: (id) => opts.onQualityChange(id),
        onEasyLever: (v) => train.setEasyLever(v),
        onThrottle: (v) => train.setThrottle(v),
        onSetBackToggle: () => train.toggleSetBack(),
        onShedRepair: () => run.repairBoiler(),
        onRegulator: (v) => train.setRegulator(v),
        onReverser: (v) => { train.controls.reverser = v; },
        onBrake: (v) => train.setBrake(v),
        onDamper: (v) => { train.controls.damper = v; },
        onSandersToggle: (on) => train.setSandersOn(on),
        onInjectorToggle: () => { train.controls.injector = !train.controls.injector; },
        onCoal: () => train.controls.triggerShovelCoal(),
        onWhistle: (down) => {
          train.setWhistleHeld(down);
          if (down) this.hud.showSoundCaption('[Valley Whistle Echo]');
        },
        onEmergency: () => train.toggleEmergencyBrake(),
        onForceSignal: (aspect) => run.forceSignal(aspect),
        onResetSave: () => run.operations.resetSave(),
        onAudioMixer: (patch) => {
          this.bus.emit('audio:unlock');
          audio.setMixer(patch);
        },
      },
    );

    this.reducedMotion = this.accessibility.settings.reducedMotion;
    this.hud.setColorblindSignals(this.accessibility.settings.colorblindSignals);
    this.hud.setVisualCaptions(this.accessibility.settings.visualCaptions);
    this.routeMap.setColorblind(this.accessibility.settings.colorblindSignals);
  }

  public get settings(): AccessibilitySettings {
    return this.accessibility.settings;
  }

  public getActiveModal(): ModalId | null {
    if (this.photoMode.isOpen) return 'photo';
    if (this.logbook.isOpen) return 'logbook';
    if (this.depot.isOpen) return 'depot';
    if (this.routeMap.isOpen) return 'map';
    if (this.accessibility.isOpen) return 'access';
    if (this.resultsModal.isOpen) return 'results';
    if (this.pauseMenu.isOpen) return 'pause';
    return null;
  }

  public closeAllModals(except?: ModalId): void {
    if (except !== 'photo' && this.photoMode.isOpen) this.photoMode.setOpen(false);
    if (except !== 'logbook' && this.logbook.isOpen) this.logbook.setOpen(false);
    if (except !== 'depot' && this.depot.isOpen) this.depot.setOpen(false);
    if (except !== 'map' && this.routeMap.isOpen) this.routeMap.setOpen(false);
    if (except !== 'access' && this.accessibility.isOpen) this.accessibility.setOpen(false);
    if (except !== 'results' && this.resultsModal.isOpen) this.resultsModal.setOpen(false);
    if (except !== 'pause' && this.pauseMenu.isOpen) this.pauseMenu.setOpen(false);
  }

  public togglePauseMenu(): void {
    if (this.titleCurtain.isOpen) return;
    if (!this.pauseMenu.isOpen) {
      this.closeAllModals('pause');
      this.pauseMenu.setContext({
        legTitle: this.opts.session.activeLevelDef?.title ?? null,
        pounds: this.opts.run.operations.pounds,
        proSteam: this.accessibility.settings.proSteam,
      });
    }
    this.pauseMenu.toggle();
  }

  public togglePhoto(forceOpen = false): void {
    if (forceOpen || !this.photoMode.isOpen) this.closeAllModals('photo');
    if (forceOpen) this.photoMode.setOpen(true);
    else this.photoMode.toggle();
  }

  public toggleLogbook(forceOpen = false): void {
    const { world, session, run } = this.opts;
    if (forceOpen || !this.logbook.isOpen) {
      this.closeAllModals('logbook');
      this.logbook.setFreeRoamConditions({
        timePreset: world.atmosphere.state.timePreset,
        season: world.atmosphere.state.season,
        weather: world.weather.state.preset,
      });
    }
    if (forceOpen) this.logbook.setOpen(true, session.careerSave, run.operations.pounds);
    else this.logbook.toggle(session.careerSave, run.operations.pounds);
  }

  public toggleDepot(forceOpen = false): void {
    const { session, run } = this.opts;
    if (forceOpen || !this.depot.isOpen) this.closeAllModals('depot');
    if (forceOpen) this.depot.setOpen(true, session.careerSave, run.operations.pounds);
    else this.depot.toggle(session.careerSave, run.operations.pounds);
  }

  public toggleMap(forceOpen = false): void {
    if (forceOpen || !this.routeMap.isOpen) this.closeAllModals('map');
    if (forceOpen) this.routeMap.setOpen(true);
    else this.routeMap.toggle();
  }

  public handleEscape(): void {
    if (this.titleCurtain.isOpen) return;
    const subOpen = this.photoMode.isOpen
      || this.logbook.isOpen
      || this.depot.isOpen
      || this.routeMap.isOpen
      || this.accessibility.isOpen
      || this.resultsModal.isOpen;
    if (subOpen) this.closeAllModals();
    else this.togglePauseMenu();
  }

  public toggleMinimalHud(): boolean {
    const on = this.hud.toggleMinimalMode();
    this.bus.emit('ui:toast', {
      text: on ? 'Minimal Cinema HUD — press U to restore' : 'Full HUD restored',
      kind: 'info',
      durationSec: 2.2,
    });
    return on;
  }

  public openTitleCurtain(level: LevelDef, onStartOrbit: () => void): void {
    onStartOrbit();
    this.titleCurtain.open(level, {
      onDismiss: (action, lvl) => {
        this.titleCurtain.dismiss(this.reducedMotion);
        this.syncPausedState();
        this.opts.onTitleDismiss(action, lvl);
      },
    });
    this.syncPausedState();
  }

  public setContextLost(lost: boolean): void {
    this.contextLost = lost;
    this.syncPausedState();
  }

  public syncPausedState(): void {
    this.isPaused = this.contextLost
      || this.titleCurtain.isOpen
      || this.photoMode.isOpen
      || this.logbook.isOpen
      || this.depot.isOpen
      || this.resultsModal.isOpen
      || this.routeMap.isOpen
      || this.accessibility.isOpen
      || this.pauseMenu.isOpen;
    this.bus.emit('ui:modalChanged', {
      modal: this.getActiveModal(),
      paused: this.isPaused,
    });
  }

  public showResults(
    title: string,
    result: LevelScoreBreakdown,
    bestScore: number,
    nextLegTitle: string | null,
    meta: { isNewPb: boolean; hadPriorBest: boolean },
  ): void {
    this.closeAllModals('results');
    this.resultsModal.show(title, result, bestScore, nextLegTitle, meta);
  }

  public triggerSoundCaption(key: string, text: string, cooldownSec: number): void {
    const now = performance.now();
    const last = this.captionCooldowns.get(key) ?? -Infinity;
    if (now - last < cooldownSec * 1000) return;
    this.captionCooldowns.set(key, now);
    this.hud.showSoundCaption(text);
  }

  public showFiremanLine(text: string): void {
    this.hud.showFiremanLine(text);
  }

  public showCabLeanToast(leaning: boolean): void {
    const hint = this.opts.isMobile
      ? (leaning ? 'tap Inside Cab for interior' : 'tap Lean Out to look ahead')
      : (leaning ? 'press 1 or tap Inside Cab for interior' : 'press 1 or tap Lean Out to look ahead');
    this.bus.emit('ui:toast', {
      text: leaning ? `Cab View: Leaning Out (${hint})` : `Cab View: Inside Footplate (${hint})`,
      kind: 'info',
      durationSec: 2.4,
    });
  }

  public cycleDrivingMode(): void {
    if (!this.settings.proSteam) {
      this.accessibility.setFiremanMode('assisting');
      this.accessibility.setProSteam(true);
      this.bus.emit('ui:toast', { text: 'Pro Steam + Callum — manual levers with fireman assist.', kind: 'info', durationSec: 3.2 });
    } else if (this.opts.run.callum.mode === 'assisting') {
      this.accessibility.setFiremanMode('advisory');
      this.setModeVisual('driver', 'advisory');
      this.bus.emit('ui:toast', { text: 'Pro Steam Manual — Callum advisory only; full Mastery bonus active.', kind: 'info', durationSec: 3.2 });
    } else {
      this.accessibility.setProSteam(false);
      this.bus.emit('ui:toast', { text: 'Modern Core — 5-control driving (auto cutoff & damper).', kind: 'info', durationSec: 3.0 });
    }
  }

  public setModeVisual(mode: ControlMode, firemanMode: FiremanMode): void {
    this.hud.setModeVisual(mode, firemanMode);
  }

  public dismissLoaderSoon(): void {
    this.loaderTimer = window.setTimeout(() => {
      document.getElementById('loading-overlay')?.classList.add('hidden');
    }, 260);
  }

  public updateFrame(ctx: UiFrameContext): void {
    const { world, train, session, cameraRig, audio } = this.opts;
    this.routeMap.update(train.physics.state.s, ctx.opsTel.upcomingSignal?.aspect);
    this.hud.update({
      physics: train.physics.state,
      ops: ctx.opsTel,
      audio: audio.getTelemetry(),
      audioMixer: audio.mixer,
      mode: ctx.ctrl.mode,
      proSteam: this.accessibility.settings.proSteam,
      overdrive: Boolean(ctx.ctrl.overdrive),
      easyLever: ctx.ctrl.easyLever,
      easySetBack: Boolean(ctx.ctrl.easySetBack),
      regulator: ctx.ctrl.regulator,
      reverser: ctx.ctrl.reverser,
      brakeCmd: ctx.ctrl.brakeCmd,
      damper: ctx.ctrl.damper,
      sanders: ctx.ctrl.sanders,
      injector: ctx.ctrl.injector,
      emergencyBrake: ctx.ctrl.emergencyBrake,
      onboardingComplete: ctx.ctrl.onboardingComplete,
      gamepadConnected: ctx.ctrl.gamepadConnected,
      elevM: ctx.sp.pos.y,
      gradePct: ctx.sp.grade * 100,
      bankDeg: THREE.MathUtils.radToDeg(ctx.sp.bankAngle),
      biomeLabel: BIOME_LABELS[ctx.sp.biome],
      totalLength: world.route.totalLength,
      fps: ctx.fps,
      drawCalls: ctx.drawCalls,
      triangles: ctx.triangles,
      cameraMode: cameraRig.mode,
      level: session.lastLevelSnap,
      gradientAhead: session.getGradientAhead(train.physics.state.s, ctx.opsTel.nextStation.s),
      horizonMarkers: ctx.horizonMarkers,
      isPaused: this.isPaused,
    });
  }

  public dispose(): void {
    if (this.loaderTimer !== null) {
      window.clearTimeout(this.loaderTimer);
      this.loaderTimer = null;
    }
    this.titleCurtain.dispose();
    document.body.classList.remove('hud-minimal');
    this.hud.dispose();
    this.photoMode.dispose();
    this.logbook.dispose();
    this.depot.dispose();
    this.routeMap.dispose();
    this.accessibility.dispose();
    this.resultsModal.dispose();
    this.pauseMenu.dispose();
  }
}

export type { SignalAspect };
