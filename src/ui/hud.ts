import type { BiomeBookmark } from '../world/routeData';
import type { QualityTierId } from '../config/quality';
import type { ControlMode, SteamPhysicsState } from '../train/physics';
import type { OperationsTelemetry, SignalAspect } from '../world/operations';
import type { AudioMixerSettings, AudioTelemetry } from '../audio/index';
import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import type { MomentId } from '../career/moments';
import { formatSignedStationDistance } from '../world/operationsLogic';
import type { LevelHudSnapshot } from '../game/runner';
import type { GradientStripSample } from '../game/scoring';

export type CameraMode = 'cab' | 'chase' | 'trackside' | 'drone' | 'passenger';

export interface HudCallbacks {
  onCameraChange(mode: CameraMode): void;
  onCameraCycle(): void;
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

interface BrassGaugeHandle {
  needle: SVGLineElement;
  readout: SVGTextElement;
  minDeg: number;
  maxDeg: number;
  maxVal: number;
}

function buildBrassGaugeSVG(
  svg: SVGSVGElement,
  label: string,
  unit: string,
  maxVal: number,
  dangerFrom?: number,
  majorStep = 20
): BrassGaugeHandle {
  svg.innerHTML = '';
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };

  // Brass bezel & parchment dial face
  const defs = el('defs', {});
  const bezelG = el('linearGradient', { id: `bg_${label}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
  bezelG.append(el('stop', { offset: '0%', 'stop-color': '#fae29e' }));
  bezelG.append(el('stop', { offset: '55%', 'stop-color': '#b88329' }));
  bezelG.append(el('stop', { offset: '100%', 'stop-color': '#5d3d10' }));
  defs.appendChild(bezelG);
  svg.appendChild(defs);

  svg.appendChild(el('circle', { cx: 50, cy: 50, r: 48, fill: `url(#bg_${label})`, stroke: '#2c1805', 'stroke-width': 2 }));
  svg.appendChild(el('circle', { cx: 50, cy: 50, r: 42, fill: '#f3e7c8', stroke: '#4c3211', 'stroke-width': 1.5 }));

  const minDeg = -132;
  const maxDeg = 132;

  // Optional red danger arc
  if (dangerFrom !== undefined) {
    const a0 = ((minDeg + (dangerFrom / maxVal) * (maxDeg - minDeg)) - 90) * (Math.PI / 180);
    const a1 = (maxDeg - 90) * (Math.PI / 180);
    const r = 36;
    const x0 = 50 + Math.cos(a0) * r;
    const y0 = 50 + Math.sin(a0) * r;
    const x1 = 50 + Math.cos(a1) * r;
    const y1 = 50 + Math.sin(a1) * r;
    svg.appendChild(el('path', {
      d: `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      fill: 'none',
      stroke: '#c92f22',
      'stroke-width': 5,
      opacity: 0.72,
    }));
  }

  // Dial ticks
  for (let v = 0; v <= maxVal; v += majorStep / 2) {
    const isMaj = v % majorStep === 0;
    const deg = minDeg + (v / maxVal) * (maxDeg - minDeg);
    const rad = (deg - 90) * (Math.PI / 180);
    const rOut = 38;
    const rIn = isMaj ? 30 : 34;
    svg.appendChild(el('line', {
      x1: (50 + Math.cos(rad) * rIn).toFixed(1),
      y1: (50 + Math.sin(rad) * rIn).toFixed(1),
      x2: (50 + Math.cos(rad) * rOut).toFixed(1),
      y2: (50 + Math.sin(rad) * rOut).toFixed(1),
      stroke: '#24160a',
      'stroke-width': isMaj ? 2.2 : 1.1,
    }));
    if (isMaj && v % (majorStep * 2) === 0 || (maxVal <= 90 && isMaj)) {
      const tr = 23;
      const t = el('text', {
        x: (50 + Math.cos(rad) * tr).toFixed(1),
        y: (50 + Math.sin(rad) * tr + 3).toFixed(1),
        'text-anchor': 'middle',
        'font-family': 'Georgia, serif',
        'font-size': 8.5,
        'font-weight': 'bold',
        fill: '#24160a',
      });
      t.textContent = String(v);
      svg.appendChild(t);
    }
  }

  const lblEl = el('text', {
    x: 50, y: 69, 'text-anchor': 'middle',
    'font-family': 'Georgia, serif', 'font-size': 7.5, 'font-weight': 'bold', fill: '#5c3415',
  });
  lblEl.textContent = unit;
  svg.appendChild(lblEl);

  const readout = el('text', {
    x: 50, y: 80, 'text-anchor': 'middle',
    'font-family': 'Georgia, serif', 'font-size': 11, 'font-weight': 'bold', fill: '#1d1007',
  }) as SVGTextElement;
  readout.textContent = '0';
  svg.appendChild(readout);

  const needle = el('line', {
    x1: 50, y1: 50, x2: 50, y2: 14,
    stroke: '#8f1e15', 'stroke-width': 2.6, 'stroke-linecap': 'round',
    transform: `rotate(${minDeg} 50 50)`,
  }) as SVGLineElement;
  svg.appendChild(needle);
  svg.appendChild(el('circle', { cx: 50, cy: 50, r: 4.5, fill: '#2a180a', stroke: '#e8c468', 'stroke-width': 1.2 }));

  return { needle, readout, minDeg, maxDeg, maxVal };
}

function updateGauge(g: BrassGaugeHandle, val: number, textVal?: string): void {
  const frac = Math.max(0, Math.min(1, val / g.maxVal));
  const deg = g.minDeg + frac * (g.maxDeg - g.minDeg);
  g.needle.setAttribute('transform', `rotate(${deg.toFixed(1)} 50 50)`);
  g.readout.textContent = textVal ?? String(Math.round(val));
}

function fmtMMSS(sec: number): string {
  const neg = sec < 0;
  const s = Math.abs(Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${neg ? '-' : ''}${m}:${r < 10 ? '0' : ''}${r}`;
}

export class DrivingHud {
  private root: HTMLElement;
  private callbacks: HudCallbacks;

  private ttCard: HTMLElement;
  private ttStation: HTMLElement;
  private ttPounds: HTMLElement;
  private ttDist: HTMLElement;
  private ttTime: HTMLElement;
  private ttGrade: HTMLElement;
  private ttBiome: HTMLElement;
  private ttSigDot: HTMLElement;
  private ttSigText: HTMLElement;
  private limitPlaque: HTMLElement;
  private hudLimit: HTMLElement;

  private btnMode: HTMLButtonElement;
  private btnDev: HTMLButtonElement;
  private devDrawer: HTMLElement;
  private elFps: HTMLElement;
  private elDrawCalls: HTMLElement;
  private elDroneHint: HTMLElement;
  private scrubber: HTMLInputElement;
  private camBtns = new Map<CameraMode, HTMLButtonElement>();

  private onboardingHint: HTMLElement;
  private toastBanner: HTMLElement;
  private slipBanner: HTMLElement;
  private boardingPanel: HTMLElement;
  private boardingLabel: HTMLElement;
  private boardingFill: HTMLElement;

  private gSpeed: BrassGaugeHandle;
  private vitalPills!: HTMLElement;
  private pillBoilerVal!: HTMLElement;
  private pillBrakeVal!: HTMLElement;
  private pillTempVal!: HTMLElement;
  private pillBoiler!: HTMLElement;
  private barWater: HTMLElement;
  private barCoal: HTMLElement;
  private barSand: HTMLElement;
  private lblWater: HTMLElement;
  private lblCoal: HTMLElement;
  private lblSand: HTMLElement;
  private btnMobileMenu!: HTMLButtonElement;
  private topSecondaryWrap!: HTMLElement;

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
  private brkVal: HTMLElement;
  private dmpVal: HTMLElement;
  private btnSandersEasy: HTMLButtonElement;
  private btnSandersDrv: HTMLButtonElement;
  private btnSetBack: HTMLButtonElement;
  private btnLevelRetry!: HTMLButtonElement;
  private levelStrip!: HTMLElement;
  private gradStripSvg!: SVGSVGElement;
  private comfortFill!: HTMLElement;
  private comfortLbl!: HTMLElement;
  private approachBanner!: HTMLElement;
  private promptBanner!: HTMLElement;
  private btnInjector: HTMLButtonElement;
  private btnEmergency: HTMLButtonElement;
  private btnWhistleEasy: HTMLButtonElement;
  private btnWhistleDrv: HTMLButtonElement;

  private tooltip: HTMLElement;
  private isScrubbing = false;
  private tipTimer: number | null = null;

  private elAudioZone!: HTMLElement;
  private elAudioState!: HTMLElement;
  private btnMute!: HTMLButtonElement;
  private slAudMaster!: HTMLInputElement;
  private slAudSteam!: HTMLInputElement;
  private slAudWhistle!: HTMLInputElement;
  private slAudEnv!: HTMLInputElement;
  private mChuff!: HTMLElement;
  private mRail!: HTMLElement;
  private mFlange!: HTMLElement;
  private mWhistle!: HTMLElement;
  private mAux!: HTMLElement;
  private devMode: boolean;
  private isDraggingAudioSlider = false;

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
    this.devMode = devMode;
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
            <div id="tt-body">
              <div class="tt-kv"><span class="tt-k">Distance</span><span id="tt-dist" class="tt-v">4.14 km</span></div>
              <div class="tt-kv"><span class="tt-k">Due In</span><span id="tt-time" class="tt-v">4:10</span></div>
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
          <button id="btn-mode-toggle" class="brass-btn active" type="button" data-tip="Toggle Easy Mode (single lever) and Driver Mode (full steam controls)">Easy Mode</button>
          <button id="btn-level-retry" class="brass-btn compact hidden" type="button" data-tip="Restart current level cleanly">Retry</button>
          <button id="btn-cam-cycle" class="brass-btn compact" type="button" data-tip="Cycle Camera (1–5)">Cam</button>
          <button id="btn-mobile-menu" class="brass-btn compact" type="button" aria-expanded="false" aria-controls="top-secondary-wrap" data-tip="More options">☰</button>
          <div id="top-secondary-wrap">
            <button id="btn-logbook" class="brass-btn compact" type="button" data-tip="1936 Driver's Logbook & Career Runs (L)">Log</button>
            <button id="btn-depot" class="brass-btn compact" type="button" data-tip="Locomotive Depot — Upgrades & Heritage Engines (D)">Depot</button>
            <button id="btn-map" class="brass-btn compact" type="button" data-tip="Interactive 20 km Route Map (M)">Map</button>
            <button id="btn-access" class="brass-btn compact" type="button" data-tip="Settings: Graphics Quality, Audio Volume/Mute, Accessibility & AI Fireman">⚙</button>
            <button id="btn-photo" class="brass-btn compact" type="button" data-tip="Photo Mode & 1936 Vintage Postcard (P)">📷</button>
            <button id="btn-dev-toggle" class="brass-btn compact${devMode ? '' : ' hidden'}" type="button" data-tip="Inspect drawer: Cameras, Sky, Weather, Moments & Audio">Inspect</button>
            <button id="btn-fullscreen" class="brass-btn compact" type="button" data-tip="Toggle Fullscreen">⛶</button>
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

      <div id="dev-drawer" class="panel hidden">
        <div class="dev-row">
          <span class="dev-lbl">Performance</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <span id="fps-badge">-- FPS</span>
            <span id="drawcall-badge" style="font-size:10px;color:#d6c394;white-space:nowrap;">DC --</span>
            <select id="quality-select" aria-label="Quality Tier">
              <option value="high">High (60 FPS)</option>
              <option value="medium">Medium (60 FPS)</option>
              <option value="low">Low (Battery)</option>
              <option value="mobile">Mobile (30 FPS)</option>
            </select>
          </div>
        </div>
        <div class="dev-row">
          <span class="dev-lbl">Camera</span>
          <div id="cam-group" style="display:flex;gap:4px;flex-wrap:wrap;">
            <button class="brass-btn biome-btn" data-cam="cab" type="button">1 · Cab</button>
            <button class="brass-btn biome-btn active" data-cam="chase" type="button">2 · Chase</button>
            <button class="brass-btn biome-btn" data-cam="trackside" type="button">3 · Side</button>
            <button class="brass-btn biome-btn" data-cam="drone" type="button">4 · Drone</button>
            <button class="brass-btn biome-btn" data-cam="passenger" type="button">5 · Coach</button>
          </div>
        </div>
        <span id="drone-hint">Drone: WASD move • Q/E up/down • Drag look</span>
        <div class="dev-row">
          <span class="dev-lbl">Sky</span>
          <div id="time-group" style="display:flex;gap:3px;flex-wrap:wrap;">
            <button class="brass-btn biome-btn active" data-time="dawn" type="button">Dawn</button>
            <button class="brass-btn biome-btn" data-time="golden" type="button">Gold</button>
            <button class="brass-btn biome-btn" data-time="dusk" type="button">Dusk</button>
            <button class="brass-btn biome-btn" data-time="night" type="button">Night</button>
            <button id="btn-auto-sky" class="brass-btn biome-btn" type="button" title="Auto cycle time of day">Auto</button>
          </div>
        </div>
        <div class="dev-row">
          <span class="dev-lbl">Season</span>
          <div id="season-group" style="display:flex;gap:3px;flex-wrap:wrap;">
            <button class="brass-btn biome-btn" data-season="spring" type="button">Spr</button>
            <button class="brass-btn biome-btn active" data-season="summer" type="button">Sum</button>
            <button class="brass-btn biome-btn" data-season="autumn" type="button">Aut</button>
            <button class="brass-btn biome-btn" data-season="winter" type="button">Win</button>
          </div>
        </div>
        <div class="dev-row">
          <span class="dev-lbl">Weather</span>
          <div id="weather-group" style="display:flex;gap:3px;flex-wrap:wrap;">
            <button class="brass-btn biome-btn" data-weather="clear" type="button">Clear</button>
            <button class="brass-btn biome-btn active" data-weather="mist" type="button">Mist</button>
            <button class="brass-btn biome-btn" data-weather="rain" type="button">Rain</button>
            <button class="brass-btn biome-btn" data-weather="snow" type="button">Snow</button>
            <button id="btn-auto-wx" class="brass-btn biome-btn" type="button" title="Auto rolling weather">Roll</button>
          </div>
        </div>
        <div class="dev-row">
          <span class="dev-lbl">Moments</span>
          <div id="moments-group" style="display:flex;gap:3px;flex-wrap:wrap;">
            <button class="brass-btn biome-btn" data-moment="deer" type="button">Deer</button>
            <button class="brass-btn biome-btn" data-moment="snowdrift" type="button">Drift</button>
            <button class="brass-btn biome-btn" data-moment="aurora" type="button">Aurora</button>
            <button class="brass-btn biome-btn" data-moment="ghost" type="button">Ghost</button>
            <button class="brass-btn biome-btn" data-moment="piper" type="button">Piper</button>
          </div>
        </div>
        <div class="dev-row">
          <span class="dev-lbl">20 km</span>
          <input id="route-scrubber" type="range" min="0" max="${Math.round(totalLength)}" step="5" value="0" aria-label="Route scrubber" />
        </div>
        <div id="biome-group" style="display:flex;gap:4px;flex-wrap:wrap;"></div>
        <div class="dev-row">
          <span class="dev-lbl">Next Signal</span>
          <div style="display:flex;gap:4px;">
            <button id="btn-sig-g" class="brass-btn biome-btn" type="button">Green</button>
            <button id="btn-sig-y" class="brass-btn biome-btn" type="button">Yellow</button>
            <button id="btn-sig-r" class="brass-btn biome-btn" type="button">Red</button>
            <button id="btn-reset-save" class="brass-btn biome-btn danger" type="button">Reset £</button>
          </div>
        </div>
        <div id="audio-panel">
          <div class="dev-row">
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="dev-lbl">Audio</span>
              <span id="audio-zone-badge" class="CAB">CAB</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span id="audio-state" style="font-size:9px;color:#d6c79c;">locked · 0/6</span>
              <button id="btn-mute" class="brass-btn biome-btn" type="button">Mute</button>
            </div>
          </div>
          <div class="audio-mixer-grid">
            <label class="audio-sl"><span>Master</span><input id="sl-aud-master" type="range" min="0" max="1" step="0.02" value="0.78" /></label>
            <label class="audio-sl"><span>Steam</span><input id="sl-aud-steam" type="range" min="0" max="1" step="0.02" value="0.90" /></label>
            <label class="audio-sl"><span>Whistle</span><input id="sl-aud-whistle" type="range" min="0" max="1" step="0.02" value="0.85" /></label>
            <label class="audio-sl"><span>Env</span><input id="sl-aud-env" type="range" min="0" max="1" step="0.02" value="0.75" /></label>
          </div>
          <div class="audio-meters">
            <div class="meter-col"><span>Chuff</span><div class="meter-track"><div id="m-chuff" class="meter-fill"></div></div></div>
            <div class="meter-col"><span>Rail</span><div class="meter-track"><div id="m-rail" class="meter-fill"></div></div></div>
            <div class="meter-col"><span>Flange</span><div class="meter-track"><div id="m-flange" class="meter-fill"></div></div></div>
            <div class="meter-col"><span>Whst</span><div class="meter-track"><div id="m-whistle" class="meter-fill"></div></div></div>
            <div class="meter-col"><span>Aux</span><div class="meter-track"><div id="m-aux" class="meter-fill"></div></div></div>
          </div>
        </div>
      </div>

      <div id="hud-console" class="panel">
        <div id="gauges-row">
          <div class="gauge-wrap" data-tip="Speedometer (MPH) — stay within trackside speed limits">
            <svg id="g-speed" viewBox="0 0 100 100"></svg>
          </div>
          <div id="vital-pills" class="vital-pills hidden">
            <div id="pill-boiler" class="vital-pill" data-tip="Boiler Steam Pressure (PSI) — keep 140–195 PSI; vents at 195 PSI">
              <span class="vp-lbl">BOILER</span><span id="pill-boiler-val" class="vp-val">185 PSI</span>
            </div>
            <div class="vital-pill" data-tip="Westinghouse Brake Pipe (PSI) — 90 released, drops to apply brakes">
              <span class="vp-lbl">BRAKE</span><span id="pill-brake-val" class="vp-val">90 PSI</span>
            </div>
            <div class="vital-pill" data-tip="Firebox Temperature (°F) — wait between shovels so green coal doesn't cool it">
              <span class="vp-lbl">FIRE</span><span id="pill-temp-val" class="vp-val">880°F</span>
            </div>
          </div>
          <div class="vitals-col" data-tip="Boiler Water (keep >25%), Coal Bed, and Sand Supply">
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
                <span class="ctrl-head"><span>Cutoff <span class="key-badge">R/T</span></span><span id="val-rev">+60%</span></span>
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

    // Query refs
    this.ttCard = root.querySelector('#timetable-card')!;
    this.ttStation = root.querySelector('#tt-station')!;
    this.ttPounds = root.querySelector('#tt-pounds')!;
    this.ttDist = root.querySelector('#tt-dist')!;
    this.ttTime = root.querySelector('#tt-time')!;
    this.ttGrade = root.querySelector('#tt-grade')!;
    this.ttBiome = root.querySelector('#tt-biome')!;
    this.ttSigDot = root.querySelector('#tt-sig-dot')!;
    this.ttSigText = root.querySelector('#tt-sig-text')!;
    this.limitPlaque = root.querySelector('#limit-plaque')!;
    this.hudLimit = root.querySelector('#hud-limit')!;

    this.btnMode = root.querySelector('#btn-mode-toggle')!;
    this.btnDev = root.querySelector('#btn-dev-toggle')!;
    this.devDrawer = root.querySelector('#dev-drawer')!;
    this.elFps = root.querySelector('#fps-badge')!;
    this.elDrawCalls = root.querySelector('#drawcall-badge')!;
    this.elDroneHint = root.querySelector('#drone-hint')!;
    this.scrubber = root.querySelector('#route-scrubber') as HTMLInputElement;

    this.onboardingHint = root.querySelector('#onboarding-hint')!;
    this.toastBanner = root.querySelector('#toast-banner')!;
    this.slipBanner = root.querySelector('#slip-banner')!;
    this.boardingPanel = root.querySelector('#boarding-panel')!;
    this.boardingLabel = root.querySelector('#boarding-label')!;
    this.boardingFill = root.querySelector('#boarding-fill')!;

    this.gSpeed = buildBrassGaugeSVG(root.querySelector('#g-speed')!, 'spd', 'MPH', 70, 58, 10);
    this.vitalPills = root.querySelector('#vital-pills')!;
    this.pillBoiler = root.querySelector('#pill-boiler')!;
    this.pillBoilerVal = root.querySelector('#pill-boiler-val')!;
    this.pillBrakeVal = root.querySelector('#pill-brake-val')!;
    this.pillTempVal = root.querySelector('#pill-temp-val')!;
    this.btnMobileMenu = root.querySelector('#btn-mobile-menu')!;
    this.topSecondaryWrap = root.querySelector('#top-secondary-wrap')!;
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
    this.brkVal = root.querySelector('#val-brk')!;
    this.dmpVal = root.querySelector('#val-dmp')!;
    this.btnSandersEasy = root.querySelector('#btn-sand-easy')!;
    this.btnSandersDrv = root.querySelector('#btn-sand-drv')!;
    this.btnSetBack = root.querySelector('#btn-setback')!;
    this.btnLevelRetry = root.querySelector('#btn-level-retry')!;
    this.levelStrip = root.querySelector('#level-hud-strip')!;
    this.gradStripSvg = root.querySelector('#grad-strip-svg')!;
    this.comfortFill = root.querySelector('#comfort-fill')!;
    this.comfortLbl = root.querySelector('#comfort-lbl')!;
    this.approachBanner = root.querySelector('#approach-banner')!;
    this.promptBanner = root.querySelector('#prompt-banner')!;
    this.btnInjector = root.querySelector('#btn-injector')!;
    this.btnEmergency = root.querySelector('#btn-estop')!;
    this.btnWhistleEasy = root.querySelector('#btn-whistle-easy')!;
    this.btnWhistleDrv = root.querySelector('#btn-whistle-drv')!;
    this.tooltip = root.querySelector('#hud-tooltip')!;

    this.elAudioZone = root.querySelector('#audio-zone-badge')!;
    this.elAudioState = root.querySelector('#audio-state')!;
    this.btnMute = root.querySelector('#btn-mute')!;
    this.slAudMaster = root.querySelector('#sl-aud-master') as HTMLInputElement;
    this.slAudSteam = root.querySelector('#sl-aud-steam') as HTMLInputElement;
    this.slAudWhistle = root.querySelector('#sl-aud-whistle') as HTMLInputElement;
    this.slAudEnv = root.querySelector('#sl-aud-env') as HTMLInputElement;
    this.mChuff = root.querySelector('#m-chuff')!;
    this.mRail = root.querySelector('#m-rail')!;
    this.mFlange = root.querySelector('#m-flange')!;
    this.mWhistle = root.querySelector('#m-whistle')!;
    this.mAux = root.querySelector('#m-aux')!;

    this.bindEvents(bookmarks, initialQuality);
    this.setModeVisual(initialMode);
    if (!devMode) {
      this.btnDev.remove();
      this.devDrawer.remove();
    }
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

  private bindEvents(bookmarks: BiomeBookmark[], initialQuality: QualityTierId): void {
    // Collapsible pocket-watch timetable
    this.root.querySelector('#tt-header')!.addEventListener('click', () => {
      this.ttCard.classList.toggle('collapsed');
    });

    // Mode toggle & Dev drawer toggle
    this.btnMode.addEventListener('click', () => this.callbacks.onModeToggle());
    this.btnDev.addEventListener('click', () => {
      this.devDrawer.classList.toggle('hidden');
      this.btnDev.classList.toggle('active', !this.devDrawer.classList.contains('hidden'));
    });

    // Fullscreen toggle with graceful iOS fallback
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

    // Quality tier select
    const qualitySel = this.root.querySelector('#quality-select') as HTMLSelectElement;
    qualitySel.value = initialQuality;
    qualitySel.addEventListener('change', () => {
      this.callbacks.onQualityChange(qualitySel.value as QualityTierId);
    });

    // Mobile secondary menu dropdown
    const closeMobileMenu = () => {
      this.topSecondaryWrap.classList.remove('open');
      this.btnMobileMenu.setAttribute('aria-expanded', 'false');
    };
    this.btnMobileMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !this.topSecondaryWrap.classList.contains('open');
      this.topSecondaryWrap.classList.toggle('open', willOpen);
      this.btnMobileMenu.setAttribute('aria-expanded', String(willOpen));
    });
    this.topSecondaryWrap.addEventListener('click', () => closeMobileMenu());
    window.addEventListener('pointerdown', (e) => {
      if (!this.topSecondaryWrap.contains(e.target as Node) && e.target !== this.btnMobileMenu) {
        closeMobileMenu();
      }
    });

    // Cameras & top-bar M6 buttons
    this.root.querySelector('#btn-logbook')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onLogbookToggle();
      closeMobileMenu();
    });
    this.root.querySelector('#btn-depot')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onDepotToggle();
      closeMobileMenu();
    });
    this.root.querySelector('#btn-map')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onMapToggle();
      closeMobileMenu();
    });
    this.root.querySelector('#btn-access')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onAccessToggle();
      closeMobileMenu();
    });
    this.root.querySelectorAll<HTMLButtonElement>('#moments-group [data-moment]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onTriggerMoment(btn.dataset.moment as MomentId);
      });
    });
    this.root.querySelector('#btn-cam-cycle')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onCameraCycle();
    });
    this.root.querySelector('#btn-photo')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onPhotoModeToggle();
    });
    this.root.querySelectorAll<HTMLButtonElement>('#cam-group button').forEach((btn) => {
      const mode = btn.dataset.cam as CameraMode;
      this.camBtns.set(mode, btn);
      btn.addEventListener('click', () => {
        this.setActiveCamera(mode);
        this.callbacks.onCameraChange(mode);
      });
    });

    // Sky / Time of Day presets
    const timeBtns = this.root.querySelectorAll<HTMLButtonElement>('#time-group [data-time]');
    timeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.time as TimeOfDayPreset;
        timeBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.callbacks.onTimePreset(p);
      });
    });
    const btnAutoSky = this.root.querySelector('#btn-auto-sky') as HTMLButtonElement;
    btnAutoSky.addEventListener('click', () => {
      const on = btnAutoSky.classList.toggle('active');
      this.callbacks.onAutoCycleToggle(on);
    });

    // Four Seasons
    const seasonBtns = this.root.querySelectorAll<HTMLButtonElement>('#season-group [data-season]');
    seasonBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.season as SeasonId;
        seasonBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.callbacks.onSeasonChange(s);
      });
    });

    // Dynamic Rolling Weather
    const wxBtns = this.root.querySelectorAll<HTMLButtonElement>('#weather-group [data-weather]');
    wxBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = btn.dataset.weather as WeatherPreset;
        wxBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.callbacks.onWeatherPreset(w);
      });
    });
    const btnAutoWx = this.root.querySelector('#btn-auto-wx') as HTMLButtonElement;
    btnAutoWx.addEventListener('click', () => {
      const on = btnAutoWx.classList.toggle('active');
      this.callbacks.onAutoWeatherToggle(on);
    });

    // Route scrubber
    this.scrubber.addEventListener('pointerdown', () => { this.isScrubbing = true; });
    this.scrubber.addEventListener('input', () => {
      this.callbacks.onScrubS(Number(this.scrubber.value));
    });
    const endScrub = () => { this.isScrubbing = false; };
    window.addEventListener('pointerup', endScrub);
    window.addEventListener('pointercancel', endScrub);

    // Biome jump buttons inside Dev/Inspect drawer
    const biomeGroup = this.root.querySelector('#biome-group')!;
    for (const bm of bookmarks) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'brass-btn biome-btn';
      b.textContent = bm.label;
      b.addEventListener('click', () => this.callbacks.onJumpToS(bm.s, bm.defaultCam));
      biomeGroup.appendChild(b);
    }

    // Dev signal aspect & reset save
    this.root.querySelector('#btn-sig-g')!.addEventListener('click', () => this.callbacks.onForceSignal('green'));
    this.root.querySelector('#btn-sig-y')!.addEventListener('click', () => this.callbacks.onForceSignal('yellow'));
    this.root.querySelector('#btn-sig-r')!.addEventListener('click', () => this.callbacks.onForceSignal('red'));
    this.root.querySelector('#btn-reset-save')!.addEventListener('click', () => this.callbacks.onResetSave());

    // Audio Mixer controls (isolated from canvas drag-look)
    const audioSliders: Array<[HTMLInputElement, 'master' | 'steam' | 'whistle' | 'env']> = [
      [this.slAudMaster, 'master'],
      [this.slAudSteam, 'steam'],
      [this.slAudWhistle, 'whistle'],
      [this.slAudEnv, 'env'],
    ];
    for (const [inp, key] of audioSliders) {
      inp.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.isDraggingAudioSlider = true;
      });
      inp.addEventListener('input', () => {
        this.callbacks.onAudioMixer({ [key]: Number(inp.value) });
      });
    }
    const endAudioDrag = () => { this.isDraggingAudioSlider = false; };
    window.addEventListener('pointerup', endAudioDrag);
    window.addEventListener('pointercancel', endAudioDrag);
    this.btnMute.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextMuted = !this.btnMute.classList.contains('active');
      this.callbacks.onAudioMixer({ muted: nextMuted });
    });

    // Easy & Driver sliders (isolated pointer events so drag-look never conflicts!)
    const stopProp = (e: Event) => e.stopPropagation();
    for (const inp of [this.easyLever, this.regSlider, this.revSlider, this.brkSlider, this.dmpSlider]) {
      inp.addEventListener('pointerdown', stopProp);
    }
    this.easyLever.addEventListener('input', () => this.callbacks.onEasyLever(Number(this.easyLever.value)));
    this.regSlider.addEventListener('input', () => this.callbacks.onRegulator(Number(this.regSlider.value)));
    this.revSlider.addEventListener('input', () => this.callbacks.onReverser(Number(this.revSlider.value)));
    this.brkSlider.addEventListener('input', () => this.callbacks.onBrake(Number(this.brkSlider.value)));
    this.dmpSlider.addEventListener('input', () => this.callbacks.onDamper(Number(this.dmpSlider.value)));

    // Multi-touch buttons
    let sandOn = false;
    const toggleSand = () => {
      sandOn = !sandOn;
      this.callbacks.onSandersToggle(sandOn);
    };
    this.btnSandersEasy.addEventListener('click', toggleSand);
    this.btnSandersDrv.addEventListener('click', toggleSand);
    this.btnSetBack.addEventListener('click', () => this.callbacks.onSetBackToggle());
    this.btnLevelRetry.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onLevelRetry();
    });
    this.btnInjector.addEventListener('click', () => this.callbacks.onInjectorToggle());
    this.root.querySelector('#btn-coal')!.addEventListener('click', () => this.callbacks.onCoal());
    this.btnEmergency.addEventListener('click', () => this.callbacks.onEmergency());

    this.bindPointerHold(this.btnWhistleEasy, (down) => this.callbacks.onWhistle(down));
    this.bindPointerHold(this.btnWhistleDrv, (down) => this.callbacks.onWhistle(down));

    // Hover & tap tooltips on every gauge and control
    const showTip = (el: HTMLElement, x: number, y: number) => {
      const txt = el.dataset.tip;
      if (!txt) return;
      this.setFloatingTip(txt, x, y);
    };
    const hideTip = () => this.setFloatingTip(null, 0, 0);
    this.root.querySelectorAll<HTMLElement>('[data-tip]').forEach((el) => {
      el.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') showTip(el, e.clientX, e.clientY);
      });
      el.addEventListener('pointerleave', hideTip);
      el.addEventListener('click', (e) => {
        if ((e as PointerEvent).pointerType === 'touch') {
          showTip(el, e.clientX, e.clientY);
          if (this.tipTimer !== null) window.clearTimeout(this.tipTimer);
          this.tipTimer = window.setTimeout(hideTip, 2200);
        } else {
          hideTip();
        }
      });
    });

    // Carry-over M2 polish: auto-collapse timetable on narrow resize so banners never overlap
    window.addEventListener('resize', () => {
      if (window.innerWidth < 600) {
        this.ttCard.classList.add('collapsed');
      }
    });
  }

  public setFloatingTip(text: string | null, x: number, y: number): void {
    if (!text) {
      this.tooltip.classList.remove('visible');
      return;
    }
    this.tooltip.textContent = text;
    this.tooltip.style.left = `${Math.max(8, Math.min(window.innerWidth - 236, x - 90))}px`;
    const topPos = y < 90 ? y + 26 : y - 50;
    this.tooltip.style.top = `${Math.max(8, Math.min(window.innerHeight - 60, topPos))}px`;
    this.tooltip.classList.add('visible');
  }

  private callumTimer: number | null = null;
  private capTimer: number | null = null;
  private colorblindSignals = false;
  private visualCaptionsOn = false;

  public setColorblindSignals(on: boolean): void {
    this.colorblindSignals = on;
  }

  public setVisualCaptions(on: boolean): void {
    this.visualCaptionsOn = on;
    if (!on) this.root.querySelector('#sound-caption')?.classList.add('hidden');
  }

  public showFiremanLine(text: string): void {
    const card = this.root.querySelector('#callum-card') as HTMLElement | null;
    const span = this.root.querySelector('#callum-text') as HTMLElement | null;
    if (!card || !span) return;
    span.textContent = text;
    card.classList.remove('hidden');
    if (this.callumTimer !== null) window.clearTimeout(this.callumTimer);
    this.callumTimer = window.setTimeout(() => card.classList.add('hidden'), 6200);
  }

  public showSoundCaption(text: string): void {
    if (!this.visualCaptionsOn) return;
    const el = this.root.querySelector('#sound-caption') as HTMLElement | null;
    if (!el) return;
    el.textContent = text;
    el.classList.remove('hidden');
    if (this.capTimer !== null) window.clearTimeout(this.capTimer);
    this.capTimer = window.setTimeout(() => el.classList.add('hidden'), 2600);
  }

  public setModeVisual(mode: ControlMode): void {
    const isEasy = mode === 'easy';
    this.easyPane.classList.toggle('hidden', !isEasy);
    this.driverPane.classList.toggle('hidden', isEasy);
    this.btnMode.textContent = isEasy ? 'Easy Mode' : 'Driver Mode';
    this.btnMode.classList.toggle('active', !isEasy);
  }

  public setActiveCamera(mode: CameraMode): void {
    for (const [m, btn] of this.camBtns) btn.classList.toggle('active', m === mode);
    this.elDroneHint.classList.toggle('visible', mode === 'drone');
  }

  public update(d: HudUpdateData): void {
    const p = d.physics;
    const ops = d.ops;

    // Timetable card
    this.ttStation.textContent = ops.nextStation.name;
    this.ttPounds.textContent = `£${ops.pounds}`;
    this.ttDist.textContent = formatSignedStationDistance(ops.signedDistanceToStationM);
    this.ttDist.classList.toggle('late', ops.overshootM > 0.5);
    const dueSec = d.level ? d.level.bookedTimeSec - d.level.elapsedSec : ops.countdownSec;
    this.ttTime.textContent = fmtMMSS(dueSec);
    this.ttTime.classList.toggle('late', dueSec < 0);

    if (Math.abs(d.gradePct) < 0.25) {
      this.ttGrade.textContent = 'LEVEL';
      this.ttGrade.className = 'tt-v';
    } else if (d.gradePct > 0) {
      this.ttGrade.textContent = `▲ ${d.gradePct.toFixed(1)}%`;
      this.ttGrade.className = 'tt-v up';
    } else {
      this.ttGrade.textContent = `▼ ${Math.abs(d.gradePct).toFixed(1)}%`;
      this.ttGrade.className = 'tt-v dn';
    }
    this.ttBiome.textContent = d.biomeLabel;

    if (ops.upcomingSignal) {
      this.ttSigDot.className = `sig-dot ${ops.upcomingSignal.aspect}`;
      const cb = this.colorblindSignals
        ? (ops.upcomingSignal.aspect === 'green' ? '[CLR] ' : ops.upcomingSignal.aspect === 'yellow' ? '[CAU] ' : '[STP] ')
        : '';
      const lbl = ops.upcomingSignal.aspect === 'red'
        ? (ops.upcomingSignal.waitingSec > 0.1
            ? `${cb}RED — Clearing ${(4 - ops.upcomingSignal.waitingSec).toFixed(1)}s`
            : `${cb}STOP • ${Math.round(ops.upcomingSignal.distanceM)} m`)
        : ops.upcomingSignal.aspect === 'yellow'
          ? `${cb}CAUTION • ${Math.round(ops.upcomingSignal.distanceM)} m`
          : `${cb}CLEAR • ${Math.round(ops.upcomingSignal.distanceM)} m`;
      this.ttSigText.textContent = lbl;
    } else {
      this.ttSigDot.className = 'sig-dot green';
      this.ttSigText.textContent = this.colorblindSignals ? '[CLR] Line Clear' : 'Line Clear';
    }

    // Speed limit plaque
    this.hudLimit.textContent = String(ops.speedLimitMPH);
    this.limitPlaque.classList.toggle('overspeed', ops.overspeeding);

    // FPS & draw-call badge inside Dev drawer
    if (this.devMode) {
      this.elFps.textContent = `${d.fps} FPS`;
      this.elFps.style.color = d.fps >= 45 ? '#8bf09e' : d.fps >= 24 ? '#f6d16d' : '#ff8c7a';
      const dc = d.drawCalls ?? 0;
      const trisK = ((d.triangles ?? 0) / 1000).toFixed(1);
      this.elDrawCalls.textContent = `DC ${dc} • ${trisK}k`;
      if (!this.isScrubbing) this.scrubber.value = String(Math.round(p.s));
    }

    // Phase 4 Level HUD widgets (gradient strip, comfort meter, 500m signed countdown, first-run prompts)
    const lvl = d.level;
    this.btnLevelRetry.classList.toggle('hidden', !lvl);
    this.levelStrip.classList.toggle('hidden', !lvl);
    if (lvl) {
      this.comfortLbl.textContent = `${lvl.comfortPct}%`;
      this.comfortFill.style.width = `${lvl.comfortPct}%`;
      this.comfortFill.classList.toggle('low', lvl.comfortPct < 60);

      // Build compact 15-bar 1.5 km gradient strip SVG
      const bars = d.gradientAhead;
      const bw = 150 / Math.max(1, bars.length);
      let svgHtml = '<line x1="0" y1="14" x2="150" y2="14" stroke="rgba(243,210,133,0.35)" stroke-width="0.8"/>';
      for (let i = 0; i < bars.length; i++) {
        const g = bars[i].gradePct;
        const mag = Math.min(12, Math.max(1.8, Math.abs(g) * 4.5));
        const x = (i * bw + 0.6).toFixed(1);
        const w = Math.max(1, bw - 1.2).toFixed(1);
        const y = (g >= 0 ? 14 - mag : 14).toFixed(1);
        const fill = bars[i].isStop
          ? '#5eff87'
          : bars[i].onBridge
            ? '#7fd8ff'
            : Math.abs(g) >= 2.2
              ? '#e05a47'
              : g > 0.35
                ? '#e6b84d'
                : '#72b86a';
        svgHtml += `<rect x="${x}" y="${y}" width="${w}" height="${mag.toFixed(1)}" rx="1" fill="${fill}"/>`;
      }
      this.gradStripSvg.innerHTML = svgHtml;

      // Signed approach countdown from 500 m out
      if (lvl.showApproachCountdown && !lvl.finished) {
        const off = lvl.signedDistToFinishM;
        this.approachBanner.classList.remove('hidden');
        this.approachBanner.classList.toggle('past', off < -0.5);
        this.approachBanner.textContent = off < -0.5
          ? `${Math.round(-off)} m PAST STOP`
          : `${Math.round(Math.max(0, off))} m to STOP`;
      } else {
        this.approachBanner.classList.add('hidden');
      }

      // First-run contextual prompt
      if (lvl.activePrompt && !lvl.finished) {
        this.promptBanner.classList.remove('hidden');
        this.promptBanner.textContent = lvl.activePrompt.text;
      } else {
        this.promptBanner.classList.add('hidden');
      }
    } else {
      this.approachBanner.classList.add('hidden');
      this.promptBanner.classList.add('hidden');
    }

    // Banners
    this.onboardingHint.classList.toggle('hidden', Boolean(lvl) || d.onboardingComplete || p.absSpeedMPH >= 1.2);
    if (p.slipActive) {
      this.slipBanner.classList.remove('hidden');
      this.slipBanner.textContent = d.sanders
        ? 'SANDING RAILS — Easing wheelslip…'
        : 'WHEELSLIP! Ease power or engage Sanders';
    } else if (p.lowWaterWarn) {
      this.slipBanner.classList.remove('hidden');
      this.slipBanner.textContent = p.criticalWater
        ? 'CRITICAL LOW WATER! Engage Injector now!'
        : 'Low boiler water (<25%) — open Injector';
    } else {
      this.slipBanner.classList.add('hidden');
    }

    if (ops.toast) {
      this.toastBanner.className = `hud-banner ${ops.toast.kind}`;
      this.toastBanner.textContent = ops.toast.text;
    } else {
      this.toastBanner.className = 'hud-banner hidden';
    }

    this.boardingPanel.classList.toggle('hidden', !ops.boardingActive);
    if (ops.boardingActive) {
      this.boardingLabel.textContent = `Boarding at ${ops.nextStation.name}… ${Math.round(ops.boardingProgress * 100)}%`;
      this.boardingFill.style.width = `${Math.round(ops.boardingProgress * 100)}%`;
    }

    // Hero speed gauge + compact Driver-mode numeric pills (no duplicated 3D backhead dials in Easy mode)
    updateGauge(this.gSpeed, p.absSpeedMPH, String(Math.round(p.absSpeedMPH)));
    this.vitalPills.classList.toggle('hidden', d.mode === 'easy');
    this.pillBoilerVal.textContent = `${Math.round(p.boilerPSI)} PSI`;
    this.pillBoiler.classList.toggle('warn', p.safetyValveActive || p.boilerPSI < 140);
    this.pillBrakeVal.textContent = `${Math.round(p.brakePipePSI)} PSI`;
    this.pillTempVal.textContent = p.safetyValveActive
      ? `VENT ${Math.round(p.fireboxTempF)}°F`
      : `${Math.round(p.fireboxTempF)}°F`;

    this.barWater.style.width = `${Math.round(p.waterLevel)}%`;
    this.barWater.classList.toggle('low', p.lowWaterWarn);
    this.lblWater.textContent = `${Math.round(p.waterLevel)}%`;
    this.barCoal.style.width = `${Math.round(p.coalBed)}%`;
    this.lblCoal.textContent = `${Math.round(p.coalBed)}%`;
    this.barSand.style.width = `${Math.round(p.sandLevel)}%`;
    this.lblSand.textContent = `${Math.round(p.sandLevel)}%`;

    // Sync sliders cleanly with keyboard/gamepad changes
    this.easyLever.value = String(d.easyLever.toFixed(2));
    if (d.easyLever > 0.04) {
      const pct = Math.round(((d.easyLever - 0.04) / 0.96) * 100);
      this.easyLabel.textContent = d.easySetBack ? `SET BACK ${pct}%` : `POWER ${pct}%`;
      this.easyLabel.className = d.easySetBack ? 'lbl-brake' : 'lbl-power';
    } else if (d.easyLever < -0.04) {
      this.easyLabel.textContent = `BRAKE ${Math.round(((-d.easyLever - 0.04) / 0.96) * 100)}%`;
      this.easyLabel.className = 'lbl-brake';
    } else {
      this.easyLabel.textContent = d.easySetBack ? 'SET BACK READY' : 'COAST';
      this.easyLabel.className = 'lbl-coast';
    }

    const showSetBack = d.mode === 'easy' && (d.easySetBack || (ops.canSetBack && p.absSpeedMPH < 0.85));
    this.btnSetBack.classList.toggle('hidden', !showSetBack);
    this.btnSetBack.classList.toggle('active', d.easySetBack);
    this.btnSetBack.textContent = d.easySetBack ? 'Cancel Set Back' : 'Set Back (≤10 MPH)';

    this.regSlider.value = String(d.regulator.toFixed(2));
    this.regVal.textContent = `${Math.round(d.regulator * 100)}%`;
    this.revSlider.value = String(d.reverser.toFixed(2));
    this.revVal.textContent = `${d.reverser >= 0 ? '+' : ''}${Math.round(d.reverser * 100)}%`;
    this.brkSlider.value = String(d.brakeCmd.toFixed(2));
    this.brkVal.textContent = `${Math.round(d.brakeCmd * 100)}%`;
    this.dmpSlider.value = String(d.damper.toFixed(2));
    this.dmpVal.textContent = `${Math.round(d.damper * 100)}%`;

    this.btnSandersEasy.classList.toggle('active', d.sanders);
    this.btnSandersDrv.classList.toggle('active', d.sanders);
    this.btnInjector.classList.toggle('active', d.injector);
    this.btnEmergency.classList.toggle('active', d.emergencyBrake);

    // Live Audio Mixer & Acoustic Telemetry (inside Dev drawer)
    if (this.devMode) {
      const aud = d.audio;
      this.elAudioZone.textContent = aud.zone;
      this.elAudioZone.className = aud.zone;
      this.elAudioState.textContent = `${aud.contextState} · ${aud.samplesLoaded}/${aud.samplesTotal}`;
      this.elAudioState.style.color = aud.contextState === 'running' ? '#8bf09e' : '#f6d16d';
      this.btnMute.classList.toggle('active', d.audioMixer.muted);
      this.btnMute.textContent = d.audioMixer.muted ? 'Muted' : 'Mute';
      if (!this.isDraggingAudioSlider) {
        this.slAudMaster.value = String(d.audioMixer.master.toFixed(2));
        this.slAudSteam.value = String(d.audioMixer.steam.toFixed(2));
        this.slAudWhistle.value = String(d.audioMixer.whistle.toFixed(2));
        this.slAudEnv.value = String(d.audioMixer.env.toFixed(2));
      }
      this.mChuff.style.width = `${Math.round(Math.min(1, aud.chuff) * 100)}%`;
      this.mRail.style.width = `${Math.round(Math.min(1, aud.railJoints) * 100)}%`;
      this.mFlange.style.width = `${Math.round(Math.min(1, aud.flange) * 100)}%`;
      this.mWhistle.style.width = `${Math.round(Math.min(1, aud.whistleEcho) * 100)}%`;
      this.mAux.style.width = `${Math.round(Math.min(1, aud.fireboxAux) * 100)}%`;
    }
  }
}
