import type { FiremanMode } from '../career/fireman';
import type { QualityTierId } from '../config/quality';
import type { AudioMixerSettings } from '../audio/index';
import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import { readStorageJSON, writeStorageJSON } from '../core/storage';

export interface AccessibilitySettings {
  highContrast: boolean;
  reducedMotion: boolean;
  largerUI: boolean;
  visualCaptions: boolean;
  colorblindSignals: boolean;
  firemanMode: FiremanMode;
}

export interface FreeRoamEnvState {
  timePreset: TimeOfDayPreset;
  season: SeasonId;
  weather: WeatherPreset;
  inScriptedLevel: boolean;
}

const ACC_KEY = 'highland_steam_1936_access_v1';

export class AccessibilityModal {
  public isOpen = false;
  public settings: AccessibilitySettings = {
    highContrast: false,
    reducedMotion: false,
    largerUI: false,
    visualCaptions: false,
    colorblindSignals: false,
    firemanMode: 'advisory',
  };

  private root: HTMLElement;
  private qualitySel: HTMLSelectElement;
  private muteChk: HTMLInputElement;
  private masterSlider: HTMLInputElement;
  private masterVal: HTMLElement;
  private frTimeSel: HTMLSelectElement;
  private frSeasonSel: HTMLSelectElement;
  private frWeatherSel: HTMLSelectElement;
  private frNote: HTMLElement;
  private onChange: (s: AccessibilitySettings) => void;
  private onQualityChange: (tier: QualityTierId) => void;
  private onAudioMixer: (patch: Partial<AudioMixerSettings>) => void;
  private onFreeRoamConditions?: (patch: Partial<{ timePreset: TimeOfDayPreset; season: SeasonId; weather: WeatherPreset }>) => void;
  private onResetCareer: () => void;
  private onBeforeOpen?: () => void;
  private onTogglePause?: (paused: boolean) => void;

