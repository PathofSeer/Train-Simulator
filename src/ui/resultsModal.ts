import type { LevelScoreBreakdown } from '../game/levelTypes';

function fmtSignedSec(sec: number): string {
  const s = Math.round(sec);
  if (Math.abs(s) <= 1) return 'On time';
  return s > 0 ? `+${s} s late` : `${s} s early`;
}

function fmtSignedM(m: number): string {
  const r = Math.round(m);
  if (r === 0) return 'Dead on mark';
  return r > 0 ? `${r} m short` : `${-r} m past`;
}

export class ResultsModal {
  public isOpen = false;
  private root: HTMLElement;
  private bodyEl: HTMLElement;
  private titleEl: HTMLElement;
  private badgeEl: HTMLElement;
  private onRetry: () => void;
  private onNextLeg?: () => void;
  private onLogbook: () => void;
  private onFreeRoam: () => void;
  private onTogglePause: (paused: boolean) => void;
  private btnRetry: HTMLButtonElement;
  private btnNext: HTMLButtonElement;

  constructor(
    container: HTMLElement,
    opts: {
      onRetry: () => void;
      onNextLeg?: () => void;
      onLogbook: () => void;
      onFreeRoam: () => void;
      onTogglePause: (paused: boolean) => void;
    }
  ) {
    this.onRetry = opts.onRetry;
    this.onNextLeg = opts.onNextLeg;
    this.onLogbook = opts.onLogbook;
    this.onFreeRoam = opts.onFreeRoam;
    this.onTogglePause = opts.onTogglePause;

    this.root = document.createElement('div');
    this.root.id = 'results-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="modal-card panel" style="max-width:480px;">
        <div class="modal-head">
          <div>
            <div class="modal-eyebrow">Run Complete</div>
            <h2 id="res-title" class="modal-title">The Glenmore Stopper</h2>
          </div>
          <span id="res-badge" class="modal-badge">0 / 100</span>
        </div>
        <div id="res-body" class="modal-scroll"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;padding-top:4px;border-top:1px solid rgba(197,151,62,0.3);">
          <button id="res-free" class="brass-btn" type="button">Free Roam</button>
          <button id="res-log" class="brass-btn" type="button">Logbook</button>
          <button id="res-retry" class="brass-btn active" type="button">Retry</button>
          <button id="res-next" class="brass-btn active hidden" type="button">Next Leg →</button>
        </div>
      </div>
    `;
    container.appendChild(this.root);
    this.bodyEl = this.root.querySelector('#res-body')!;
    this.titleEl = this.root.querySelector('#res-title')!;
    this.badgeEl = this.root.querySelector('#res-badge')!;
    this.btnRetry = this.root.querySelector('#res-retry')!;
    this.btnNext = this.root.querySelector('#res-next')!;

    this.btnRetry.addEventListener('click', () => {
      this.setOpen(false);
      this.onRetry();
    });
    this.btnNext.addEventListener('click', () => {
      this.setOpen(false);
      this.onNextLeg?.();
    });
    this.root.querySelector('#res-log')!.addEventListener('click', () => {
      this.setOpen(false);
      this.onLogbook();
    });
    this.root.querySelector('#res-free')!.addEventListener('click', () => {
      this.setOpen(false);
      this.onFreeRoam();
    });
  }

  public show(
    title: string,
    r: LevelScoreBreakdown,
    bestScore: number,
    nextLevelTitle?: string | null,
    opts?: { isNewPb?: boolean; hadPriorBest?: boolean },
  ): void {
    this.titleEl.textContent = title;
    const medalTxt = r.failed ? 'FAILED' : r.medal === 'none' ? 'NO MEDAL' : r.medal.toUpperCase();
    this.badgeEl.textContent = r.failed ? 'FAILED' : `${r.total} / 100`;

    const showNext = !r.failed && Boolean(nextLevelTitle) && Boolean(this.onNextLeg);
    this.btnNext.classList.toggle('hidden', !showNext);
    if (showNext) {
      this.btnNext.textContent = `Next: ${nextLevelTitle} →`;
    }
    this.btnRetry.textContent = !r.failed && (opts?.hadPriorBest || opts?.isNewPb)
      ? 'Retry to Beat PB'
      : 'Retry Leg';
    this.btnNext.classList.toggle('active', showNext);
    this.btnRetry.classList.toggle('active', !showNext);

    const stamps: string[] = [];
    if (!r.failed) {
      if (Math.abs(r.stopOffsetM) <= 2.0) stamps.push('<span class="stamp-pill pinpoint">PINPOINT STOP! &lt;2m</span>');
      if (r.comfortPct >= 95) stamps.push('<span class="stamp-pill silk">SILK STOP! ≥95%</span>');
      if (opts?.isNewPb) stamps.push('<span class="stamp-pill pb">NEW PERSONAL BEST!</span>');
      if ((r.mailCaught ?? 0) > 0) stamps.push(`<span class="stamp-pill mail">ROYAL MAIL +£${r.mailBonusPounds ?? 25}</span>`);
    }
    const stampHtml = !r.failed
      ? `<div class="res-ink-stamp">
          <div class="ink-stamp-seal ${r.medal}">${medalTxt}</div>
          ${stamps.length > 0 ? `<div class="stamp-pills-row">${stamps.join('')}</div>` : ''}
        </div>`
      : '';

    const partRow = (label: string, val: number, max: number, detail: string, isWeak: boolean) => {
      const pct = Math.max(0, Math.min(100, Math.round((val / max) * 100)));
      return `
        <div class="res-part${isWeak ? ' weak' : ''}">
          <div class="res-part-top">
            <span><strong>${label}</strong> <small style="color:#d8c394;">${detail}</small></span>
            <span><strong>${val}</strong> / ${max}</span>
          </div>
          <div class="vital-track"><div class="vital-fill${isWeak ? ' low' : ''}" style="width:${pct}%"></div></div>
        </div>
      `;
    };

    const failBanner = r.failed
      ? `<div class="res-fail">${r.failReason ?? 'Run failed — overshot station.'}</div>`
      : '';
    const fireNote = r.shovelsUsed > 0
      ? `<div class="res-meta">Shovels used: ${r.shovelsUsed}${r.overfireCount > 0 ? ` (${r.overfireCount} overfire)` : ''}</div>`
      : '';

    const rep = r.repDelta ?? 0;
    const repTxt = rep === 0 ? '0 Rep' : rep > 0 ? `+${rep} Rep` : `${rep} Rep`;
    const repColor = rep > 0 ? '#7ee08f' : rep < 0 ? '#ff8c7a' : '#d8c394';
    const bonusTxt = (r.poundsAwarded ?? 0) > 0 ? ` • +£${r.poundsAwarded}` : '';
    const masteryBadge = !r.failed && r.masteryTier === 'manual'
      ? '<span class="medal-tag mastery">FULL MANUAL +25% £</span>'
      : !r.failed && r.masteryTier === 'driver'
        ? '<span class="medal-tag mastery">DRIVER MASTERY +25% £</span>'
        : '';
    const repeatNote = !r.failed && typeof r.repeatMultiplier === 'number' && r.repeatMultiplier < 1
      ? ` <small style="color:#d8c394;">(${Math.round(r.repeatMultiplier * 100)}% repeat)</small>`
      : '';
    const discDetails: string[] = [];
    if (r.spadCount) discDetails.push(`${r.spadCount} SPAD`);
    if (r.deerHit) discDetails.push('Deer hit');
    if (r.overspeedSec > 0.5) discDetails.push(`${Math.round(r.overspeedSec)}s over`);
    if (r.overfireCount > 0) discDetails.push(`${r.overfireCount} overfire`);
    if ((r.blowOffSec ?? 0) > 6) discDetails.push(`${Math.round(r.blowOffSec ?? 0)}s blow-off`);
    const discSummary = discDetails.length > 0 ? discDetails.join(' • ') : 'Clean';

    this.bodyEl.innerHTML = `
      ${failBanner}
      ${stampHtml}
      <div class="res-summary">
        <div><span class="medal-tag ${r.medal}">${medalTxt}</span>${masteryBadge}</div>
        <span class="res-best">Best: ${bestScore}/100 • <span style="color:${repColor};font-weight:bold;">${repTxt}</span>${bonusTxt}${repeatNote}</span>
      </div>
      <div class="res-parts">
        ${partRow('Stop Accuracy', r.stopAccuracy, r.maxStop, fmtSignedM(r.stopOffsetM), r.weakestCategory === 'stopAccuracy')}
        ${partRow('Punctuality', r.punctuality, r.maxPunctuality, fmtSignedSec(r.timeDeltaSec), r.weakestCategory === 'punctuality')}
        ${partRow('Comfort', r.comfort, r.maxComfort, `${r.comfortPct}% smooth`, r.weakestCategory === 'comfort')}
        ${partRow('Line Discipline', r.discipline, r.maxDiscipline, discSummary, r.weakestCategory === 'discipline')}
      </div>
      ${fireNote}
      <div class="res-tip"><span class="callum-name">Callum:</span> ${r.callumTip}</div>
    `;

    this.setOpen(true);
  }

  public setOpen(open: boolean): void {
    if (this.isOpen === open) return;
    this.isOpen = open;
    this.root.classList.toggle('hidden', !open);
    this.onTogglePause(open);
  }

  public dispose(): void {
    this.isOpen = false;
    this.root.remove();
  }
}
