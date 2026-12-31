import type { Disposable } from '../core/lifecycle';

export interface PauseMenuCallbacks {
  onResume(): void;
  onRestart(): void;
  onOpenLogbook(): void;
  onOpenDepot(): void;
  onOpenMap(): void;
  onOpenPhoto(): void;
  onOpenSettings(): void;
  onTogglePause(paused: boolean): void;
}

export interface PauseMenuContext {
  legTitle: string | null;
  pounds: number;
  proSteam: boolean;
}

/**
 * Unified 1936 Operations & Pause Hub (Esc or top-right Menu button).
 * Uses minimal standard DOM calls so it can be unit-tested cleanly in Node.
 */
export class PauseMenu implements Disposable {
  public isOpen = false;
  private readonly root: HTMLElement;
  private readonly subEl: HTMLElement | null;
  private readonly modeBadgeEl: HTMLElement | null;
  private readonly restartLabelEl: HTMLElement | null;
  private readonly callbacks: PauseMenuCallbacks;

  constructor(container: HTMLElement, callbacks: PauseMenuCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.id = 'pause-menu-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="pause-hub-card" role="dialog" aria-modal="true" aria-labelledby="pm-title">
        <div class="pm-head">
          <div>
            <div class="modal-eyebrow">1936 Caledonian Operations</div>
            <h2 id="pm-title" class="modal-title">Pause &amp; Operations Hub</h2>
            <div id="pm-subtitle" class="pm-subtitle">Ready on the line</div>
          </div>
          <button id="pm-close" class="brass-btn compact" type="button" aria-label="Resume driving">✕</button>
        </div>
        <div class="pm-grid">
          <button id="pm-resume" class="pm-card pm-primary" type="button">
            <span class="pm-card-head"><strong>Resume Driving</strong><kbd>Esc</kbd></span>
            <span class="pm-card-sub">Return straight to the footplate</span>
          </button>
          <button id="pm-restart" class="pm-card" type="button">
            <span class="pm-card-head"><strong id="pm-restart-lbl">Restart Current Leg</strong></span>
            <span class="pm-card-sub">Fresh boiler, full pressure, clock at 0:00</span>
          </button>
          <button id="pm-logbook" class="pm-card" type="button">
            <span class="pm-card-head"><strong>Contracts &amp; Logbook</strong><kbd>L</kbd></span>
            <span class="pm-card-sub">Pick legs, special runs &amp; Free Roam sky</span>
          </button>
          <button id="pm-depot" class="pm-card" type="button">
            <span class="pm-card-head"><strong>Locomotive Depot</strong><kbd>D</kbd></span>
            <span class="pm-card-sub">Upgrades &amp; heritage 4-6-0 / 2-8-0 engines</span>
          </button>
          <button id="pm-map" class="pm-card" type="button">
            <span class="pm-card-head"><strong>20 km Route Map</strong><kbd>M</kbd></span>
            <span class="pm-card-sub">Live grades, stations, viaducts &amp; tunnel</span>
          </button>
          <button id="pm-photo" class="pm-card" type="button">
            <span class="pm-card-head"><strong>Photo Postcard Mode</strong><kbd>P</kbd></span>
            <span class="pm-card-sub">Frame a 1936 Highlands postcard</span>
          </button>
          <button id="pm-settings" class="pm-card pm-wide" type="button">
            <span class="pm-card-head"><strong>Settings &amp; Pro Steam</strong><span id="pm-mode-badge" class="pm-mode-badge">Modern Core</span></span>
            <span class="pm-card-sub">Graphics, audio volume, accessibility &amp; manual Reverser / Damper</span>
          </button>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.subEl = this.root.querySelector('#pm-subtitle');
    this.modeBadgeEl = this.root.querySelector('#pm-mode-badge');
    this.restartLabelEl = this.root.querySelector('#pm-restart-lbl');

    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.setOpen(false);
    });
    this.root.querySelector('#pm-close')?.addEventListener('click', () => {
      this.setOpen(false);
      this.callbacks.onResume();
    });
    this.root.querySelector('#pm-resume')?.addEventListener('click', () => {
      this.setOpen(false);
      this.callbacks.onResume();
    });
    this.root.querySelector('#pm-restart')?.addEventListener('click', () => {
      this.setOpen(false);
      this.callbacks.onRestart();
    });
    this.root.querySelector('#pm-logbook')?.addEventListener('click', () => {
      this.callbacks.onOpenLogbook();
      this.setOpen(false);
    });
    this.root.querySelector('#pm-depot')?.addEventListener('click', () => {
      this.callbacks.onOpenDepot();
      this.setOpen(false);
    });
    this.root.querySelector('#pm-map')?.addEventListener('click', () => {
      this.callbacks.onOpenMap();
      this.setOpen(false);
    });
    this.root.querySelector('#pm-photo')?.addEventListener('click', () => {
      this.callbacks.onOpenPhoto();
      this.setOpen(false);
    });
    this.root.querySelector('#pm-settings')?.addEventListener('click', () => {
      this.callbacks.onOpenSettings();
      this.setOpen(false);
    });
  }

  public setContext(ctx: PauseMenuContext): void {
    if (this.subEl) {
      const modeLbl = ctx.proSteam ? 'Pro Steam' : 'Modern Core';
      this.subEl.textContent = ctx.legTitle
        ? `${ctx.legTitle} • £${ctx.pounds} • ${modeLbl}`
        : `Free Roam • £${ctx.pounds} • ${modeLbl}`;
    }
    if (this.modeBadgeEl) {
      this.modeBadgeEl.textContent = ctx.proSteam ? 'Pro Steam' : 'Modern Core';
      this.modeBadgeEl.classList.toggle('pro', ctx.proSteam);
    }
    if (this.restartLabelEl) {
      this.restartLabelEl.textContent = ctx.legTitle ? 'Restart Current Leg' : 'Restart at Braehead';
    }
  }

  public setOpen(open: boolean): void {
    if (this.isOpen === open) return;
    this.isOpen = open;
    this.root.classList.toggle('hidden', !open);
    this.callbacks.onTogglePause(open);
  }

  public toggle(): void {
    this.setOpen(!this.isOpen);
  }

  public dispose(): void {
    this.isOpen = false;
    this.root.remove();
  }
}
