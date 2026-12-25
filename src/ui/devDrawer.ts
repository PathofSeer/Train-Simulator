import type { BiomeBookmark } from '../world/routeData';
import type { QualityTierId } from '../config/quality';
import type { SignalAspect } from '../world/operations';
import type { AudioMixerSettings, AudioTelemetry } from '../audio/index';
import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import type { MomentId } from '../career/moments';
import type { Disposable } from '../core/lifecycle';
import type { CameraMode } from '../core/types';
import { setClassName, setInputValue, setText, setWidthPct } from './hudGauges';

export interface DevDrawerCallbacks {
  onCameraChange(mode: CameraMode): void;
  onTriggerMoment(id: MomentId): void;
  onTimePreset(preset: TimeOfDayPreset): void;
  onSeasonChange(season: SeasonId): void;
  onWeatherPreset(preset: WeatherPreset): void;
  onAutoCycleToggle(on: boolean): void;
  onAutoWeatherToggle(on: boolean): void;
  onJumpToS(s: number, suggestedCam?: CameraMode): void;
  onScrubS(s: number): void;
  onQualityChange(tier: QualityTierId): void;
  onForceSignal(aspect: SignalAspect): void;
  onResetSave(): void;
  onAudioMixer(patch: Partial<AudioMixerSettings>): void;
}

export interface DevDrawerUpdateData {
  s: number;
  fps: number;
  drawCalls: number;
  triangles: number;
  audio: AudioTelemetry;
  audioMixer: AudioMixerSettings;
}

/**
 * Isolated `?dev=1` Inspect drawer. Never constructed or mounted for regular players.
 */
export class DevDrawer implements Disposable {
  private drawer: HTMLElement;
  private toggleBtn: HTMLButtonElement;
  private elFps: HTMLElement;
  private elDrawCalls: HTMLElement;
  private elDroneHint: HTMLElement;
  private scrubber: HTMLInputElement;
  private camBtns = new Map<CameraMode, HTMLButtonElement>();
  private elAudioZone: HTMLElement;
  private elAudioState: HTMLElement;
  private btnMute: HTMLButtonElement;
  private slAudMaster: HTMLInputElement;
  private slAudSteam: HTMLInputElement;
  private slAudWhistle: HTMLInputElement;
  private slAudEnv: HTMLInputElement;
  private mChuff: HTMLElement;
  private mRail: HTMLElement;
  private mFlange: HTMLElement;
  private mWhistle: HTMLElement;
  private mAux: HTMLElement;

  private isScrubbing = false;
  private isDraggingAudioSlider = false;
  private lastFpsColor = '';
  private lastAudioStateColor = '';
  private readonly onEndScrub = () => { this.isScrubbing = false; };
  private readonly onEndAudioDrag = () => { this.isDraggingAudioSlider = false; };

  constructor(
    container: HTMLElement,
    toggleBtn: HTMLButtonElement,
    totalLength: number,
    bookmarks: BiomeBookmark[],
    initialQuality: QualityTierId,
    callbacks: DevDrawerCallbacks
  ) {
    this.toggleBtn = toggleBtn;
    this.drawer = document.createElement('div');
    this.drawer.id = 'dev-drawer';
    this.drawer.className = 'panel hidden';
    this.drawer.innerHTML = `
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
    `;
    container.appendChild(this.drawer);

    this.elFps = this.drawer.querySelector('#fps-badge')!;
    this.elDrawCalls = this.drawer.querySelector('#drawcall-badge')!;
    this.elDroneHint = this.drawer.querySelector('#drone-hint')!;
    this.scrubber = this.drawer.querySelector('#route-scrubber') as HTMLInputElement;
    this.elAudioZone = this.drawer.querySelector('#audio-zone-badge')!;
    this.elAudioState = this.drawer.querySelector('#audio-state')!;
    this.btnMute = this.drawer.querySelector('#btn-mute')!;
    this.slAudMaster = this.drawer.querySelector('#sl-aud-master') as HTMLInputElement;
    this.slAudSteam = this.drawer.querySelector('#sl-aud-steam') as HTMLInputElement;
    this.slAudWhistle = this.drawer.querySelector('#sl-aud-whistle') as HTMLInputElement;
    this.slAudEnv = this.drawer.querySelector('#sl-aud-env') as HTMLInputElement;
    this.mChuff = this.drawer.querySelector('#m-chuff')!;
    this.mRail = this.drawer.querySelector('#m-rail')!;
    this.mFlange = this.drawer.querySelector('#m-flange')!;
    this.mWhistle = this.drawer.querySelector('#m-whistle')!;
    this.mAux = this.drawer.querySelector('#m-aux')!;

    this.bind(bookmarks, initialQuality, callbacks);
  }