  constructor(
    container: HTMLElement,
    opts: {
      initialQuality: QualityTierId;
      initialMixer: AudioMixerSettings;
      onChange: (s: AccessibilitySettings) => void;
      onQualityChange: (tier: QualityTierId) => void;
      onAudioMixer: (patch: Partial<AudioMixerSettings>) => void;
      onFreeRoamConditions?: (patch: Partial<{ timePreset: TimeOfDayPreset; season: SeasonId; weather: WeatherPreset }>) => void;
      onResetCareer: () => void;
      onBeforeOpen?: () => void;
      onTogglePause?: (paused: boolean) => void;
    }
  ) {
    this.onChange = opts.onChange;
    this.onQualityChange = opts.onQualityChange;
    this.onAudioMixer = opts.onAudioMixer;
    this.onFreeRoamConditions = opts.onFreeRoamConditions;
    this.onResetCareer = opts.onResetCareer;
    this.onBeforeOpen = opts.onBeforeOpen;
    this.onTogglePause = opts.onTogglePause;
    this.load();

    this.root = document.createElement('div');
    this.root.id = 'access-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="modal-card panel" style="max-width:480px;">
        <div class="modal-head">
          <div>
            <div class="modal-eyebrow">Comfort, Audio & Display</div>
            <h2 class="modal-title">Settings & Accessibility</h2>
          </div>
          <button id="acc-close" class="brass-btn compact" type="button">Close</button>
        </div>
        <div class="modal-scroll" style="display:flex;flex-direction:column;gap:8px;">
          <div class="acc-row">
            <span>Graphics Quality</span>
            <select id="acc-quality" aria-label="Graphics Quality">
              <option value="high">High (60 FPS)</option>
              <option value="medium">Medium (60 FPS)</option>
              <option value="low">Low (Battery)</option>
              <option value="mobile">Mobile (30 FPS)</option>
            </select>
          </div>
          <label class="acc-row"><span>Mute Audio</span><input id="acc-mute" type="checkbox" /></label>
          <label class="acc-row" style="gap:10px;">
            <span>Master Volume</span>
            <span style="display:flex;align-items:center;gap:8px;">
              <input id="acc-master" type="range" min="0" max="1" step="0.02" style="width:130px;" />
              <span id="acc-master-val" style="min-width:34px;text-align:right;">78%</span>
            </span>
          </label>
          <div class="acc-env-block">
            <div class="acc-env-head">
              <span>Free Roam Conditions</span>
              <span id="acc-fr-note" class="acc-env-note">Active</span>
            </div>
            <div class="free-cond-bar">
              <label>Time <select id="acc-fr-time" aria-label="Free Roam Time">
                <option value="dawn">Dawn</option>
                <option value="golden">Golden</option>
                <option value="dusk">Dusk</option>
                <option value="night">Night</option>
              </select></label>
              <label>Season <select id="acc-fr-season" aria-label="Free Roam Season">
                <option value="spring">Spring</option>
                <option value="summer">Summer</option>
                <option value="autumn">Autumn</option>
                <option value="winter">Winter</option>
              </select></label>
              <label>Weather <select id="acc-fr-weather" aria-label="Free Roam Weather">
                <option value="clear">Clear</option>
                <option value="mist">Mist</option>
                <option value="rain">Rain</option>
                <option value="snow">Snow</option>
              </select></label>
            </div>
          </div>
          <label class="acc-row" style="border-top:1px solid rgba(197,151,62,0.28);padding-top:8px;"><span>High-Contrast HUD</span><input id="acc-hc" type="checkbox" /></label>
          <label class="acc-row"><span>Reduced Motion / Cab Sway</span><input id="acc-rm" type="checkbox" /></label>
          <label class="acc-row"><span>Larger UI / Touch Controls</span><input id="acc-lg" type="checkbox" /></label>
          <label class="acc-row"><span>Visual Sound Captions</span><input id="acc-cap" type="checkbox" /></label>
          <label class="acc-row"><span>Colorblind-Safe Signals (CLR/CAU/STP)</span><input id="acc-cb" type="checkbox" /></label>
          <div class="acc-row">
            <span>AI Fireman ("Callum")</span>
            <select id="acc-fireman">
              <option value="off">Off</option>
              <option value="advisory">Advisory Voice</option>
              <option value="assisting">Assisting Fireman</option>
            </select>
          </div>
          <div style="border-top:1px solid rgba(197,151,62,0.35);padding-top:8px;display:flex;justify-content:flex-end;">
            <button id="acc-reset" class="brass-btn danger" type="button">Reset Career Save</button>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.qualitySel = this.root.querySelector('#acc-quality') as HTMLSelectElement;
    this.muteChk = this.root.querySelector('#acc-mute') as HTMLInputElement;
    this.masterSlider = this.root.querySelector('#acc-master') as HTMLInputElement;
    this.masterVal = this.root.querySelector('#acc-master-val')!;
    this.frTimeSel = this.root.querySelector('#acc-fr-time') as HTMLSelectElement;
    this.frSeasonSel = this.root.querySelector('#acc-fr-season') as HTMLSelectElement;
    this.frWeatherSel = this.root.querySelector('#acc-fr-weather') as HTMLSelectElement;
    this.frNote = this.root.querySelector('#acc-fr-note')!;
    this.syncControls(opts.initialMixer, opts.initialQuality);

    this.qualitySel.addEventListener('change', () => {
      this.onQualityChange(this.qualitySel.value as QualityTierId);
    });
    this.muteChk.addEventListener('change', () => {
      this.onAudioMixer({ muted: this.muteChk.checked });
    });
    this.masterSlider.addEventListener('input', () => {
      const vol = Number(this.masterSlider.value);
      this.masterVal.textContent = `${Math.round(vol * 100)}%`;
      this.onAudioMixer({ master: vol });
    });
    this.frTimeSel.addEventListener('change', () => {
      this.onFreeRoamConditions?.({ timePreset: this.frTimeSel.value as TimeOfDayPreset });
    });
    this.frSeasonSel.addEventListener('change', () => {
      this.onFreeRoamConditions?.({ season: this.frSeasonSel.value as SeasonId });
    });
    this.frWeatherSel.addEventListener('change', () => {
      this.onFreeRoamConditions?.({ weather: this.frWeatherSel.value as WeatherPreset });
    });

    this.root.querySelector('#acc-close')!.addEventListener('click', () => this.setOpen(false));
    this.root.addEventListener('click', (e) => { if (e.target === this.root) this.setOpen(false); });

    const bindChk = (id: string, key: keyof AccessibilitySettings) => {
      const el = this.root.querySelector(id) as HTMLInputElement;
      el.checked = Boolean(this.settings[key]);
      el.addEventListener('change', () => {
        (this.settings[key] as boolean) = el.checked;
        this.save();
        this.applyClasses();
        this.onChange({ ...this.settings });
      });
    };
    bindChk('#acc-hc', 'highContrast');
    bindChk('#acc-rm', 'reducedMotion');
    bindChk('#acc-lg', 'largerUI');
    bindChk('#acc-cap', 'visualCaptions');
    bindChk('#acc-cb', 'colorblindSignals');

    const fm = this.root.querySelector('#acc-fireman') as HTMLSelectElement;
    fm.value = this.settings.firemanMode;
    fm.addEventListener('change', () => {
      this.settings.firemanMode = fm.value as FiremanMode;
      this.save();
      this.onChange({ ...this.settings });
    });

    this.root.querySelector('#acc-reset')!.addEventListener('click', () => {
      if (window.confirm('Reset all 1936 career medals, reputation, Railway Pounds, upgrades, and owned locomotives?')) {
        this.onResetCareer();
        this.setOpen(false);
      }
    });

    this.applyClasses();
  }

