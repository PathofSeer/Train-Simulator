import type { BiomeBookmark } from '../world/routeData';
import type { QualityTierId } from '../config/quality';
import type { ControlMode, SteamPhysicsState } from '../train/physics';
import type { OperationsTelemetry, SignalAspect } from '../world/operations';
import { formatSignedStationDistance, type HorizonMarker } from '../world/operationsLogic';
import type { AudioMixerSettings, AudioTelemetry } from '../audio/index';
import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import type { MomentId } from '../career/moments';
import type { FiremanMode } from '../career/fireman';
import type { LevelHudSnapshot } from '../game/runner';
import type { GradientStripSample } from '../game/scoring';
import { formatMMSS } from '../core/time';
import type { Disposable } from '../core/lifecycle';
import type { CameraMode } from '../core/types';
export type { CameraMode };
import {
  buildProMicroArcSVG,
  buildRadialRingSVG,
  buildSpeedArcSVG,
  createHorizonRibbon,
  setClassName,
  setInputValue,
  setText,
  setWidthPct,
  updateHorizonRibbon,
  updateProMicroArc,
  updateRadialRing,
  updateSpeedArc,
  type HorizonRibbonHandle,
  type ProMicroArcHandle,
  type RadialRingHandle,
  type SpeedArcHandle,
} from './hudGauges';
import { DevDrawer } from './devDrawer';

export interface HudCallbacks {
  onCameraChange(mode: CameraMode): void;
  onCameraCycle(): void;
  onCabLeanToggle(): void;
  onPhotoModeToggle(): void;
  onLogbookToggle(): void;
  onDepotToggle(): void;
  onMapToggle(): void;
  onAccessToggle(): void;
  onTriggerMoment(id: MomentId): void;
  onTimePreset(preset: TimeOfDayPreset): void;
  onSeasonChange(season: SeasonId): void;
  onWeatherPreset(preset: WeatherPreset): void;
  onAutoCycleToggle(on: boolean): void;
  onAutoWeatherToggle(on: boolean): void;
  onJumpToS(s: number, suggestedCam?: CameraMode): void;
  onScrubS(s: number): void;
  onQualityChange(tier: QualityTierId): void;
  onModeToggle(): void;
  onEasyLever(val: number): void;
  onThrottle(val: number): void;
  onSetBackToggle(): void;
  onLevelRetry(): void;
  onShedRepair(): void;
  onRegulator(val: number): void;
  onReverser(val: number): void;
  onBrake(val: number): void;
  onDamper(val: number): void;
  onSandersToggle(on: boolean): void;
  onInjectorToggle(): void;
  onCoal(): void;
  onWhistle(held: boolean): void;
  onEmergency(): void;
  onForceSignal(aspect: SignalAspect): void;
  onResetSave(): void;
  onAudioMixer(patch: Partial<AudioMixerSettings>): void;
}

export interface HudUpdateData {
  physics: SteamPhysicsState;
  ops: OperationsTelemetry;
  audio: AudioTelemetry;
  audioMixer: AudioMixerSettings;
  mode: ControlMode;
  proSteam: boolean;
  overdrive: boolean;
  easyLever: number;
  easySetBack: boolean;
  regulator: number;
  reverser: number;
  brakeCmd: number;
  damper: number;
  sanders: boolean;
  injector: boolean;
  emergencyBrake: boolean;
  onboardingComplete: boolean;
  gamepadConnected: boolean;
  elevM: number;
  gradePct: number;
  bankDeg: number;
  biomeLabel: string;
  totalLength: number;
  fps: number;
  drawCalls?: number;
  triangles?: number;
  cameraMode: CameraMode;
  level: LevelHudSnapshot | null;
  gradientAhead: GradientStripSample[];
  horizonMarkers: HorizonMarker[];
}

interface VerticalFaderHandle {
  track: HTMLElement;
  fill: HTMLElement;
  thumb: HTMLElement;
  valEl: HTMLElement;
  min: number;
  max: number;
}

function bindVerticalFader(
  track: HTMLElement,
  min: number,
  max: number,
  onValue: (v: number) => void,
): void {
  let activeId: number | null = null;
  const applyFromY = (clientY: number) => {
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return;
    const rawFrac = 1 - (clientY - rect.top) / rect.height;
    const frac = Math.max(0, Math.min(1, rawFrac));
    const v = min + frac * (max - min);
    onValue(v);
  };
  track.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    track.setPointerCapture?.(e.pointerId);
    activeId = e.pointerId;
    track.classList.add('dragging');
    applyFromY(e.clientY);
  });
  track.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activeId) return;
    applyFromY(e.clientY);
  });
  const end = (e: PointerEvent) => {
    if (e.pointerId !== activeId) return;
    activeId = null;
    track.classList.remove('dragging');
  };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  track.addEventListener('lostpointercapture', end);
}

function updateVerticalFader(h: VerticalFaderHandle, value: number, label: string, overdrive = false): void {
  const frac = Math.max(0, Math.min(1, (value - h.min) / (h.max - h.min)));
  const pct = `${(frac * 100).toFixed(1)}%`;
  if (h.fill.style.height !== pct) h.fill.style.height = pct;
  if (h.thumb.style.bottom !== pct) h.thumb.style.bottom = pct;
  setText(h.valEl, label);
  h.track.classList.toggle('is-overdrive', overdrive);
}

export class DrivingHud implements Disposable {
  private root: HTMLElement;
  private callbacks: HudCallbacks;
  private devDrawer: DevDrawer | null = null;