  private bind(bookmarks: BiomeBookmark[], initialQuality: QualityTierId, callbacks: DevDrawerCallbacks): void {
    this.toggleBtn.addEventListener('click', () => {
      this.drawer.classList.toggle('hidden');
      this.toggleBtn.classList.toggle('active', !this.drawer.classList.contains('hidden'));
    });

    const qualitySel = this.drawer.querySelector('#quality-select') as HTMLSelectElement;
    qualitySel.value = initialQuality;
    qualitySel.addEventListener('change', () => {
      callbacks.onQualityChange(qualitySel.value as QualityTierId);
    });

    this.drawer.querySelectorAll<HTMLButtonElement>('#cam-group button').forEach((btn) => {
      const mode = btn.dataset.cam as CameraMode;
      this.camBtns.set(mode, btn);
      btn.addEventListener('click', () => {
        this.setActiveCamera(mode);
        callbacks.onCameraChange(mode);
      });
    });

    const timeBtns = this.drawer.querySelectorAll<HTMLButtonElement>('#time-group [data-time]');
    timeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        timeBtns.forEach((b) => b.classList.toggle('active', b === btn));
        callbacks.onTimePreset(btn.dataset.time as TimeOfDayPreset);
      });
    });
    const btnAutoSky = this.drawer.querySelector('#btn-auto-sky') as HTMLButtonElement;
    btnAutoSky.addEventListener('click', () => {
      callbacks.onAutoCycleToggle(btnAutoSky.classList.toggle('active'));
    });

    const seasonBtns = this.drawer.querySelectorAll<HTMLButtonElement>('#season-group [data-season]');
    seasonBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        seasonBtns.forEach((b) => b.classList.toggle('active', b === btn));
        callbacks.onSeasonChange(btn.dataset.season as SeasonId);
      });
    });

    const wxBtns = this.drawer.querySelectorAll<HTMLButtonElement>('#weather-group [data-weather]');
    wxBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        wxBtns.forEach((b) => b.classList.toggle('active', b === btn));
        callbacks.onWeatherPreset(btn.dataset.weather as WeatherPreset);
      });
    });
    const btnAutoWx = this.drawer.querySelector('#btn-auto-wx') as HTMLButtonElement;
    btnAutoWx.addEventListener('click', () => {
      callbacks.onAutoWeatherToggle(btnAutoWx.classList.toggle('active'));
    });

    this.drawer.querySelectorAll<HTMLButtonElement>('#moments-group [data-moment]').forEach((btn) => {
      btn.addEventListener('click', () => callbacks.onTriggerMoment(btn.dataset.moment as MomentId));
    });

    this.scrubber.addEventListener('pointerdown', () => { this.isScrubbing = true; });
    this.scrubber.addEventListener('input', () => callbacks.onScrubS(Number(this.scrubber.value)));
    window.addEventListener('pointerup', this.onEndScrub);
    window.addEventListener('pointercancel', this.onEndScrub);

    const biomeGroup = this.drawer.querySelector('#biome-group')!;
    for (const bm of bookmarks) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'brass-btn biome-btn';
      b.textContent = bm.label;
      b.addEventListener('click', () => callbacks.onJumpToS(bm.s, bm.defaultCam));
      biomeGroup.appendChild(b);
    }

    this.drawer.querySelector('#btn-sig-g')!.addEventListener('click', () => callbacks.onForceSignal('green'));
    this.drawer.querySelector('#btn-sig-y')!.addEventListener('click', () => callbacks.onForceSignal('yellow'));
    this.drawer.querySelector('#btn-sig-r')!.addEventListener('click', () => callbacks.onForceSignal('red'));
    this.drawer.querySelector('#btn-reset-save')!.addEventListener('click', () => callbacks.onResetSave());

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
      inp.addEventListener('input', () => callbacks.onAudioMixer({ [key]: Number(inp.value) }));
    }
    window.addEventListener('pointerup', this.onEndAudioDrag);
    window.addEventListener('pointercancel', this.onEndAudioDrag);

    this.btnMute.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onAudioMixer({ muted: !this.btnMute.classList.contains('active') });
    });
  }

  public setActiveCamera(mode: CameraMode): void {
    for (const [m, btn] of this.camBtns) btn.classList.toggle('active', m === mode);
    this.elDroneHint.classList.toggle('visible', mode === 'drone');
  }

  public update(d: DevDrawerUpdateData): void {
    setText(this.elFps, `${d.fps} FPS`);
    const fpsColor = d.fps >= 45 ? '#8bf09e' : d.fps >= 24 ? '#f6d16d' : '#ff8c7a';
    if (fpsColor !== this.lastFpsColor) {
      this.lastFpsColor = fpsColor;
      this.elFps.style.color = fpsColor;
    }
    setText(this.elDrawCalls, `DC ${d.drawCalls} • ${(d.triangles / 1000).toFixed(1)}k`);
    if (!this.isScrubbing) setInputValue(this.scrubber, String(Math.round(d.s)));

    const aud = d.audio;
    setText(this.elAudioZone, aud.zone);
    setClassName(this.elAudioZone, aud.zone);
    setText(this.elAudioState, `${aud.contextState} · ${aud.samplesLoaded}/${aud.samplesTotal}`);
    const audColor = aud.contextState === 'running' ? '#8bf09e' : '#f6d16d';
    if (audColor !== this.lastAudioStateColor) {
      this.lastAudioStateColor = audColor;
      this.elAudioState.style.color = audColor;
    }
    this.btnMute.classList.toggle('active', d.audioMixer.muted);
    setText(this.btnMute, d.audioMixer.muted ? 'Muted' : 'Mute');

    if (!this.isDraggingAudioSlider) {
      setInputValue(this.slAudMaster, d.audioMixer.master.toFixed(2));
      setInputValue(this.slAudSteam, d.audioMixer.steam.toFixed(2));
      setInputValue(this.slAudWhistle, d.audioMixer.whistle.toFixed(2));
      setInputValue(this.slAudEnv, d.audioMixer.env.toFixed(2));
    }

    setWidthPct(this.mChuff, Math.min(1, aud.chuff) * 100);
    setWidthPct(this.mRail, Math.min(1, aud.railJoints) * 100);
    setWidthPct(this.mFlange, Math.min(1, aud.flange) * 100);
    setWidthPct(this.mWhistle, Math.min(1, aud.whistleEcho) * 100);
    setWidthPct(this.mAux, Math.min(1, aud.fireboxAux) * 100);
  }

  public dispose(): void {
    window.removeEventListener('pointerup', this.onEndScrub);
    window.removeEventListener('pointercancel', this.onEndScrub);
    window.removeEventListener('pointerup', this.onEndAudioDrag);
    window.removeEventListener('pointercancel', this.onEndAudioDrag);
    this.drawer.remove();
  }
}