  public syncControls(mixer: AudioMixerSettings, quality: QualityTierId, env?: FreeRoamEnvState): void {
    this.qualitySel.value = quality;
    this.muteChk.checked = mixer.muted;
    this.masterSlider.value = String(mixer.master.toFixed(2));
    this.masterVal.textContent = `${Math.round(mixer.master * 100)}%`;
    if (env) {
      this.frTimeSel.value = env.timePreset;
      this.frSeasonSel.value = env.season;
      this.frWeatherSel.value = env.weather;
      const disabled = env.inScriptedLevel;
      this.frTimeSel.disabled = disabled;
      this.frSeasonSel.disabled = disabled;
      this.frWeatherSel.disabled = disabled;
      this.frNote.textContent = disabled ? 'Available in Free Roam' : 'Live in Free Roam';
      this.frNote.classList.toggle('locked', disabled);
    }
  }

  public setFiremanMode(mode: FiremanMode): void {
    this.settings.firemanMode = mode;
    const fm = this.root.querySelector('#acc-fireman') as HTMLSelectElement | null;
    if (fm) fm.value = mode;
    this.save();
    this.onChange({ ...this.settings });
  }

  private load(): void {
    const saved = readStorageJSON<Partial<AccessibilitySettings>>(ACC_KEY);
    if (saved) this.settings = { ...this.settings, ...saved };
  }

  private save(): void {
    writeStorageJSON(ACC_KEY, this.settings);
  }

  public applyClasses(): void {
    document.body.classList.toggle('acc-high-contrast', this.settings.highContrast);
    document.body.classList.toggle('acc-larger-ui', this.settings.largerUI);
    document.body.classList.toggle('acc-reduced-motion', this.settings.reducedMotion);
  }

  public setOpen(open: boolean): void {
    if (this.isOpen === open) return;
    if (open) this.onBeforeOpen?.();
    this.isOpen = open;
    this.root.classList.toggle('hidden', !open);
    this.onTogglePause?.(open);
  }

  public toggle(): void {
    this.setOpen(!this.isOpen);
  }

  public dispose(): void {
    this.isOpen = false;
    this.root.remove();
  }
}
