import { CAREER_RUNS, getDriverRank, type CareerRunDef, type CareerSave } from '../career/runs';
import { FULL_LEVEL_CATALOG } from '../game/levels/index';
import type { LevelDef } from '../game/levelTypes';

function fmtBooked(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export class LogbookModal {
  public isOpen = false;
  private root: HTMLElement;
  private bodyEl: HTMLElement;
  private repEl: HTMLElement;
  private onStartRun: (run: CareerRunDef) => void;
  private onStartLevel?: (level: LevelDef) => void;
  private onTogglePause: (paused: boolean) => void;

  constructor(
    container: HTMLElement,
    opts: {
      onStartRun: (run: CareerRunDef) => void;
      onStartLevel?: (level: LevelDef) => void;
      onTogglePause: (paused: boolean) => void;
    }
  ) {
    this.onStartRun = opts.onStartRun;
    this.onStartLevel = opts.onStartLevel;
    this.onTogglePause = opts.onTogglePause;

    this.root = document.createElement('div');
    this.root.id = 'logbook-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="modal-card panel">
        <div class="modal-head">
          <div>
            <div class="modal-eyebrow">Caledonian Heritage Line • 1936</div>
            <h2 class="modal-title">Driver's Logbook</h2>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span id="lb-rep" class="modal-badge">Rep 50</span>
            <button id="lb-close" class="brass-btn compact" type="button">Close</button>
          </div>
        </div>
        <div id="lb-body" class="modal-scroll"></div>
      </div>
    `;
    container.appendChild(this.root);
    this.bodyEl = this.root.querySelector('#lb-body')!;
    this.repEl = this.root.querySelector('#lb-rep')!;
    this.root.querySelector('#lb-close')!.addEventListener('click', () => this.setOpen(false));
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.setOpen(false);
    });
  }

  public render(save: CareerSave, pounds: number): void {
    const rank = getDriverRank(save.reputation);
    const discTxt = rank.discountPct > 0 ? ` (${rank.discountPct}% Shed Disc.)` : '';
    this.repEl.textContent = `${rank.title}${discTxt} • Rep ${Math.round(save.reputation)} • £${pounds}`;
    const levelsHtml = FULL_LEVEL_CATALOG.map((lvl) => {
      const m = save.medals[lvl.id];
      const best = save.bestScores[lvl.id];
      const medalBadge = m && m !== 'none' ? `<span class="medal-tag ${m}">${m.toUpperCase()}</span>` : '';
      const bestTxt = typeof best === 'number' ? ` • Best ${best}/100` : '';
      const bonusTxt = (lvl.rewardBonus ?? 0) > 0 ? ` • +£${lvl.rewardBonus}` : '';
      return `
        <div class="log-run-card">
          <div class="log-run-top">
            <div>
              <strong>${lvl.title}</strong> ${medalBadge}
              <div class="log-run-sub">${lvl.subtitle} • Booked ${fmtBooked(lvl.bookedTimeSec)}${bonusTxt}${bestTxt}</div>
            </div>
            <button class="brass-btn active" data-level="${lvl.id}" type="button">Start Level</button>
          </div>
          <p class="log-run-desc">${lvl.briefing}</p>
        </div>
      `;
    }).join('');

    const runsHtml = CAREER_RUNS.map((r) => {
      const m = save.medals[r.id];
      const best = save.bestScores[r.id];
      const medalBadge = m && m !== 'none' ? `<span class="medal-tag ${m}">${m.toUpperCase()}</span>` : '';
      const bestTxt = typeof best === 'number' ? ` • Best ${best}/100` : '';
      const bonusTxt = r.rewardBonus > 0 ? ` • +£${r.rewardBonus}` : '';
      const weights: string[] = [];
      if (r.smoothWeight && r.smoothWeight !== 1) weights.push(`${r.smoothWeight}× Comfort`);
      if (r.punctualityWeight && r.punctualityWeight !== 1) weights.push(`${r.punctualityWeight}× Punctuality`);
      const weightBadges = weights.map((w) => `<span class="medal-tag silver">${w}</span>`).join(' ');
      return `
        <div class="log-run-card">
          <div class="log-run-top">
            <div>
              <strong>${r.title}</strong> ${medalBadge} ${weightBadges}
              <div class="log-run-sub">${r.subtitle} • ${r.massTons}t${bonusTxt}${bestTxt}</div>
            </div>
            <button class="brass-btn active" data-run="${r.id}" type="button">${r.id === 'free' ? 'Drive' : 'Start Run'}</button>
          </div>
          <p class="log-run-desc">${r.briefing}</p>
        </div>
      `;
    }).join('');

    const entriesHtml = save.logEntries.slice(-8).reverse()
      .map((e) => `<li>${e}</li>`).join('');

    this.bodyEl.innerHTML = `
      <div class="modal-section-lbl">1936 Highland Line Legs (${FULL_LEVEL_CATALOG.length})</div>
      <div class="log-runs-grid">${levelsHtml}</div>
      <div class="modal-section-lbl" style="margin-top:10px;">Special Timetabled Services & Free Roam</div>
      <div class="log-runs-grid">${runsHtml}</div>
      <div class="modal-section-lbl" style="margin-top:10px;">Recorded Highland Moments & Mysteries (${save.discoveredMoments.length}/5)</div>
      <ul class="log-entries">${entriesHtml}</ul>
    `;

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lvl = FULL_LEVEL_CATALOG.find((x) => x.id === btn.dataset.level);
        if (!lvl) return;
        this.setOpen(false);
        this.onStartLevel?.(lvl);
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-run]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const run = CAREER_RUNS.find((x) => x.id === btn.dataset.run);
        if (!run) return;
        this.setOpen(false);
        this.onStartRun(run);
      });
    });
  }

  public setOpen(open: boolean, save?: CareerSave, pounds = 100): void {
    if (this.isOpen === open) return;
    this.isOpen = open;
    this.root.classList.toggle('hidden', !open);
    if (open && save) this.render(save, pounds);
    this.onTogglePause(open);
  }

  public toggle(save: CareerSave, pounds: number): void {
    this.setOpen(!this.isOpen, save, pounds);
  }

  public dispose(): void {
    this.isOpen = false;
    this.root.remove();
  }
}