  private hzStation: HTMLElement;
  private hzDist: HTMLElement;
  private hzRibbon: HorizonRibbonHandle;
  private hzSigDot: HTMLElement;
  private hzSigText: HTMLElement;
  private hzTime: HTMLElement;
  private hzPace: HTMLElement;
  private hzPb: HTMLElement;
  private hzComfortWrap: HTMLElement;
  private hzComfortLbl: HTMLElement;
  private hzComfortFill: HTMLElement;

  private hudPounds: HTMLElement;
  private btnMode: HTMLButtonElement;
  private btnCamCycle: HTMLButtonElement;
  private btnCabView: HTMLButtonElement;
  private btnMobileMenu: HTMLButtonElement;
  private topSecondaryWrap: HTMLElement;
  private btnLevelRetry: HTMLButtonElement;
  private btnShedRepair: HTMLButtonElement;

  private onboardingHint: HTMLElement;
  private approachBanner: HTMLElement;
  private promptBanner: HTMLElement;
  private boilerBanner: HTMLElement;
  private slipBanner: HTMLElement;
  private toastBanner: HTMLElement;
  private boardingPanel: HTMLElement;
  private boardingLabel: HTMLElement;
  private boardingFill: HTMLElement;
  private callumCard: HTMLElement;
  private callumText: HTMLElement;
  private soundCaption: HTMLElement;

  private speedArc: SpeedArcHandle;
  private ringPsi: RadialRingHandle;
  private ringCoal: RadialRingHandle;
  private ringWater: RadialRingHandle;
  private ringSand: RadialRingHandle;
  private proArcsWrap: HTMLElement;
  private proCutoffArc: ProMicroArcHandle;
  private proDamperArc: ProMicroArcHandle;
  private revSlider: HTMLInputElement;
  private dmpSlider: HTMLInputElement;

  private faderThrottleDesk: VerticalFaderHandle;
  private faderBrakeDesk: VerticalFaderHandle;
  private faderThrottleTouch: VerticalFaderHandle;
  private faderBrakeTouch: VerticalFaderHandle;

  private btnCoal: HTMLButtonElement;
  private btnSand: HTMLButtonElement;
  private btnWhistle: HTMLButtonElement;
  private btnWater: HTMLButtonElement;
  private btnSetBack: HTMLButtonElement;
  private btnEmergency: HTMLButtonElement;
  private tooltip: HTMLElement;

  private tipTimer: number | null = null;
  private callumTimer: number | null = null;
  private capTimer: number | null = null;
  private colorblindSignals = false;
  private visualCaptionsOn = false;
  private lastSandersOn = false;
  private proSteamOn = false;

  private readonly onWindowPointerDown: (e: PointerEvent) => void;

