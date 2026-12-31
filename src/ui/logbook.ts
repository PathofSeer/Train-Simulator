import { CAREER_RUNS, getDriverRank, type CareerRunDef, type CareerSave } from '../career/runs';
import { FULL_LEVEL_CATALOG } from '../game/levels/index';
import type { LevelDef } from '../game/levelTypes';
import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import { escapeHtml } from '../core/html';

export interface FreeRoamConditions {
  timePreset: TimeOfDayPreset;
  season: SeasonId;
  weather: WeatherPreset;
}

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
  private freeConditions: FreeRoamConditions = {
    timePreset: 'dawn',
    season: 'summer',
    weather: 'mist',
  };
  private onStartRun: (run: CareerRunDef) => void;
  private onStartLevel?: (level: LevelDef) => void;
  private onBackToHub?: () => void;
  private onTogglePause: (paused: boolean) => void;

  constructor(
    container: HTMLElement,
    opts: {
      onStartRun: (run: CareerRunDef) => void;
      onStartLevel?: (level: LevelDef) => void;
      onBackToHub?: () => void;
      onTogglePause: (paused: boolean) => void;
    }
  ) {
    this.onStartRun = opts.onStartRun;
    this.onStartLevel = opts.onStartLevel;
    this.onBackToHub = opts.onBackToHub;
    this.onTogglePause = opts.onTogglePause;

    this.root = document.createElement('div');
    this.root.id = 'logbook-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="modal-card panel modal-lg">
        <div class="modal-head">
          <div>
            <div class="modal-eyebrow">Caledonian Heritage Line • 1936</div>
            <h2 class="modal-title">Contracts &amp; Logbook</h2>
          </div>
          <div class="modal-head-actions">
            <span id="lb-rep" class="modal-badge">Rep 50</span>
            ${this.onBackToHub ? '<button id="lb-hub" class="brass-btn compact" type="button">Hub</button>' : ''}
            <button id="lb-close" class="brass-btn compact" type="button" aria-label="Close Logbook">Close</button>
          </div>
        </div>
        <div id="lb-body" class="modal-scroll"></div>
      </div>
    `;
    container.appendChild(this.root);
    this.bodyEl = this.root.querySelector('#lb-body')!;
    this.repEl = this.root.querySelector('#lb-rep')!;
    this.root.querySelector('#lb-close')!.addEventListener('click', () => this.setOpen(false));
    this.root.querySelector('#lb-hub')?.addEventListener('click', () => {
      this.setOpen(false);
      this.onBackToHub?.();
    });
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.setOpen(false);
    });
  }

  public setFreeRoamConditions(c: FreeRoamConditions): void {
    this.freeConditions = { ...c };
  }

  public render(save: CareerSave, pounds: number): void {
    const rank = getDriverRank(save.reputation);
    const discTxt = rank.discountPct > 0 ? ` (${rank.discountPct}% Disc.)` : '';
    this.repEl.textContent = `${rank.title}${discTxt} • Rep ${Math.round(save.reputation)} • £${pounds}`;
    const renderMastery = (key: string) => {
      const mb = save.masteryBadges[key];
      if (mb === 'manual') return '<span class="medal-tag mastery">MANUAL</span>';
      if (mb === 'driver') return '<span class="medal-tag mastery">MASTER</span>';
      return '';
    };
    const levelsHtml = FULL_LEVEL_CATALOG.map((lvl) => {
      const m = save.medals[lvl.id];
      const best = save.bestScores[lvl.id];
      const medalBadge = m && m !== 'none' ? `<span class="medal-tag ${m}">${m.toUpperCase()}</span>` : '';
      const masteryBadge = renderMastery(lvl.id);
      const bestTxt = typeof best === 'number' ? ` • Best ${best}/100` : '';
      const bonusTxt = (lvl.rewardBonus ?? 0) > 0 ? ` • +£${lvl.rewardBonus}` : '';
      return `
        <div class="log-run-card">
          <div class="log-run-top">
            <div>
              <strong>${escapeHtml(lvl.title)}</strong> ${medalBadge} ${masteryBadge}
              <div class="log-run-sub">${escapeHtml(lvl.subtitle)} • Booked ${fmtBooked(lvl.bookedTimeSec)}${bonusTxt}${bestTxt}</div>
            </div>
            <button class="brass-btn active" data-level="${escapeHtml(lvl.id)}" type="button">Drive Leg</button>
          </div>
          <p class="log-run-desc">${escapeHtml(lvl.briefing)}</p>
        </div>
      `;
    }).join('');

    const opt = (val: string, cur: string, lbl: string) =>
      `<option value="${val}"${val === cur ? ' selected' : ''}>${lbl}</option>`;

    const renderRunCard = (r: CareerRunDef) => {
      const m = save.medals[r.id];
      const best = save.bestScores[r.id];
      const medalBadge = m && m !== 'none' ? `<span class="medal-tag ${m}">${m.toUpperCase()}</span>` : '';
      const masteryBadge = renderMastery(r.id);
      const bestTxt = typeof best === 'number' ? ` • Best ${best}/100` : '';
      const bonusTxt = r.rewardBonus > 0 ? ` • +£${r.rewardBonus}` : '';
      const weights: string[] = [];
      if (r.smoothWeight && r.smoothWeight !== 1) weights.push(`${r.smoothWeight}× Comfort`);
      if (r.punctualityWeight && r.punctualityWeight !== 1) weights.push(`${r.punctualityWeight}× Punctuality`);
      const weightBadges = weights.map((w) => `<span class="medal-tag silver">${escapeHtml(w)}</span>`).join(' ');
      const freeCondHtml = r.id === 'free'
        ? `
          <div class="free-cond-bar">
            <label>Time <select id="lb-fr-time" aria-label="Free Roam Time">
              ${opt('dawn', this.freeConditions.timePreset, 'Dawn')}
              ${opt('golden', this.freeConditions.timePreset, 'Golden')}
              ${opt('dusk', this.freeConditions.timePreset, 'Dusk')}
              ${opt('night', this.freeConditions.timePreset, 'Night')}
            </select></label>
            <label>Season <select id="lb-fr-season" aria-label="Free Roam Season">
              ${opt('spring', this.freeConditions.season, 'Spring')}
              ${opt('summer', this.freeConditions.season, 'Summer')}
              ${opt('autumn', this.freeConditions.season, 'Autumn')}
              ${opt('winter', this.freeConditions.season, 'Winter')}
            </select></label>
            <label>Weather <select id="lb-fr-weather" aria-label="Free Roam Weather">
              ${opt('clear', this.freeConditions.weather, 'Clear')}
              ${opt('mist', this.freeConditions.weather, 'Mist')}
              ${opt('rain', this.freeConditions.weather, 'Rain')}
              ${opt('snow', this.freeConditions.weather, 'Snow')}
            </select></label>
          </div>
          <div class="free-cond-tip">Tip: Try Dusk/Mist for the Ghost Train, Winter/Snow for Snowdrift, Night/Winter for Aurora.</div>
        `
        : '';
      return `
        <div class="log-run-card${r.id === 'free' ? ' log-free-card' : ''}">
          <div class="log-run-top">
            <div>
              <strong>${escapeHtml(r.title)}</strong> ${medalBadge} ${masteryBadge} ${weightBadges}
              <div class="log-run-sub">${escapeHtml(r.subtitle)} • ${r.massTons}t${bonusTxt}${bestTxt}</div>
            </div>
            <button class="brass-btn active" data-run="${escapeHtml(r.id)}" type="button">${r.id === 'free' ? 'Launch' : 'Start Run'}</button>
          </div>
          <p class="log-run-desc">${escapeHtml(r.briefing)}</p>
          ${freeCondHtml}
        </div>
      `;
    };

    const specialRuns = CAREER_RUNS.filter((r) => r.id !== 'free');
    const freeRun = CAREER_RUNS.find((r) => r.id === 'free');
    const specialsHtml = specialRuns.map(renderRunCard).join('');
    const freeHtml = freeRun ? renderRunCard(freeRun) : '';

    const entriesHtml = save.logEntries.slice(-8).reverse()
      .map((e) => `<li>${escapeHtml(e)}</li>`).join('');

    this.bodyEl.innerHTML = `
      <div class="modal-section-lbl">Main Line Legs (${FULL_LEVEL_CATALOG.length})</div>
      <div class="log-runs-grid">${levelsHtml}</div>
      <div class="modal-section-lbl modal-section-spaced">Special Services (${specialRuns.length})</div>
      <div class="log-runs-grid">${specialsHtml}</div>
      ${freeHtml ? `<div class="modal-section-lbl modal-section-spaced">Free Roam</div><div class="log-runs-grid">${freeHtml}</div>` : ''}
      <div class="modal-section-lbl modal-section-spaced">Recorded Highland Moments &amp; Mysteries (${save.discoveredMoments.length}/5)</div>
      <ul class="log-entries">${entriesHtml}</ul>
    `;

    const frTime = this.bodyEl.querySelector('#lb-fr-time') as HTMLSelectElement | null;
    const frSeason = this.bodyEl.querySelector('#lb-fr-season') as HTMLSelectElement | null;
    const frWeather = this.bodyEl.querySelector('#lb-fr-weather') as HTMLSelectElement | null;
    const syncFr = () => {
      if (frTime) this.freeConditions.timePreset = frTime.value as TimeOfDayPreset;
      if (frSeason) this.freeConditions.season = frSeason.value as SeasonId;
      if (frWeather) this.freeConditions.weather = frWeather.value as WeatherPreset;
    };
    frTime?.addEventListener('change', syncFr);
    frSeason?.addEventListener('change', syncFr);
    frWeather?.addEventListener('change', syncFr);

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
        if (run.id === 'free') {
          syncFr();
          this.onStartRun({
            ...run,
            timePreset: this.freeConditions.timePreset,
            season: this.freeConditions.season,
            weather: this.freeConditions.weather,
          });
        } else {
          this.onStartRun(run);
        }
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
