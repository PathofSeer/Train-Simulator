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
  proSteam: boolean;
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
    proSteam: false,
  };

  private root: HTMLElement;
  private qualitySel: HTMLSelectElement;
  private muteChk: HTMLInputElement;
  private masterSlider: HTMLInputElement;
  private masterVal: HTMLElement;
  private minimalHudChk: HTMLInputElement | null = null;
  private frTimeSel: HTMLSelectElement;
  private frSeasonSel: HTMLSelectElement;
  private frWeatherSel: HTMLSelectElement;
  private frNote: HTMLElement;
  private onChange: (s: AccessibilitySettings) => void;
  private onQualityChange: (tier: QualityTierId) => void;
  private onAudioMixer: (patch: Partial<AudioMixerSettings>) => void;
  private onFreeRoamConditions?: (patch: Partial<{ timePreset: TimeOfDayPreset; season: SeasonId; weather: WeatherPreset }>) => void;
  private onMinimalHudChange?: (on: boolean) => void;
  private onBackToHub?: () => void;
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
      onMinimalHudChange?: (on: boolean) => void;
      onBackToHub?: () => void;
      onResetCareer: () => void;
      onBeforeOpen?: () => void;
      onTogglePause?: (paused: boolean) => void;
    }
  ) {
    this.onChange = opts.onChange;
    this.onQualityChange = opts.onQualityChange;
    this.onAudioMixer = opts.onAudioMixer;
    this.onFreeRoamConditions = opts.onFreeRoamConditions;
    this.onMinimalHudChange = opts.onMinimalHudChange;
    this.onBackToHub = opts.onBackToHub;
    this.onResetCareer = opts.onResetCareer;
    this.onBeforeOpen = opts.onBeforeOpen;
    this.onTogglePause = opts.onTogglePause;
    this.load();

    this.root = document.createElement('div');
    this.root.id = 'access-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="modal-card panel modal-md">
        <div class="modal-head">
          <div>
            <div class="modal-eyebrow">Controls, Audio &amp; Comfort</div>
            <h2 class="modal-title">Settings &amp; Accessibility</h2>
          </div>
          <div class="modal-head-actions">
            ${this.onBackToHub ? '<button id="acc-hub" class="brass-btn compact" type="button">Hub</button>' : ''}
            <button id="acc-close" class="brass-btn compact" type="button" aria-label="Close Settings">Close</button>
          </div>
        </div>
        <div class="modal-tabs" role="tablist" aria-label="Settings tabs">
          <button id="acc-tab-settings" class="brass-btn compact active" type="button" role="tab" aria-selected="true">Settings</button>
          <button id="acc-tab-controls" class="brass-btn compact" type="button" role="tab" aria-selected="false">Controls &amp; Gamepad</button>
        </div>
        <div id="acc-pane-settings" class="modal-scroll acc-pane">
          <div class="acc-group">
            <div class="modal-section-lbl acc-group-title">Driving &amp; Controls</div>
            <label class="acc-row acc-row-featured">
              <span class="acc-row-copy">
                <strong>Pro Steam Controls (Manual Cutoff &amp; Damper)</strong>
                <span class="acc-row-sub">Off: Modern 5-Control Core (Throttle/Redline, Brake, Coal, Sand, Whistle, Water). On: Adds manual Reverser &amp; Damper.</span>
              </span>
              <input id="acc-pro-steam" type="checkbox" />
            </label>
            <div class="acc-row">
              <span>AI Fireman (&ldquo;Callum&rdquo;)</span>
              <select id="acc-fireman" aria-label="AI Fireman Mode">
                <option value="off">Off</option>
                <option value="advisory">Advisory Voice</option>
                <option value="assisting">Assisting Fireman</option>
              </select>
            </div>
            <label class="acc-row">
              <span>Minimal Cinema HUD (<kbd class="acc-kbd">U</kbd>)</span>
              <input id="acc-minimal-hud" type="checkbox" />
            </label>
          </div>
          <div class="acc-group">
            <div class="modal-section-lbl acc-group-title">Audio &amp; Graphics</div>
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
            <label class="acc-row">
              <span>Master Volume</span>
              <span class="acc-master-wrap">
                <input id="acc-master" class="acc-master-range" type="range" min="0" max="1" step="0.02" aria-label="Master Volume" />
                <span id="acc-master-val" class="acc-master-val">78%</span>
              </span>
            </label>
            <div class="acc-env-block">
              <div class="acc-env-head">
                <span>Free Roam Conditions</span>
                <span id="acc-fr-note" class="acc-env-note">Live in Free Roam</span>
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
          </div>
          <div class="acc-group">
            <div class="modal-section-lbl acc-group-title">Accessibility</div>
            <label class="acc-row"><span>High-Contrast HUD</span><input id="acc-hc" type="checkbox" /></label>
            <label class="acc-row"><span>Reduced Motion / Cab Sway</span><input id="acc-rm" type="checkbox" /></label>
            <label class="acc-row"><span>Larger UI / Touch Controls</span><input id="acc-lg" type="checkbox" /></label>
            <label class="acc-row"><span>Visual Sound Captions</span><input id="acc-cap" type="checkbox" /></label>
            <label class="acc-row"><span>Colorblind-Safe Signals (CLR/CAU/STP)</span><input id="acc-cb" type="checkbox" /></label>
          </div>
          <div class="acc-footer">
            <button id="acc-reset" class="brass-btn danger" type="button">Reset Career Save</button>
          </div>
        </div>
        <div id="acc-pane-controls" class="modal-scroll acc-pane hidden">
          <div class="ctrl-ref-card">
            <div class="modal-section-lbl">Modern Core Controls (Default)</div>
            <div class="ctrl-ref-grid">
              <span><kbd>W</kbd> / <kbd>S</kbd></span><span>Throttle up / down (hold <kbd>S</kbd> stopped to Set Back)</span>
              <span><kbd>Shift+W</kbd></span><span>Redline Overdrive (+18% pull, +14 MPH, 1.65× burn)</span>
              <span><kbd>Space</kbd> / <kbd>B</kbd></span><span>Air Brake apply / release</span>
              <span><kbd>F</kbd></span><span>Stoke Coal into firebox</span>
              <span><kbd>X</kbd></span><span>Hold Sand for wet/steep rail grip</span>
              <span><kbd>H</kbd></span><span>Hold Steam Whistle</span>
              <span><kbd>I</kbd></span><span>Water Injector (contextual when sight glass dips)</span>
              <span><kbd>Shift+E</kbd></span><span>Emergency Brake dump</span>
            </div>
          </div>
          <div class="ctrl-ref-card">
            <div class="modal-section-lbl">Pro Steam Controls (Optional)</div>
            <div class="ctrl-ref-grid">
              <span><kbd>R</kbd> / <kbd>T</kbd></span><span>Manual Reverser / Cutoff</span>
              <span><kbd>C</kbd> / <kbd>V</kbd></span><span>Manual Firebox Damper close / open</span>
            </div>
          </div>
          <div class="ctrl-ref-card">
            <div class="modal-section-lbl">Cameras &amp; Interface</div>
            <div class="ctrl-ref-grid">
              <span><kbd>1</kbd>–<kbd>5</kbd></span><span>Cab, Chase, Side, Drone, Coach</span>
              <span><kbd>1</kbd> again</span><span>Toggle Inside Cab / Lean Out</span>
              <span>Drag</span><span>Look around &amp; pull 3D cab levers</span>
              <span><kbd>U</kbd></span><span>Minimal Cinema HUD (Speed Arc + critical alerts)</span>
              <span><kbd>Esc</kbd></span><span>Pause &amp; Operations Hub / Close modal</span>
              <span><kbd>L</kbd> / <kbd>D</kbd> / <kbd>M</kbd> / <kbd>P</kbd></span><span>Logbook / Depot / Route Map / Photo Mode</span>
            </div>
          </div>
          <div class="ctrl-ref-card">
            <div class="modal-section-lbl">Gamepad &amp; Touch</div>
            <div class="ctrl-ref-grid">
              <span><kbd>Stick</kbd> / <kbd>RT</kbd></span><span>Throttle (full <kbd>RT</kbd> + <kbd>W</kbd>/Stick↑ = Redline)</span>
              <span><kbd>LT</kbd> / <kbd>LB</kbd></span><span>Air Brake apply / release</span>
              <span><kbd>D-Pad ↑↓←→</kbd></span><span>Cutoff &amp; Damper (Pro Steam)</span>
              <span><kbd>RB</kbd></span><span>Hold Sand</span>
              <span><kbd>A</kbd></span><span>Hold Whistle</span>
              <span><kbd>X</kbd></span><span>Stoke Coal</span>
              <span><kbd>B</kbd></span><span>Toggle Water Injector</span>
              <span><kbd>Y</kbd></span><span>Cycle Modern Core / Pro Steam</span>
              <span>Touch</span><span>Edge vertical Throttle/Redline &amp; Brake paddles</span>
            </div>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    const tabSettings = this.root.querySelector('#acc-tab-settings') as HTMLButtonElement;
    const tabControls = this.root.querySelector('#acc-tab-controls') as HTMLButtonElement;
    const paneSettings = this.root.querySelector('#acc-pane-settings') as HTMLElement;
    const paneControls = this.root.querySelector('#acc-pane-controls') as HTMLElement;
    const setTab = (which: 'settings' | 'controls') => {
      const showSettings = which === 'settings';
      tabSettings.classList.toggle('active', showSettings);
      tabControls.classList.toggle('active', !showSettings);
      tabSettings.setAttribute('aria-selected', String(showSettings));
      tabControls.setAttribute('aria-selected', String(!showSettings));
      paneSettings.classList.toggle('hidden', !showSettings);
      paneControls.classList.toggle('hidden', showSettings);
    };
    tabSettings.addEventListener('click', () => setTab('settings'));
    tabControls.addEventListener('click', () => setTab('controls'));

    this.qualitySel = this.root.querySelector('#acc-quality') as HTMLSelectElement;
    this.muteChk = this.root.querySelector('#acc-mute') as HTMLInputElement;
    this.masterSlider = this.root.querySelector('#acc-master') as HTMLInputElement;
    this.masterVal = this.root.querySelector('#acc-master-val')!;
    this.minimalHudChk = this.root.querySelector('#acc-minimal-hud') as HTMLInputElement | null;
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
    this.minimalHudChk?.addEventListener('change', () => {
      this.onMinimalHudChange?.(this.minimalHudChk!.checked);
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
    this.root.querySelector('#acc-hub')?.addEventListener('click', () => {
      this.setOpen(false);
      this.onBackToHub?.();
    });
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
    bindChk('#acc-pro-steam', 'proSteam');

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

  public syncControls(
    mixer: AudioMixerSettings,
    quality: QualityTierId,
    env?: FreeRoamEnvState,
    minimalHud?: boolean,
  ): void {
    this.qualitySel.value = quality;
    this.muteChk.checked = mixer.muted;
    this.masterSlider.value = String(mixer.master.toFixed(2));
    this.masterVal.textContent = `${Math.round(mixer.master * 100)}%`;
    const ps = this.root.querySelector('#acc-pro-steam') as HTMLInputElement | null;
    if (ps) ps.checked = Boolean(this.settings.proSteam);
    if (this.minimalHudChk && minimalHud !== undefined) {
      this.minimalHudChk.checked = minimalHud;
    }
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

  public setProSteam(on: boolean): void {
    this.settings.proSteam = on;
    const ps = this.root.querySelector('#acc-pro-steam') as HTMLInputElement | null;
    if (ps) ps.checked = on;
    this.save();
    this.onChange({ ...this.settings });
  }

  private load(): void {
    const saved = readStorageJSON<Partial<AccessibilitySettings>>(ACC_KEY);
    if (saved) {
      this.settings = { ...this.settings, ...saved };
    } else if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.settings.reducedMotion = true;
    }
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