  constructor(
    root: HTMLElement,
    totalLength: number,
    bookmarks: BiomeBookmark[],
    initialQuality: QualityTierId,
    initialMode: ControlMode,
    _isMobile: boolean,
    devMode: boolean,
    callbacks: HudCallbacks,
  ) {
    this.root = root;
    this.callbacks = callbacks;

    root.innerHTML = `
      <div id="horizon-bar" class="glass-pill" data-tip="Line Horizon — station, next 1.5 km slopes, speed drops, signals & PB ghost">
        <div class="hz-left">
          <span id="hz-station">Glenmore Bridge</span>
          <span id="hz-dist" class="hz-dist">4.14 km</span>
        </div>
        <div class="hz-center">
          <svg id="hz-ribbon-svg" viewBox="0 0 220 26" aria-label="Upcoming 1.5 km line ribbon"></svg>
          <span class="hz-sig">
            <span id="hz-sig-dot" class="sig-dot green"></span>
            <span id="hz-sig-text">CLR</span>
          </span>
        </div>
        <div class="hz-right">
          <span id="hz-time" class="hz-time">5:00</span>
          <span id="hz-pace" class="pace-delta"></span>
          <span id="hz-pb" class="pb-delta"></span>
          <span id="hz-comfort-wrap" class="hz-comfort hidden" data-tip="Passenger comfort">
            <span id="hz-comfort-lbl">100%</span>
            <span class="hz-comfort-track"><span id="hz-comfort-fill"></span></span>
          </span>
        </div>
      </div>

      <div id="top-right-bar">
        <span id="hud-pounds" class="glass-badge" data-tip="Railway Pounds balance">£100</span>
        <button id="btn-mode-toggle" class="brass-btn compact" type="button" data-tip="Cycle Modern Core / Pro Steam + Callum / Pro Steam Manual">Core</button>
        <button id="btn-level-retry" class="brass-btn compact hidden" type="button" data-tip="Restart current level cleanly">Retry</button>
        <button id="btn-shed-repair" class="brass-btn danger compact hidden" type="button" data-tip="Call shed fitters to replace melted fusible plug">Repair</button>
        <button id="btn-cam-cycle" class="brass-btn compact" type="button" data-tip="Cycle Camera (1–5)">Cab</button>
        <button id="btn-cab-view" class="brass-btn compact" type="button" aria-pressed="false" data-tip="Switch inside 3D cab footplate (1)">Inside</button>
        <button id="btn-mobile-menu" class="brass-btn compact" type="button" aria-label="More options" aria-expanded="false" aria-controls="top-secondary-wrap"><svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg></button>
        <div id="top-secondary-wrap">
          <button id="btn-logbook" class="brass-btn compact" type="button" data-tip="1936 Driver's Logbook & Career Runs (L)">Log</button>
          <button id="btn-depot" class="brass-btn compact" type="button" data-tip="Locomotive Depot (D)">Depot</button>
          <button id="btn-map" class="brass-btn compact" type="button" data-tip="20 km Route Map (M)">Map</button>
          <button id="btn-access" class="brass-btn compact" type="button" aria-label="Settings & Pro Steam" data-tip="Settings & Pro Steam"><svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/></svg></button>
          <button id="btn-photo" class="brass-btn compact" type="button" aria-label="Photo Mode" data-tip="Photo Mode (P)"><svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>
          <button id="btn-dev-toggle" class="brass-btn compact${devMode ? '' : ' hidden'}" type="button" data-tip="Inspect drawer">Inspect</button>
          <button id="btn-fullscreen" class="brass-btn compact" type="button" aria-label="Toggle Fullscreen" data-tip="Toggle Fullscreen"><svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg></button>
        </div>
      </div>

      <div id="banner-stack">
        <div id="approach-banner" class="hud-banner approach hidden"></div>
        <div id="prompt-banner" class="hud-banner prompt hidden"></div>
        <div id="onboarding-hint" class="hud-banner">Hold W or drag Throttle up to depart</div>
        <div id="boiler-banner" class="hud-banner bad hidden"></div>
        <div id="slip-banner" class="hud-banner warn hidden">WHEELSLIP! Ease power or engage Sand (X)</div>
        <div id="toast-banner" class="hud-banner hidden"></div>
        <div id="boarding-panel" class="hidden">
          <div id="boarding-label">Boarding Passengers…</div>
          <div class="boarding-track"><div id="boarding-fill"></div></div>
        </div>
        <div id="callum-card" class="hidden">
          <span class="callum-name">Callum:</span>
          <span id="callum-text"></span>
        </div>
        <div id="sound-caption" class="hidden"></div>
      </div>

      <div id="action-chips">
        <button id="btn-coal" class="action-chip" type="button" data-tip="Stoke Coal into Firebox (F)">
          <span class="key-badge">F</span><span class="chip-lbl">Coal</span>
        </button>
        <button id="btn-sand" class="action-chip" type="button" data-tip="Toggle Sanders for rail grip (X)">
          <span class="key-badge">X</span><span class="chip-lbl">Sand</span>
        </button>
        <button id="btn-whistle" class="action-chip" type="button" data-tip="Hold Steam Whistle (H)">
          <span class="key-badge">H</span><span class="chip-lbl">Whistle</span>
        </button>
        <button id="btn-injector" class="action-chip chip-water" type="button" data-tip="Water Injector — refills boiler sight glass (I)">
          <span class="key-badge">I</span><span class="chip-lbl">Water</span>
        </button>
        <button id="btn-setback" class="action-chip hidden" type="button" data-tip="Reverse Set Back (≤10 MPH)">
          <span class="chip-lbl">Set Back</span>
        </button>
        <button id="btn-estop" class="action-chip chip-danger hidden" type="button" data-tip="Emergency Brake (Shift+E)">
          <span class="chip-lbl">E-Stop</span>
        </button>
      </div>

      <div id="touch-paddles" aria-hidden="false">
        <div class="paddle-col left">
          <span class="paddle-lbl">THR</span>
          <div id="touch-thr-track" class="vfader-track touch-paddle thr">
            <div class="redline-zone"></div>
            <div id="touch-thr-fill" class="vfader-fill thr"></div>
            <div id="touch-thr-thumb" class="vfader-thumb thr"></div>
          </div>
          <span id="touch-thr-val" class="paddle-val">0%</span>
        </div>
        <div class="paddle-col right">
          <span class="paddle-lbl">BRK</span>
          <div id="touch-brk-track" class="vfader-track touch-paddle brk">
            <div id="touch-brk-fill" class="vfader-fill brk"></div>
            <div id="touch-brk-thumb" class="vfader-thumb brk"></div>
          </div>
          <span id="touch-brk-val" class="paddle-val">0%</span>
        </div>
      </div>

      <div id="driving-cluster">
        <div id="pro-steam-arcs" class="hidden" data-tip="Pro Steam manual Cutoff (R/T) and Damper (C/V)">
          <div class="pro-micro-col">
            <svg id="arc-cutoff" viewBox="0 0 44 44"></svg>
            <input id="sl-rev" class="pro-mini-range" type="range" min="-0.75" max="0.75" step="0.01" value="0.6" aria-label="Reverser Cutoff" />
          </div>
          <div class="pro-micro-col">
            <svg id="arc-damper" viewBox="0 0 44 44"></svg>
            <input id="sl-dmp" class="pro-mini-range" type="range" min="0" max="1" step="0.01" value="0.55" aria-label="Firebox Damper" />
          </div>
        </div>

        <div id="resource-rings">
          <svg id="ring-psi" class="res-ring" viewBox="0 0 48 48" data-tip="Boiler Steam Pressure (PSI)"></svg>
          <svg id="ring-coal" class="res-ring" viewBox="0 0 48 48" data-tip="Firebox Coal Bed (%)"></svg>
          <svg id="ring-water" class="res-ring" viewBox="0 0 48 48" data-tip="Boiler Sight-Glass Water (%) — sloshes on grades"></svg>
          <svg id="ring-sand" class="res-ring" viewBox="0 0 48 48" data-tip="Sand Supply (%) & Main Air Reservoir (PSI)"></svg>
        </div>

        <div id="desk-faders">
          <div class="desk-fader-col" data-tip="Throttle (W/S) — drag past 100% or hold Shift+W for Redline Overdrive">
            <span class="fader-lbl">THR</span>
            <div id="desk-thr-track" class="vfader-track desk-fader thr">
              <div class="redline-zone"></div>
              <div id="desk-thr-fill" class="vfader-fill thr"></div>
              <div id="desk-thr-thumb" class="vfader-thumb thr"></div>
            </div>
            <span id="desk-thr-val" class="fader-val">0%</span>
          </div>
          <div class="desk-fader-col" data-tip="Westinghouse Air Brake (Space apply / B release)">
            <span class="fader-lbl">BRK</span>
            <div id="desk-brk-track" class="vfader-track desk-fader brk">
              <div id="desk-brk-fill" class="vfader-fill brk"></div>
              <div id="desk-brk-thumb" class="vfader-thumb brk"></div>
            </div>
            <span id="desk-brk-val" class="fader-val">0%</span>
          </div>
        </div>

        <div id="speed-arc-wrap" data-tip="Speed (MPH), Speed Limit notch, inner Throttle/Redline & outer Brake Air arc">
          <svg id="speed-arc-svg" viewBox="0 0 160 160" aria-label="Speedometer and Redline Arc"></svg>
        </div>
      </div>

      <div id="hud-tooltip"></div>
    `;

    this.hzStation = root.querySelector('#hz-station')!;
    this.hzDist = root.querySelector('#hz-dist')!;
    this.hzRibbon = createHorizonRibbon(root.querySelector('#hz-ribbon-svg')!, 15);
    this.hzSigDot = root.querySelector('#hz-sig-dot')!;
    this.hzSigText = root.querySelector('#hz-sig-text')!;
    this.hzTime = root.querySelector('#hz-time')!;
    this.hzPace = root.querySelector('#hz-pace')!;
    this.hzPb = root.querySelector('#hz-pb')!;
    this.hzComfortWrap = root.querySelector('#hz-comfort-wrap')!;
    this.hzComfortLbl = root.querySelector('#hz-comfort-lbl')!;
    this.hzComfortFill = root.querySelector('#hz-comfort-fill')!;

    this.hudPounds = root.querySelector('#hud-pounds')!;
    this.btnMode = root.querySelector('#btn-mode-toggle')!;
    this.btnCamCycle = root.querySelector('#btn-cam-cycle')!;
    this.btnCabView = root.querySelector('#btn-cab-view')!;
    this.btnMobileMenu = root.querySelector('#btn-mobile-menu')!;
    this.topSecondaryWrap = root.querySelector('#top-secondary-wrap')!;
    this.btnLevelRetry = root.querySelector('#btn-level-retry')!;
    this.btnShedRepair = root.querySelector('#btn-shed-repair')!;

    this.onboardingHint = root.querySelector('#onboarding-hint')!;
    this.approachBanner = root.querySelector('#approach-banner')!;
    this.promptBanner = root.querySelector('#prompt-banner')!;
    this.boilerBanner = root.querySelector('#boiler-banner')!;
    this.slipBanner = root.querySelector('#slip-banner')!;
    this.toastBanner = root.querySelector('#toast-banner')!;
    this.boardingPanel = root.querySelector('#boarding-panel')!;
    this.boardingLabel = root.querySelector('#boarding-label')!;
    this.boardingFill = root.querySelector('#boarding-fill')!;
    this.callumCard = root.querySelector('#callum-card')!;
    this.callumText = root.querySelector('#callum-text')!;
    this.soundCaption = root.querySelector('#sound-caption')!;

    this.speedArc = buildSpeedArcSVG(root.querySelector('#speed-arc-svg')!);
    this.ringPsi = buildRadialRingSVG(root.querySelector('#ring-psi')!, 'psi', '#f5d88e');
    this.ringCoal = buildRadialRingSVG(root.querySelector('#ring-coal')!, 'coal', '#ff9447');
    this.ringWater = buildRadialRingSVG(root.querySelector('#ring-water')!, 'water', '#6cd0ff');
    this.ringSand = buildRadialRingSVG(root.querySelector('#ring-sand')!, 'sand', '#e0c784', true);
    this.proArcsWrap = root.querySelector('#pro-steam-arcs')!;
    this.proCutoffArc = buildProMicroArcSVG(root.querySelector('#arc-cutoff')!, 'CUT', '#7fd8ff');
    this.proDamperArc = buildProMicroArcSVG(root.querySelector('#arc-damper')!, 'DMP', '#ffb85c');
    this.revSlider = root.querySelector('#sl-rev') as HTMLInputElement;
    this.dmpSlider = root.querySelector('#sl-dmp') as HTMLInputElement;

    this.faderThrottleDesk = {
      track: root.querySelector('#desk-thr-track')!,
      fill: root.querySelector('#desk-thr-fill')!,
      thumb: root.querySelector('#desk-thr-thumb')!,
      valEl: root.querySelector('#desk-thr-val')!,
      min: 0,
      max: 1.15,
    };
    this.faderBrakeDesk = {
      track: root.querySelector('#desk-brk-track')!,
      fill: root.querySelector('#desk-brk-fill')!,
      thumb: root.querySelector('#desk-brk-thumb')!,
      valEl: root.querySelector('#desk-brk-val')!,
      min: 0,
      max: 1.0,
    };
    this.faderThrottleTouch = {
      track: root.querySelector('#touch-thr-track')!,
      fill: root.querySelector('#touch-thr-fill')!,
      thumb: root.querySelector('#touch-thr-thumb')!,
      valEl: root.querySelector('#touch-thr-val')!,
      min: 0,
      max: 1.15,
    };
    this.faderBrakeTouch = {
      track: root.querySelector('#touch-brk-track')!,
      fill: root.querySelector('#touch-brk-fill')!,
      thumb: root.querySelector('#touch-brk-thumb')!,
      valEl: root.querySelector('#touch-brk-val')!,
      min: 0,
      max: 1.0,
    };

    this.btnCoal = root.querySelector('#btn-coal')!;
    this.btnSand = root.querySelector('#btn-sand')!;
    this.btnWhistle = root.querySelector('#btn-whistle')!;
    this.btnWater = root.querySelector('#btn-injector')!;
    this.btnSetBack = root.querySelector('#btn-setback')!;
    this.btnEmergency = root.querySelector('#btn-estop')!;
    this.tooltip = root.querySelector('#hud-tooltip')!;

    const btnDev = root.querySelector('#btn-dev-toggle') as HTMLButtonElement;
    if (devMode) {
      this.devDrawer = new DevDrawer(root, btnDev, totalLength, bookmarks, initialQuality, callbacks);
    } else {
      btnDev.remove();
    }

    const closeMobileMenu = () => {
      this.topSecondaryWrap.classList.remove('open');
      this.btnMobileMenu.setAttribute('aria-expanded', 'false');
    };
    this.onWindowPointerDown = (e: PointerEvent) => {
      if (!this.topSecondaryWrap.contains(e.target as Node) && e.target !== this.btnMobileMenu) {
        closeMobileMenu();
      }
    };

    this.bindEvents(closeMobileMenu);
    this.setModeVisual(initialMode);
  }

