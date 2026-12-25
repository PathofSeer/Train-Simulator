import type { FiremanMode } from '../career/fireman';

export interface AccessibilitySettings {
  highContrast: boolean;
  reducedMotion: boolean;
  largerUI: boolean;
  visualCaptions: boolean;
  colorblindSignals: boolean;
  firemanMode: FiremanMode;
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
  private onChange: (s: AccessibilitySettings) => void;
  private onResetCareer: () => void;

  constructor(
    container: HTMLElement,
    opts: {
      onChange: (s: AccessibilitySettings) => void;
      onResetCareer: () => void;
    }
  ) {
    this.onChange = opts.onChange;
    this.onResetCareer = opts.onResetCareer;
    this.load();

    this.root = document.createElement('div');
    this.root.id = 'access-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="modal-card panel" style="max-width:460px;">
        <div class="modal-head">
          <div>
            <div class="modal-eyebrow">Comfort & Options</div>
            <h2 class="modal-title">Accessibility & Crew</h2>
          </div>
          <button id="acc-close" class="brass-btn compact" type="button">Close</button>
        </div>
        <div class="modal-scroll" style="display:flex;flex-direction:column;gap:8px;">
          <label class="acc-row"><span>High-Contrast HUD</span><input id="acc-hc" type="checkbox" /></label>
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

  private load(): void {
    try {
      const raw = localStorage.getItem(ACC_KEY);
      if (raw) this.settings = { ...this.settings, ...(JSON.parse(raw) as Partial<AccessibilitySettings>) };
    } catch { /* ignore */ }
  }

  private save(): void {
    try { localStorage.setItem(ACC_KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
  }

  public applyClasses(): void {
    document.body.classList.toggle('acc-high-contrast', this.settings.highContrast);
    document.body.classList.toggle('acc-larger-ui', this.settings.largerUI);
  }

  public setOpen(open: boolean): void {
    this.isOpen = open;
    this.root.classList.toggle('hidden', !open);
  }

  public toggle(): void {
    this.setOpen(!this.isOpen);
  }
}
