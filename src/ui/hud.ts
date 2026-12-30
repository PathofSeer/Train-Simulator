import type { BiomeBookmark } from '../world/routeData';
import type { QualityTierId } from '../config/quality';
import type { ControlMode, SteamPhysicsState } from '../train/physics';
import type { OperationsTelemetry, SignalAspect } from '../world/operations';
import type { AudioMixerSettings, AudioTelemetry } from '../audio/index';
import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import type { MomentId } from '../career/moments';
import { formatSignedStationDistance } from '../world/operationsLogic';
import type { FiremanMode } from '../career/fireman';
import type { LevelHudSnapshot } from '../game/runner';
import type { GradientStripSample } from '../game/scoring';
import { formatMMSS } from '../core/time';
import type { Disposable } from '../core/lifecycle';
import type { CameraMode } from '../core/types';
export type { CameraMode };
import {
  buildBrassGaugeSVG,
  createGradientStrip,
  setClassName,
  setInputValue,
  setText,
  setWidthPct,
  updateGauge,
  updateGradientStrip,
  type BrassGaugeHandle,
  type GradientStripHandle,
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
}

export class DrivingHud implements Disposable {
  private root: HTMLElement;
  private callbacks: HudCallbacks;
  private devDrawer: DevDrawer | null = null;

  private ttCard: HTMLElement;
  private ttStation: HTMLElement;
  private ttPounds: HTMLElement;
  private ttDist: HTMLElement;
  private ttTime: HTMLElement;
  private ttPace: HTMLElement;
  private ttPb: HTMLElement;
  private ttGrade: HTMLElement;
  private ttBiome: HTMLElement;
  private ttSigDot: HTMLElement;
  private ttSigText: HTMLElement;
  private ttCDist: HTMLElement;
  private ttCSigDot: HTMLElement;
  private ttCSigText: HTMLElement;
  private limitPlaque: HTMLElement;
  private hudLimit: HTMLElement;

  private btnMode: HTMLButtonElement;
  private btnCamCycle: HTMLButtonElement;
  private btnCabView: HTMLButtonElement;
  private btnMobileMenu: HTMLButtonElement;
  private topSecondaryWrap: HTMLElement;

  private onboardingHint: HTMLElement;
  private toastBanner: HTMLElement;
  private boilerBanner: HTMLElement;
  private slipBanner: HTMLElement;
  private boardingPanel: HTMLElement;
  private boardingLabel: HTMLElement;
  private boardingFill: HTMLElement;
  private callumCard: HTMLElement;
  private callumText: HTMLElement;
  private soundCaption: HTMLElement;

  private gSpeed: BrassGaugeHandle;
  private gradStrip: GradientStripHandle;
  private vitalPills: HTMLElement;
  private pillBoiler: HTMLElement;
  private pillBoilerVal: HTMLElement;
  private pillBrake: HTMLElement;
  private pillBrakeVal: HTMLElement;
  private pillFire: HTMLElement;
  private pillTempVal: HTMLElement;
  private barWater: HTMLElement;
  private barCoal: HTMLElement;
  private barSand: HTMLElement;
  private lblWater: HTMLElement;
  private lblCoal: HTMLElement;
  private lblSand: HTMLElement;

  private easyPane: HTMLElement;
  private driverPane: HTMLElement;
  private easyLever: HTMLInputElement;
  private easyLabel: HTMLElement;
  private regSlider: HTMLInputElement;
  private revSlider: HTMLInputElement;
  private brkSlider: HTMLInputElement;
  private dmpSlider: HTMLInputElement;
  private regVal: HTMLElement;
  private revVal: HTMLElement;
  private cutoffGroove: HTMLElement;
  private brkVal: HTMLElement;
  private dmpVal: HTMLElement;
  private btnSandersEasy: HTMLButtonElement;
  private btnSandersDrv: HTMLButtonElement;
  private btnSetBack: HTMLButtonElement;
  private btnLevelRetry: HTMLButtonElement;
  private btnShedRepair: HTMLButtonElement;
  private levelStrip: HTMLElement;
  private comfortFill: HTMLElement;
  private comfortLbl: HTMLElement;
  private approachBanner: HTMLElement;
  private promptBanner: HTMLElement;
  private btnInjector: HTMLButtonElement;
  private btnEmergency: HTMLButtonElement;
  private btnWhistleEasy: HTMLButtonElement;
  private btnWhistleDrv: HTMLButtonElement;
  private tooltip: HTMLElement;

  private tipTimer: number | null = null;
  private callumTimer: number | null = null;
  private capTimer: number | null = null;
  private colorblindSignals = false;
  private visualCaptionsOn = false;
  private lastSandersOn = false;