  private bindPointerHold(btn: HTMLButtonElement, onChange: (down: boolean) => void): void {
    const activeIds = new Set<number>();
    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      btn.setPointerCapture?.(e.pointerId);
      activeIds.add(e.pointerId);
      btn.classList.add('active');
      onChange(true);
    });
    const end = (e: PointerEvent) => {
      if (!activeIds.delete(e.pointerId)) return;
      if (activeIds.size === 0) {
        btn.classList.remove('active');
        onChange(false);
      }
    };
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    btn.addEventListener('lostpointercapture', end);
  }

  private bindEvents(closeMobileMenu: () => void): void {
    this.btnMode.addEventListener('click', () => this.callbacks.onModeToggle());

    const btnFs = this.root.querySelector('#btn-fullscreen') as HTMLButtonElement;
    if (!document.documentElement.requestFullscreen) {
      btnFs.style.display = 'none';
    } else {
      btnFs.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => { /* ignore */ });
        } else {
          document.exitFullscreen().catch(() => { /* ignore */ });
        }
      });
    }

    this.btnMobileMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !this.topSecondaryWrap.classList.contains('open');
      this.topSecondaryWrap.classList.toggle('open', willOpen);
      this.btnMobileMenu.setAttribute('aria-expanded', String(willOpen));
    });
    this.topSecondaryWrap.addEventListener('click', closeMobileMenu);
    window.addEventListener('pointerdown', this.onWindowPointerDown);

    const bindMenuBtn = (sel: string, cb: () => void) => {
      this.root.querySelector(sel)!.addEventListener('click', (e) => {
        e.stopPropagation();
        cb();
        closeMobileMenu();
      });
    };
    bindMenuBtn('#btn-logbook', () => this.callbacks.onLogbookToggle());
    bindMenuBtn('#btn-depot', () => this.callbacks.onDepotToggle());
    bindMenuBtn('#btn-map', () => this.callbacks.onMapToggle());
    bindMenuBtn('#btn-access', () => this.callbacks.onAccessToggle());
    bindMenuBtn('#btn-photo', () => this.callbacks.onPhotoModeToggle());

    this.btnCamCycle.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onCameraCycle();
    });
    this.btnCabView.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.btnCabView.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onCabLeanToggle();
    });

    bindVerticalFader(this.faderThrottleDesk.track, 0, 1.15, (v) => this.callbacks.onThrottle(v));
    bindVerticalFader(this.faderThrottleTouch.track, 0, 1.15, (v) => this.callbacks.onThrottle(v));
    bindVerticalFader(this.faderBrakeDesk.track, 0, 1.0, (v) => this.callbacks.onBrake(v));
    bindVerticalFader(this.faderBrakeTouch.track, 0, 1.0, (v) => this.callbacks.onBrake(v));

    const stopProp = (e: Event) => e.stopPropagation();
    for (const inp of [this.revSlider, this.dmpSlider]) {
      inp.addEventListener('pointerdown', stopProp);
    }
    this.revSlider.addEventListener('input', () => this.callbacks.onReverser(Number(this.revSlider.value)));
    this.dmpSlider.addEventListener('input', () => this.callbacks.onDamper(Number(this.dmpSlider.value)));

    this.btnCoal.addEventListener('click', (e) => { e.stopPropagation(); this.callbacks.onCoal(); });
    this.btnSand.addEventListener('click', (e) => { e.stopPropagation(); this.callbacks.onSandersToggle(!this.lastSandersOn); });
    this.btnWater.addEventListener('click', (e) => { e.stopPropagation(); this.callbacks.onInjectorToggle(); });
    this.btnSetBack.addEventListener('click', (e) => { e.stopPropagation(); this.callbacks.onSetBackToggle(); });
    this.btnEmergency.addEventListener('click', (e) => { e.stopPropagation(); this.callbacks.onEmergency(); });
    this.btnLevelRetry.addEventListener('click', (e) => { e.stopPropagation(); this.callbacks.onLevelRetry(); });
    this.btnShedRepair.addEventListener('click', (e) => { e.stopPropagation(); this.callbacks.onShedRepair(); });
    this.bindPointerHold(this.btnWhistle, (down) => this.callbacks.onWhistle(down));

    const hideTip = () => this.setFloatingTip(null, 0, 0);
    this.root.querySelectorAll<HTMLElement>('[data-tip]').forEach((el) => {
      el.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse' && el.dataset.tip) this.setFloatingTip(el.dataset.tip, e.clientX, e.clientY);
      });
      el.addEventListener('pointerleave', hideTip);
      el.addEventListener('click', (e) => {
        if ((e as PointerEvent).pointerType === 'touch' && el.dataset.tip) {
          this.setFloatingTip(el.dataset.tip, e.clientX, e.clientY);
          if (this.tipTimer !== null) window.clearTimeout(this.tipTimer);
          this.tipTimer = window.setTimeout(hideTip, 2200);
        } else {
          hideTip();
        }
      });
    });
  }

  public setFloatingTip(text: string | null, x: number, y: number): void {
    if (!text) {
      this.tooltip.classList.remove('visible');
      return;
    }
    setText(this.tooltip, text);
    this.tooltip.style.left = `${Math.max(8, Math.min(window.innerWidth - 236, x - 90))}px`;
    const topPos = y < 90 ? y + 26 : y - 50;
    this.tooltip.style.top = `${Math.max(8, Math.min(window.innerHeight - 60, topPos))}px`;
    this.tooltip.classList.add('visible');
  }

  public setColorblindSignals(on: boolean): void {
    this.colorblindSignals = on;
  }

  public setVisualCaptions(on: boolean): void {
    this.visualCaptionsOn = on;
    if (!on) this.soundCaption.classList.add('hidden');
  }

  public showFiremanLine(text: string): void {
    setText(this.callumText, text);
    this.callumCard.classList.remove('hidden');
    if (this.callumTimer !== null) window.clearTimeout(this.callumTimer);
    this.callumTimer = window.setTimeout(() => this.callumCard.classList.add('hidden'), 6200);
  }

  public showSoundCaption(text: string): void {
    if (!this.visualCaptionsOn) return;
    setText(this.soundCaption, text);
    this.soundCaption.classList.remove('hidden');
    if (this.capTimer !== null) window.clearTimeout(this.capTimer);
    this.capTimer = window.setTimeout(() => this.soundCaption.classList.add('hidden'), 2600);
  }

  public setProSteam(on: boolean): void {
    this.proSteamOn = on;
    this.proArcsWrap.classList.toggle('hidden', !on);
  }

  public setModeVisual(mode: ControlMode, firemanMode: FiremanMode = 'advisory'): void {
    const isPro = this.proSteamOn || (mode === 'driver' && firemanMode === 'assisting' && this.proSteamOn);
    const label = !this.proSteamOn
      ? 'Core'
      : firemanMode === 'assisting'
        ? 'Pro+AI'
        : firemanMode === 'off'
          ? 'Pro NoAI'
          : 'Pro';
    setText(this.btnMode, label);
    this.btnMode.classList.toggle('active', isPro);
  }

  public setActiveCamera(mode: CameraMode): void {
    this.devDrawer?.setActiveCamera(mode);
    const camLabels: Record<CameraMode, string> = {
      cab: 'Cab',
      chase: 'Chase',
      trackside: 'Side',
      drone: 'Drone',
      passenger: 'Coach',
    };
    setText(this.btnCamCycle, camLabels[mode]);
    this.btnCabView.classList.toggle('hidden', mode !== 'cab');
  }

  public setCabLeanOut(leaningOut: boolean): void {
    const inside = !leaningOut;
    setText(this.btnCabView, inside ? 'Lean Out' : 'Inside');
    this.btnCabView.classList.toggle('active', inside);
    this.btnCabView.setAttribute('aria-pressed', inside ? 'true' : 'false');
    this.btnCabView.dataset.tip = inside
      ? 'Lean out cab window (1)'
      : 'Switch inside 3D cab footplate (1)';
  }

  public update(d: HudUpdateData): void {
    const p = d.physics;
    const ops = d.ops;
    const lvl = d.level;
    this.lastSandersOn = d.sanders;

    if (this.proSteamOn !== d.proSteam) {
      this.setProSteam(d.proSteam);
    }

    // Top-center Line Horizon Bar
    setText(this.hzStation, ops.nextStation.name);
    const distStr = formatSignedStationDistance(ops.signedDistanceToStationM);
    setText(this.hzDist, distStr);
    this.hzDist.classList.toggle('late', ops.overshootM > 0.5);

    const dueSec = lvl ? lvl.bookedTimeSec - lvl.elapsedSec : ops.countdownSec;
    setText(this.hzTime, formatMMSS(dueSec));
    this.hzTime.classList.toggle('late', dueSec < 0);

    if (lvl && lvl.paceDeltaSec !== null) {
      const pd = Math.round(lvl.paceDeltaSec);
      const absPd = Math.abs(pd);
      const mm = Math.floor(absPd / 60);
      const ss = String(absPd % 60).padStart(2, '0');
      const sign = pd > 0 ? '+' : pd < 0 ? '-' : '±';
      setText(this.hzPace, `${sign}${mm}:${ss}`);
      setClassName(this.hzPace, `pace-delta ${pd > 10 ? 'behind' : pd <= 5 ? 'ahead' : 'even'}`);
    } else {
      setText(this.hzPace, '');
      setClassName(this.hzPace, 'pace-delta');
    }

    if (lvl && lvl.pbDeltaSec !== null) {
      const pbd = Math.round(lvl.pbDeltaSec);
      const sign = pbd > 0 ? '+' : pbd < 0 ? '-' : '';
      setText(this.hzPb, `PB ${sign}${pbd}s`);
      setClassName(this.hzPb, `pb-delta ${pbd < 0 ? 'ahead' : pbd > 0 ? 'behind' : 'even'}`);
    } else {
      setText(this.hzPb, '');
      setClassName(this.hzPb, 'pb-delta');
    }

    this.hzComfortWrap.classList.toggle('hidden', !lvl);
    if (lvl) {
      setText(this.hzComfortLbl, `${lvl.comfortPct}%`);
      setWidthPct(this.hzComfortFill, lvl.comfortPct);
      this.hzComfortFill.classList.toggle('low', lvl.comfortPct < 60);
      this.hzComfortFill.classList.toggle('pulse', lvl.comfortDropPulse);
    }

    if (ops.upcomingSignal) {
      setClassName(this.hzSigDot, `sig-dot ${ops.upcomingSignal.aspect}`);
      const cb = this.colorblindSignals
        ? (ops.upcomingSignal.aspect === 'green' ? 'CLR' : ops.upcomingSignal.aspect === 'yellow' ? 'CAU' : 'STP')
        : (ops.upcomingSignal.aspect === 'green' ? 'CLR' : ops.upcomingSignal.aspect === 'yellow' ? 'CAU' : 'STP');
      const lbl = ops.upcomingSignal.aspect === 'red' && ops.upcomingSignal.waitingSec > 0.1
        ? `${cb} ${(4 - ops.upcomingSignal.waitingSec).toFixed(0)}s`
        : `${cb} ${Math.round(ops.upcomingSignal.distanceM)}m`;
      setText(this.hzSigText, lbl);
    } else {
      setClassName(this.hzSigDot, 'sig-dot green');
      setText(this.hzSigText, 'CLR');
    }

    updateHorizonRibbon(this.hzRibbon, d.gradientAhead, d.horizonMarkers, lvl?.pbGhostDistAheadM);

    // Top-right balance & contextual buttons
    setText(this.hudPounds, `£${ops.pounds}`);
    this.btnLevelRetry.classList.toggle('hidden', !lvl);
    this.btnShedRepair.classList.toggle('hidden', Boolean(lvl) || !p.fusiblePlugBlown);

    // Banners
    if (lvl) {
      if (lvl.showApproachCountdown && !lvl.finished) {
        const off = lvl.signedDistToFinishM;
        this.approachBanner.classList.remove('hidden');
        this.approachBanner.classList.toggle('past', off < -0.5);
        setText(
          this.approachBanner,
          off < -0.5 ? `${Math.round(-off)} m PAST STOP` : `${Math.round(Math.max(0, off))} m to STOP`,
        );
      } else {
        this.approachBanner.classList.add('hidden');
      }

      if (lvl.activePrompt && !lvl.finished) {
        this.promptBanner.classList.remove('hidden');
        setText(this.promptBanner, lvl.activePrompt.text);
      } else if (lvl.mailApproach && !lvl.finished) {
        const ma = lvl.mailApproach;
        this.promptBanner.classList.remove('hidden');
        setText(
          this.promptBanner,
          `Mail Exchange (${Math.round(ma.distM)} m) — ${ma.minMPH}–${ma.maxMPH} MPH${ma.whistleTip ? ' & Whistle (H)' : ''}`,
        );
      } else {
        this.promptBanner.classList.add('hidden');
      }
    } else {
      this.approachBanner.classList.add('hidden');
      this.promptBanner.classList.add('hidden');
    }

    this.onboardingHint.classList.toggle('hidden', Boolean(lvl) || d.onboardingComplete || p.absSpeedMPH >= 1.2);
    if (p.fusiblePlugBlown) {
      setClassName(this.boilerBanner, 'hud-banner bad');
      setText(
        this.boilerBanner,
        lvl
          ? 'FUSIBLE PLUG BLOWN — Boiler crown sheet ran dry!'
          : 'FUSIBLE PLUG BLOWN — Tap Repair to re-tube boiler',
      );
    } else if (p.dryCrownSec > 0.25) {
      setClassName(this.boilerBanner, 'hud-banner bad');
      setText(this.boilerBanner, 'CROWN SHEET EXPOSED! Open Water Injector (I) NOW!');
    } else if (p.criticalWater || p.waterGlassPct < 10) {
      setClassName(this.boilerBanner, 'hud-banner bad');
      setText(this.boilerBanner, 'CRITICAL LOW WATER! Engage Injector (I) now!');
    } else if (p.lowWaterWarn || p.waterGlassPct < 20) {
      setClassName(this.boilerBanner, 'hud-banner warn');
      setText(this.boilerBanner, 'Low water glass (<20%) — open Injector (I)');
    } else if (p.lowAirWarn) {
      setClassName(this.boilerBanner, 'hud-banner warn');
      setText(this.boilerBanner, 'LOW AIR (<75 PSI) — release brake to recharge');
    } else {
      setClassName(this.boilerBanner, 'hud-banner bad hidden');
    }

    if (p.slipActive) {
      this.slipBanner.classList.remove('hidden');
      setText(
        this.slipBanner,
        d.sanders ? 'SANDING RAILS — Easing wheelslip…' : 'WHEELSLIP! Ease throttle or engage Sand (X)',
      );
    } else {
      this.slipBanner.classList.add('hidden');
    }

    if (ops.toast) {
      setClassName(this.toastBanner, `hud-banner ${ops.toast.kind}`);
      setText(this.toastBanner, ops.toast.text);
    } else {
      setClassName(this.toastBanner, 'hud-banner hidden');
    }

    this.boardingPanel.classList.toggle('hidden', !ops.boardingActive);
    if (ops.boardingActive) {
      const pct = Math.round(ops.boardingProgress * 100);
      setText(this.boardingLabel, `Boarding at ${ops.nextStation.name}… ${pct}%`);
      setWidthPct(this.boardingFill, pct);
    }

    // Bottom-right Speed / Redline Arc
    updateSpeedArc(this.speedArc, {
      speedMPH: p.absSpeedMPH,
      limitMPH: ops.speedLimitMPH,
      regulator: d.overdrive ? 1.0 : d.regulator,
      brakeCylinderPSI: p.brakeCylinderPSI,
      overdriveActive: p.overdriveActive || d.overdrive,
      setBackActive: d.easySetBack,
      lowAirWarn: p.lowAirWarn,
      emergencyBrake: d.emergencyBrake,
    });

    // 4 Radial Resource Rings
    const psiFrac = (p.boilerPSI - 45) / (215 - 45);
    const psiWarn = p.safetyValveActive || p.boilerPSI < 140;
    const psiColor = p.safetyValveActive ? '#ff6b5e' : p.boilerPSI < 140 ? '#ffc93d' : '#f5d88e';
    updateRadialRing(this.ringPsi, psiFrac, `${Math.round(p.boilerPSI)}`, psiColor, psiWarn);

    const coalWarn = p.coalBed < 25;
    const coalPrime = p.primeFireSec > 0;
    const coalColor = coalPrime ? '#ffe07d' : coalWarn ? '#ff5f4d' : '#ff9447';
    updateRadialRing(this.ringCoal, p.coalBed / 100, `${Math.round(p.coalBed)}%`, coalColor, coalWarn);
    this.ringCoal.svg.classList.toggle('is-prime', coalPrime);

    const wGlassPct = Math.round(p.waterGlassPct);
    const wSlosh = p.waterGlassPct - p.waterLevel;
    const wArrow = wSlosh >= 4 ? '▴' : wSlosh <= -4 ? '▾' : '';
    const waterWarn = p.lowWaterWarn || p.waterGlassPct < 32 || p.dryCrownSec > 0;
    const waterColor = p.criticalWater || p.waterGlassPct < 15 ? '#ff453a' : waterWarn ? '#ffc93d' : '#6cd0ff';
    updateRadialRing(this.ringWater, wGlassPct / 100, `${wGlassPct}${wArrow}`, waterColor, waterWarn);

    const sandWarn = p.sandLevel < 20 || p.lowAirWarn;
    const sandColor = p.sandLevel < 20 ? '#ffc93d' : '#e0c784';
    updateRadialRing(
      this.ringSand,
      p.sandLevel / 100,
      p.lowAirWarn ? `R${Math.round(p.mainReservoirPSI)}` : `${Math.round(p.sandLevel)}%`,
      sandColor,
      sandWarn,
      (p.mainReservoirPSI - 40) / 75,
      p.lowAirWarn ? '#ff5f4d' : '#89d4ff',
    );

    // Pro Steam micro-arcs
    if (d.proSteam) {
      const revFrac = (d.reverser + 0.75) / 1.5;
      updateProMicroArc(
        this.proCutoffArc,
        revFrac,
        `${d.reverser >= 0 ? '+' : ''}${Math.round(d.reverser * 100)}`,
        p.inCutoffSweetSpot ? 'GRV' : 'CUT',
        p.inCutoffSweetSpot ? '#ffe07d' : '#7fd8ff',
        p.inCutoffSweetSpot,
      );
      updateProMicroArc(this.proDamperArc, d.damper, `${Math.round(d.damper * 100)}`, 'DMP', '#ffb85c', false);
      setInputValue(this.revSlider, d.reverser.toFixed(2));
      setInputValue(this.dmpSlider, d.damper.toFixed(2));
    }

    // Vertical Throttle (+Redline) & Brake faders / touch paddles
    const thrVal = d.overdrive ? 1.15 : d.regulator;
    const thrLbl = d.overdrive ? 'RED' : d.easySetBack ? `R${Math.round(d.regulator * 100)}` : `${Math.round(d.regulator * 100)}%`;
    const brkLbl = d.emergencyBrake ? 'E' : `${Math.round(d.brakeCmd * 100)}%`;
    updateVerticalFader(this.faderThrottleDesk, thrVal, thrLbl, d.overdrive || p.overdriveActive);
    updateVerticalFader(this.faderThrottleTouch, thrVal, thrLbl, d.overdrive || p.overdriveActive);
    updateVerticalFader(this.faderBrakeDesk, d.brakeCmd, brkLbl, d.emergencyBrake);
    updateVerticalFader(this.faderBrakeTouch, d.brakeCmd, brkLbl, d.emergencyBrake);

    // Bottom-left / bottom action chips
    this.btnSand.classList.toggle('active', d.sanders);
    this.btnWater.classList.toggle('active', d.injector);
    this.btnWater.classList.toggle('water-alert', p.waterGlassPct < 32 || p.waterLevel < 32 || p.dryCrownSec > 0);
    const showSetBack = d.easySetBack || (p.absSpeedMPH < 0.85 && (ops.overshootM > 0.5 || ops.canSetBack));
    this.btnSetBack.classList.toggle('hidden', !showSetBack);
    this.btnSetBack.classList.toggle('active', d.easySetBack);
    this.btnEmergency.classList.toggle('hidden', !d.proSteam && !d.emergencyBrake);
    this.btnEmergency.classList.toggle('active', d.emergencyBrake);

    if (this.devDrawer) {
      this.devDrawer.update({
        s: p.s,
        fps: d.fps,
        drawCalls: d.drawCalls ?? 0,
        triangles: d.triangles ?? 0,
        audio: d.audio,
        audioMixer: d.audioMixer,
      });
    }
  }

  public dispose(): void {
    window.removeEventListener('pointerdown', this.onWindowPointerDown);
    if (this.tipTimer !== null) window.clearTimeout(this.tipTimer);
    if (this.callumTimer !== null) window.clearTimeout(this.callumTimer);
    if (this.capTimer !== null) window.clearTimeout(this.capTimer);
    this.devDrawer?.dispose();
    this.root.innerHTML = '';
  }
}