  private readonly onWindowPointerDown: (e: PointerEvent) => void;
  private readonly onWindowResize = (): void => {
    if (window.innerWidth < 600) this.ttCard.classList.add('collapsed');
  };

  constructor(
    root: HTMLElement,
    totalLength: number,
    bookmarks: BiomeBookmark[],
    initialQuality: QualityTierId,
    initialMode: ControlMode,
    isMobile: boolean,
    devMode: boolean,
    callbacks: HudCallbacks
  ) {
    this.root = root;
    this.callbacks = callbacks;

    root.innerHTML = `
      <div id="hud-top">
        <div id="top-left-cluster">
          <div id="timetable-card" class="panel${isMobile ? ' collapsed' : ''}" data-tip="Pocket-Watch Timetable — tap header to collapse or expand">
            <div id="tt-header">
              <div class="tt-title-wrap">
                <span class="tt-eyebrow">Next Station</span>
                <span id="tt-station">Glenmore Bridge</span>
              </div>
              <div class="tt-right-head">
                <span id="tt-pounds">£100</span>
                <span id="tt-chev">▾</span>
              </div>
            </div>
            <div id="tt-collapsed-strip">
              <span id="tt-c-dist" class="tt-v">4.14 km</span>
              <span class="tt-c-sep">•</span>
              <span id="tt-c-sig-dot" class="sig-dot green"></span>
              <span id="tt-c-sig-text">Line Clear</span>
            </div>
            <div id="tt-body">
              <div class="tt-kv"><span class="tt-k">Distance</span><span id="tt-dist" class="tt-v">4.14 km</span></div>
              <div class="tt-kv"><span class="tt-k">Due In</span><span class="tt-v"><span id="tt-time">4:10</span><span id="tt-pace" class="pace-delta"></span><span id="tt-pb" class="pb-delta"></span></span></div>
              <div class="tt-kv"><span class="tt-k">Grade</span><span id="tt-grade" class="tt-v">LEVEL</span></div>
              <div class="tt-kv"><span class="tt-k">Biome</span><span id="tt-biome" class="tt-v">Loch Shore</span></div>
              <div id="tt-signal-row"><span id="tt-sig-dot" class="sig-dot green"></span><span id="tt-sig-text">Signal Clear</span></div>
            </div>
          </div>
          <div id="limit-plaque" data-tip="Current Trackside Speed Limit (turns red if >3 MPH over)">
            <span id="hud-limit">20</span>
            <span class="limit-sub">MPH</span>
          </div>
        </div>

        <div id="top-right-bar">
          <button id="btn-mode-toggle" class="brass-btn active" type="button" data-tip="Cycle driving mode: Easy → Driver + Callum → Full Manual">Easy Mode</button>
          <button id="btn-level-retry" class="brass-btn compact hidden" type="button" data-tip="Restart current level cleanly">Retry</button>
          <button id="btn-shed-repair" class="brass-btn danger compact hidden" type="button" data-tip="Call shed fitters to replace melted fusible plug and re-light boiler">Shed Repair</button>
          <button id="btn-cam-cycle" class="brass-btn compact" type="button" data-tip="Cycle Camera (1–5)">Cam</button>
          <button id="btn-mobile-menu" class="brass-btn compact" type="button" aria-label="More options" aria-expanded="false" aria-controls="top-secondary-wrap" data-tip="More options"><svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg></button>
          <div id="top-secondary-wrap">
            <button id="btn-logbook" class="brass-btn compact" type="button" data-tip="1936 Driver's Logbook & Career Runs (L)">Log</button>
            <button id="btn-depot" class="brass-btn compact" type="button" data-tip="Locomotive Depot — Upgrades & Heritage Engines (D)">Depot</button>
            <button id="btn-map" class="brass-btn compact" type="button" data-tip="Interactive 20 km Route Map (M)">Map</button>
            <button id="btn-access" class="brass-btn compact" type="button" aria-label="Settings & Accessibility" data-tip="Settings: Graphics Quality, Audio Volume/Mute, Accessibility & AI Fireman"><svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/></svg></button>
            <button id="btn-photo" class="brass-btn compact" type="button" aria-label="Photo Mode" data-tip="Photo Mode & 1936 Vintage Postcard (P)"><svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>
            <button id="btn-dev-toggle" class="brass-btn compact${devMode ? '' : ' hidden'}" type="button" data-tip="Inspect drawer: Cameras, Sky, Weather, Moments & Audio">Inspect</button>
            <button id="btn-fullscreen" class="brass-btn compact" type="button" aria-label="Toggle Fullscreen" data-tip="Toggle Fullscreen"><svg class="hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg></button>
          </div>
        </div>
      </div>

      <div id="banner-stack">
        <div id="level-hud-strip" class="panel hidden">
          <div class="grad-strip-wrap" data-tip="Upcoming gradient over the next 1.5 km">
            <span class="lvl-mini-lbl">Next 1.5 km</span>
            <svg id="grad-strip-svg" viewBox="0 0 150 28" aria-label="Upcoming gradient strip"></svg>
          </div>
          <div class="comfort-wrap" data-tip="Passenger comfort — ease brakes smoothly before stopping">
            <div class="vital-lbl"><span>Comfort</span><span id="comfort-lbl">100%</span></div>
            <div class="vital-track"><div id="comfort-fill" class="vital-fill"></div></div>
          </div>
        </div>
        <div id="approach-banner" class="hud-banner approach hidden"></div>
        <div id="prompt-banner" class="hud-banner prompt hidden"></div>
        <div id="onboarding-hint" class="hud-banner">Push lever forward to depart</div>
        <div id="boiler-banner" class="hud-banner bad hidden"></div>
        <div id="slip-banner" class="hud-banner warn hidden">WHEELSLIP! Ease power or engage Sanders</div>
        <div id="toast-banner" class="hud-banner hidden"></div>
        <div id="boarding-panel" class="hidden">
          <div id="boarding-label">Boarding Passengers…</div>
          <div class="boarding-track"><div id="boarding-fill"></div></div>
        </div>
        <div id="callum-card" class="hidden">
          <span class="callum-name">Callum (Fireman):</span>
          <span id="callum-text"></span>
        </div>
        <div id="sound-caption" class="hidden"></div>
      </div>

      <div id="hud-console" class="panel">
        <button id="btn-cab-view" class="brass-btn compact" type="button" aria-pressed="false" data-tip="Switch inside 3D cab footplate (1)">Inside Cab</button>
        <div id="gauges-row">
          <div class="gauge-wrap" data-tip="Speedometer (MPH) — stay within trackside speed limits">
            <svg id="g-speed" viewBox="0 0 100 100"></svg>
          </div>
          <div id="vital-pills" class="vital-pills hidden">
            <div id="pill-boiler" class="vital-pill" data-tip="Boiler Steam Pressure (PSI) — keep 140–195 PSI; vents at 195 PSI">
              <span class="vp-lbl">BOILER</span><span id="pill-boiler-val" class="vp-val">185 PSI</span>
            </div>
            <div id="pill-brake" class="vital-pill" data-tip="Westinghouse Brake Pipe / Main Reservoir (PSI) — avoid rapid fanning or air runs low">
              <span class="vp-lbl">BRAKE</span><span id="pill-brake-val" class="vp-val">90 / R110</span>
            </div>
            <div id="pill-fire" class="vital-pill" data-tip="Firebox Temperature (°F) — wait between shovels so green coal doesn't cool it">
              <span class="vp-lbl">FIRE</span><span id="pill-temp-val" class="vp-val">880°F</span>
            </div>
          </div>
          <div class="vitals-col" data-tip="Sight-Glass Water (sloshes on grades — keep >10% or fusible plug blows!), Coal Bed, and Sand Supply">
            <div class="vital-bar-wrap">
              <div class="vital-lbl"><span>Water</span><span id="lbl-water">78%</span></div>
              <div class="vital-track"><div id="bar-water" class="vital-fill"></div></div>
            </div>
            <div class="vital-bar-wrap">
              <div class="vital-lbl"><span>Coal</span><span id="lbl-coal">76%</span></div>
              <div class="vital-track"><div id="bar-coal" class="vital-fill"></div></div>
            </div>
            <div class="vital-bar-wrap">
              <div class="vital-lbl"><span>Sand</span><span id="lbl-sand">100%</span></div>
              <div class="vital-track"><div id="bar-sand" class="vital-fill"></div></div>
            </div>
          </div>
        </div>

        <div id="controls-area">
          <div id="easy-controls" class="mode-pane">
            <div class="easy-lever-wrap" data-tip="Combined Power / Coast / Brake Lever — push right to go, left to brake (W/S)">
              <div class="lever-labels">
                <span class="lbl-brake">◄ Brake</span>
                <span id="easy-label" class="lbl-coast">COAST</span>
                <span class="lbl-power">Power ►</span>
              </div>
              <input id="easy-lever" type="range" min="-1" max="1" step="0.01" value="0" aria-label="Power Coast Brake Lever" />
            </div>
            <div class="action-btns">
              <button id="btn-setback" class="brass-btn hidden" type="button" data-tip="Reverse back to the stop mark (capped at 10 MPH)">Set Back</button>
              <button id="btn-sand-easy" class="brass-btn" type="button" data-tip="Sanders — drop sand onto damp rails to stop wheelslip (X)">Sand <span class="key-badge">X</span></button>
              <button id="btn-whistle-easy" class="brass-btn" type="button" data-tip="Steam Whistle — hold to blow (H)">Whistle <span class="key-badge">H</span></button>
            </div>
          </div>

          <div id="driver-controls" class="mode-pane hidden">
            <div class="driver-sliders">
              <label class="ctrl-slider" data-tip="Regulator (Throttle) — steam flow to cylinders (W/S)">
                <span class="ctrl-head"><span>Reg <span class="key-badge">W/S</span></span><span id="val-reg">0%</span></span>
                <input id="sl-reg" type="range" min="0" max="1" step="0.01" value="0" />
              </label>
              <label class="ctrl-slider rev-s" data-tip="Reverser / Cutoff (-75% rev to +75% fwd) — notch back at speed (R/T)">
                <span class="ctrl-head"><span>Cutoff <span class="key-badge">R/T</span><span id="cutoff-groove" class="groove-tag hidden">GROOVE</span></span><span id="val-rev">+60%</span></span>
                <input id="sl-rev" type="range" min="-0.75" max="0.75" step="0.01" value="0.6" />
              </label>
              <label class="ctrl-slider brake-s" data-tip="Train Brake — realistic Westinghouse air lag (Space/B)">
                <span class="ctrl-head"><span>Brake <span class="key-badge">SPC/B</span></span><span id="val-brk">0%</span></span>
                <input id="sl-brk" type="range" min="0" max="1" step="0.01" value="0" />
              </label>
              <label class="ctrl-slider" data-tip="Firebox Damper — controls air draft & boiler heat rate (C/V)">
                <span class="ctrl-head"><span>Damper <span class="key-badge">C/V</span></span><span id="val-dmp">55%</span></span>
                <input id="sl-dmp" type="range" min="0" max="1" step="0.01" value="0.55" />
              </label>
            </div>
            <div class="action-btns">
              <button id="btn-coal" class="brass-btn" type="button" data-tip="Shovel Coal into Firebox (F)">Coal <span class="key-badge">F</span></button>
              <button id="btn-injector" class="brass-btn" type="button" data-tip="Water Injector — refills boiler water level (I)">Inj <span class="key-badge">I</span></button>
              <button id="btn-sand-drv" class="brass-btn" type="button" data-tip="Sanders — restores grip during wheelslip (X)">Sand <span class="key-badge">X</span></button>
              <button id="btn-whistle-drv" class="brass-btn" type="button" data-tip="Steam Whistle — hold to blow (H)">Whst <span class="key-badge">H</span></button>
              <button id="btn-estop" class="brass-btn danger" type="button" data-tip="Emergency Brake — dumps brake pipe immediately (Shift+E)">E-Stop</button>
            </div>
          </div>
        </div>
      </div>

      <div id="hud-tooltip"></div>
    `;

    this.ttCard = root.querySelector('#timetable-card')!;
    this.ttStation = root.querySelector('#tt-station')!;
    this.ttPounds = root.querySelector('#tt-pounds')!;
    this.ttDist = root.querySelector('#tt-dist')!;
    this.ttTime = root.querySelector('#tt-time')!;
    this.ttPace = root.querySelector('#tt-pace')!;
    this.ttPb = root.querySelector('#tt-pb')!;
    this.ttGrade = root.querySelector('#tt-grade')!;
    this.ttBiome = root.querySelector('#tt-biome')!;
    this.ttSigDot = root.querySelector('#tt-sig-dot')!;
    this.ttSigText = root.querySelector('#tt-sig-text')!;
    this.ttCDist = root.querySelector('#tt-c-dist')!;
    this.ttCSigDot = root.querySelector('#tt-c-sig-dot')!;
    this.ttCSigText = root.querySelector('#tt-c-sig-text')!;
    this.limitPlaque = root.querySelector('#limit-plaque')!;
    this.hudLimit = root.querySelector('#hud-limit')!;

    this.btnMode = root.querySelector('#btn-mode-toggle')!;
    this.btnCamCycle = root.querySelector('#btn-cam-cycle')!;
    this.btnCabView = root.querySelector('#btn-cab-view')!;
    this.btnMobileMenu = root.querySelector('#btn-mobile-menu')!;
    this.topSecondaryWrap = root.querySelector('#top-secondary-wrap')!;

    this.onboardingHint = root.querySelector('#onboarding-hint')!;
    this.toastBanner = root.querySelector('#toast-banner')!;
    this.boilerBanner = root.querySelector('#boiler-banner')!;
    this.slipBanner = root.querySelector('#slip-banner')!;
    this.boardingPanel = root.querySelector('#boarding-panel')!;
    this.boardingLabel = root.querySelector('#boarding-label')!;
    this.boardingFill = root.querySelector('#boarding-fill')!;
    this.callumCard = root.querySelector('#callum-card')!;
    this.callumText = root.querySelector('#callum-text')!;
    this.soundCaption = root.querySelector('#sound-caption')!;

    this.gSpeed = buildBrassGaugeSVG(root.querySelector('#g-speed')!, 'spd', 'MPH', 70, 58, 10);
    this.gradStrip = createGradientStrip(root.querySelector('#grad-strip-svg')!, 15);
    this.vitalPills = root.querySelector('#vital-pills')!;
    this.pillBoiler = root.querySelector('#pill-boiler')!;
    this.pillBoilerVal = root.querySelector('#pill-boiler-val')!;
    this.pillBrake = root.querySelector('#pill-brake')!;
    this.pillBrakeVal = root.querySelector('#pill-brake-val')!;
    this.pillFire = root.querySelector('#pill-fire')!;
    this.pillTempVal = root.querySelector('#pill-temp-val')!;
    this.barWater = root.querySelector('#bar-water')!;
    this.barCoal = root.querySelector('#bar-coal')!;
    this.barSand = root.querySelector('#bar-sand')!;
    this.lblWater = root.querySelector('#lbl-water')!;
    this.lblCoal = root.querySelector('#lbl-coal')!;
    this.lblSand = root.querySelector('#lbl-sand')!;

    this.easyPane = root.querySelector('#easy-controls')!;
    this.driverPane = root.querySelector('#driver-controls')!;
    this.easyLever = root.querySelector('#easy-lever') as HTMLInputElement;
    this.easyLabel = root.querySelector('#easy-label')!;
    this.regSlider = root.querySelector('#sl-reg') as HTMLInputElement;
    this.revSlider = root.querySelector('#sl-rev') as HTMLInputElement;
    this.brkSlider = root.querySelector('#sl-brk') as HTMLInputElement;
    this.dmpSlider = root.querySelector('#sl-dmp') as HTMLInputElement;
    this.regVal = root.querySelector('#val-reg')!;
    this.revVal = root.querySelector('#val-rev')!;
    this.cutoffGroove = root.querySelector('#cutoff-groove')!;
    this.brkVal = root.querySelector('#val-brk')!;
    this.dmpVal = root.querySelector('#val-dmp')!;
    this.btnSandersEasy = root.querySelector('#btn-sand-easy')!;
    this.btnSandersDrv = root.querySelector('#btn-sand-drv')!;
    this.btnSetBack = root.querySelector('#btn-setback')!;
    this.btnLevelRetry = root.querySelector('#btn-level-retry')!;
    this.btnShedRepair = root.querySelector('#btn-shed-repair')!;
    this.levelStrip = root.querySelector('#level-hud-strip')!;
    this.comfortFill = root.querySelector('#comfort-fill')!;
    this.comfortLbl = root.querySelector('#comfort-lbl')!;
    this.approachBanner = root.querySelector('#approach-banner')!;
    this.promptBanner = root.querySelector('#prompt-banner')!;
    this.btnInjector = root.querySelector('#btn-injector')!;
    this.btnEmergency = root.querySelector('#btn-estop')!;
    this.btnWhistleEasy = root.querySelector('#btn-whistle-easy')!;
    this.btnWhistleDrv = root.querySelector('#btn-whistle-drv')!;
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
    this.root.querySelector('#tt-header')!.addEventListener('click', () => {
      this.ttCard.classList.toggle('collapsed');
    });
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

    this.btnCamCycle.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onCameraCycle();
    });
    this.btnCabView.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.btnCabView.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onCabLeanToggle();
    });
    this.root.querySelector('#btn-photo')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onPhotoModeToggle();
    });

    const stopProp = (e: Event) => e.stopPropagation();
    for (const inp of [this.easyLever, this.regSlider, this.revSlider, this.brkSlider, this.dmpSlider]) {
      inp.addEventListener('pointerdown', stopProp);
    }
    this.easyLever.addEventListener('input', () => this.callbacks.onEasyLever(Number(this.easyLever.value)));
    this.regSlider.addEventListener('input', () => this.callbacks.onRegulator(Number(this.regSlider.value)));
    this.revSlider.addEventListener('input', () => this.callbacks.onReverser(Number(this.revSlider.value)));
    this.brkSlider.addEventListener('input', () => this.callbacks.onBrake(Number(this.brkSlider.value)));
    this.dmpSlider.addEventListener('input', () => this.callbacks.onDamper(Number(this.dmpSlider.value)));

    // Toggle from authoritative lastSandersOn so keyboard X / cab lever never desyncs HUD button
    const toggleSand = () => this.callbacks.onSandersToggle(!this.lastSandersOn);
    this.btnSandersEasy.addEventListener('click', toggleSand);
    this.btnSandersDrv.addEventListener('click', toggleSand);
    this.btnSetBack.addEventListener('click', () => this.callbacks.onSetBackToggle());
    this.btnLevelRetry.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onLevelRetry();
    });
    this.btnShedRepair.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onShedRepair();
    });
    this.btnInjector.addEventListener('click', () => this.callbacks.onInjectorToggle());
    this.root.querySelector('#btn-coal')!.addEventListener('click', () => this.callbacks.onCoal());
    this.btnEmergency.addEventListener('click', () => this.callbacks.onEmergency());

    this.bindPointerHold(this.btnWhistleEasy, (down) => this.callbacks.onWhistle(down));
    this.bindPointerHold(this.btnWhistleDrv, (down) => this.callbacks.onWhistle(down));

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

    window.addEventListener('resize', this.onWindowResize);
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

  public setModeVisual(mode: ControlMode, firemanMode: FiremanMode = 'advisory'): void {
    const isEasy = mode === 'easy';
    this.easyPane.classList.toggle('hidden', !isEasy);
    this.driverPane.classList.toggle('hidden', isEasy);
    const label = isEasy
      ? 'Easy Mode'
      : firemanMode === 'assisting'
        ? 'Driver + Callum'
        : firemanMode === 'off'
          ? 'Driver (No AI)'
          : 'Full Manual';
    setText(this.btnMode, label);
    this.btnMode.classList.toggle('active', !isEasy);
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
    setText(this.btnCabView, inside ? 'Lean Out' : 'Inside Cab');
    this.btnCabView.classList.toggle('active', inside);
    this.btnCabView.setAttribute('aria-pressed', inside ? 'true' : 'false');
    this.btnCabView.dataset.tip = inside
      ? 'Lean out cab window (1)'
      : 'Switch inside 3D cab footplate (1)';
  }

  public update(d: HudUpdateData): void {
    const p = d.physics;
    const ops = d.ops;
    this.lastSandersOn = d.sanders;

    // Timetable card
    setText(this.ttStation, ops.nextStation.name);
    setText(this.ttPounds, `£${ops.pounds}`);
    const distStr = formatSignedStationDistance(ops.signedDistanceToStationM);
    setText(this.ttDist, distStr);
    setText(this.ttCDist, distStr);
    this.ttDist.classList.toggle('late', ops.overshootM > 0.5);
    this.ttCDist.classList.toggle('late', ops.overshootM > 0.5);
    const dueSec = d.level ? d.level.bookedTimeSec - d.level.elapsedSec : ops.countdownSec;
    setText(this.ttTime, formatMMSS(dueSec));
    this.ttTime.classList.toggle('late', dueSec < 0);
    if (d.level && d.level.paceDeltaSec !== null) {
      const pd = Math.round(d.level.paceDeltaSec);
      const absPd = Math.abs(pd);
      const mm = Math.floor(absPd / 60);
      const ss = String(absPd % 60).padStart(2, '0');
      const sign = pd > 0 ? '+' : pd < 0 ? '-' : '±';
      setText(this.ttPace, `${sign}${mm}:${ss}`);
      setClassName(this.ttPace, `pace-delta ${pd > 10 ? 'behind' : pd <= 5 ? 'ahead' : 'even'}`);
    } else {
      setText(this.ttPace, '');
      setClassName(this.ttPace, 'pace-delta');
    }
    if (d.level && d.level.pbDeltaSec !== null) {
      const pbd = Math.round(d.level.pbDeltaSec);
      const sign = pbd > 0 ? '+' : pbd < 0 ? '-' : '';
      setText(this.ttPb, `PB ${sign}${pbd}s`);
      setClassName(this.ttPb, `pb-delta ${pbd < 0 ? 'ahead' : pbd > 0 ? 'behind' : 'even'}`);
    } else {
      setText(this.ttPb, '');
      setClassName(this.ttPb, 'pb-delta');
    }

    if (Math.abs(d.gradePct) < 0.25) {
      setText(this.ttGrade, 'LEVEL');
      setClassName(this.ttGrade, 'tt-v');
    } else if (d.gradePct > 0) {
      setText(this.ttGrade, `▲ ${d.gradePct.toFixed(1)}%`);
      setClassName(this.ttGrade, 'tt-v up');
    } else {
      setText(this.ttGrade, `▼ ${Math.abs(d.gradePct).toFixed(1)}%`);
      setClassName(this.ttGrade, 'tt-v dn');
    }
    setText(this.ttBiome, d.biomeLabel);

    if (ops.upcomingSignal) {
      const sigCls = `sig-dot ${ops.upcomingSignal.aspect}`;
      setClassName(this.ttSigDot, sigCls);
      setClassName(this.ttCSigDot, sigCls);
      const cb = this.colorblindSignals
        ? (ops.upcomingSignal.aspect === 'green' ? '[CLR] ' : ops.upcomingSignal.aspect === 'yellow' ? '[CAU] ' : '[STP] ')
        : '';
      const dist = Math.round(ops.upcomingSignal.distanceM);
      const lbl = ops.upcomingSignal.aspect === 'red'
        ? (ops.upcomingSignal.waitingSec > 0.1
            ? `${cb}RED — Clearing ${(4 - ops.upcomingSignal.waitingSec).toFixed(1)}s`
            : `${cb}STOP • ${dist} m`)
        : ops.upcomingSignal.aspect === 'yellow'
          ? `${cb}CAUTION • ${dist} m`
          : `${cb}CLEAR • ${dist} m`;
      setText(this.ttSigText, lbl);
      setText(this.ttCSigText, lbl);
    } else {
      setClassName(this.ttSigDot, 'sig-dot green');
      setClassName(this.ttCSigDot, 'sig-dot green');
      const clrLbl = this.colorblindSignals ? '[CLR] Line Clear' : 'Line Clear';
      setText(this.ttSigText, clrLbl);
      setText(this.ttCSigText, clrLbl);
    }

    setText(this.hudLimit, String(ops.speedLimitMPH));
    this.limitPlaque.classList.toggle('overspeed', ops.overspeeding);

    // Level HUD widgets (cached SVG gradient strip — zero innerHTML churn)
    const lvl = d.level;
    this.btnLevelRetry.classList.toggle('hidden', !lvl);
    this.btnShedRepair.classList.toggle('hidden', Boolean(lvl) || !p.fusiblePlugBlown);
    this.levelStrip.classList.toggle('hidden', !lvl);
    if (lvl) {
      setText(this.comfortLbl, `${lvl.comfortPct}%`);
      setWidthPct(this.comfortFill, lvl.comfortPct);
      this.comfortFill.classList.toggle('low', lvl.comfortPct < 60);
      this.comfortFill.classList.toggle('pulse', lvl.comfortDropPulse);
      updateGradientStrip(this.gradStrip, d.gradientAhead, lvl.pbGhostDistAheadM);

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
          `Mail Exchange (${Math.round(ma.distM)} m) — hold ${ma.minMPH}–${ma.maxMPH} MPH${ma.whistleTip ? ' & Whistle (H)' : ''}`,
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
          : 'FUSIBLE PLUG BLOWN — Tap Shed Repair to re-tube boiler',
      );
    } else if (p.dryCrownSec > 0.25) {
      setClassName(this.boilerBanner, 'hud-banner bad');
      setText(this.boilerBanner, 'CROWN SHEET EXPOSED! Open Injector NOW!');
    } else if (p.criticalWater || p.waterGlassPct < 10) {
      setClassName(this.boilerBanner, 'hud-banner bad');
      setText(this.boilerBanner, 'CRITICAL LOW WATER GLASS! Engage Injector now!');
    } else if (p.lowWaterWarn || p.waterGlassPct < 20) {
      setClassName(this.boilerBanner, 'hud-banner warn');
      setText(this.boilerBanner, 'Low water glass (<20%) — open Injector');
    } else if (p.lowAirWarn) {
      setClassName(this.boilerBanner, 'hud-banner warn');
      setText(this.boilerBanner, 'LOW AIR RESERVOIR (<75 PSI) — release brake to recharge');
    } else {
      setClassName(this.boilerBanner, 'hud-banner bad hidden');
    }

    if (p.slipActive) {
      this.slipBanner.classList.remove('hidden');
      setText(
        this.slipBanner,
        d.sanders ? 'SANDING RAILS — Easing wheelslip…' : 'WHEELSLIP! Ease power or engage Sanders',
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

    updateGauge(this.gSpeed, p.absSpeedMPH, String(Math.round(p.absSpeedMPH)));
    this.vitalPills.classList.toggle('hidden', d.mode === 'easy');
    setText(this.pillBoilerVal, `${Math.round(p.boilerPSI)} PSI`);
    this.pillBoiler.classList.toggle('warn', p.safetyValveActive || p.boilerPSI < 140);
    setText(this.pillBrakeVal, `${Math.round(p.brakePipePSI)} / R${Math.round(p.mainReservoirPSI)}`);
    this.pillBrake.classList.toggle('warn', p.lowAirWarn);
    setText(
      this.pillTempVal,
      p.safetyValveActive ? `VENT ${Math.round(p.fireboxTempF)}°F` : `${Math.round(p.fireboxTempF)}°F`,
    );
    this.pillFire.classList.toggle('prime-fire', p.primeFireSec > 0);

    const wGlassPct = Math.round(p.waterGlassPct);
    const wSloshDiff = p.waterGlassPct - p.waterLevel;
    const wArrow = wSloshDiff >= 4 ? ' ▴' : wSloshDiff <= -4 ? ' ▾' : '';
    const cPct = Math.round(p.coalBed);
    const sPct = Math.round(p.sandLevel);
    setWidthPct(this.barWater, wGlassPct);
    this.barWater.classList.toggle('low', p.lowWaterWarn || p.waterGlassPct < 20);
    setText(this.lblWater, `${wGlassPct}%${wArrow}`);
    setWidthPct(this.barCoal, cPct);
    setText(this.lblCoal, `${cPct}%`);
    setWidthPct(this.barSand, sPct);
    setText(this.lblSand, `${sPct}%`);

    setInputValue(this.easyLever, d.easyLever.toFixed(2));
    if (d.easyLever > 0.04) {
      const pct = Math.round(((d.easyLever - 0.04) / 0.96) * 100);
      setText(this.easyLabel, d.easySetBack ? `SET BACK ${pct}%` : `POWER ${pct}%`);
      setClassName(this.easyLabel, d.easySetBack ? 'lbl-brake' : 'lbl-power');
    } else if (d.easyLever < -0.04) {
      setText(this.easyLabel, `BRAKE ${Math.round(((-d.easyLever - 0.04) / 0.96) * 100)}%`);
      setClassName(this.easyLabel, 'lbl-brake');
    } else {
      setText(this.easyLabel, d.easySetBack ? 'SET BACK READY' : 'COAST');
      setClassName(this.easyLabel, 'lbl-coast');
    }

    const showSetBack = d.mode === 'easy' && (d.easySetBack || (ops.canSetBack && p.absSpeedMPH < 0.85));
    this.btnSetBack.classList.toggle('hidden', !showSetBack);
    this.btnSetBack.classList.toggle('active', d.easySetBack);
    setText(this.btnSetBack, d.easySetBack ? 'Cancel Set Back' : 'Set Back (≤10 MPH)');

    setInputValue(this.regSlider, d.regulator.toFixed(2));
    setText(this.regVal, `${Math.round(d.regulator * 100)}%`);
    setInputValue(this.revSlider, d.reverser.toFixed(2));
    setText(this.revVal, `${d.reverser >= 0 ? '+' : ''}${Math.round(d.reverser * 100)}%`);
    const inGroove = d.mode === 'driver' && p.inCutoffSweetSpot;
    this.revVal.classList.toggle('groove', inGroove);
    this.cutoffGroove.classList.toggle('hidden', !inGroove);
    setInputValue(this.brkSlider, d.brakeCmd.toFixed(2));
    setText(this.brkVal, `${Math.round(d.brakeCmd * 100)}%`);
    setInputValue(this.dmpSlider, d.damper.toFixed(2));
    setText(this.dmpVal, `${Math.round(d.damper * 100)}%`);

    this.btnSandersEasy.classList.toggle('active', d.sanders);
    this.btnSandersDrv.classList.toggle('active', d.sanders);
    this.btnInjector.classList.toggle('active', d.injector);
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
    window.removeEventListener('resize', this.onWindowResize);
    if (this.tipTimer !== null) window.clearTimeout(this.tipTimer);
    if (this.callumTimer !== null) window.clearTimeout(this.callumTimer);
    if (this.capTimer !== null) window.clearTimeout(this.capTimer);
    this.devDrawer?.dispose();
    this.root.innerHTML = '';
  }
}
