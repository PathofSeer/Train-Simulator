import {
  LOCO_CATALOG,
  UPGRADE_CATALOG,
  getDiscountedCost,
  getDriverRank,
  type CareerSave,
  type LocoSpec,
  type UpgradeLevels,
} from '../career/runs';

export class DepotModal {
  public isOpen = false;
  private activeTab: 'upgrades' | 'locos' = 'upgrades';
  private root: HTMLElement;
  private bodyEl: HTMLElement;
  private poundsEl: HTMLElement;
  private tabUp: HTMLButtonElement;
  private tabLo: HTMLButtonElement;
  private onBuyUpgrade: (id: keyof UpgradeLevels) => void;
  private onBuyOrSelectLoco: (loco: LocoSpec) => void;
  private onTogglePause: (paused: boolean) => void;

  constructor(
    container: HTMLElement,
    opts: {
      onBuyUpgrade: (id: keyof UpgradeLevels) => void;
      onBuyOrSelectLoco: (loco: LocoSpec) => void;
      onTogglePause: (paused: boolean) => void;
    }
  ) {
    this.onBuyUpgrade = opts.onBuyUpgrade;
    this.onBuyOrSelectLoco = opts.onBuyOrSelectLoco;
    this.onTogglePause = opts.onTogglePause;

    this.root = document.createElement('div');
    this.root.id = 'depot-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="modal-card panel">
        <div class="modal-head">
          <div>
            <div class="modal-eyebrow">Highland Works & Sheds</div>
            <h2 class="modal-title">Locomotive Depot</h2>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span id="dp-pounds" class="modal-badge">£100</span>
            <button id="dp-close" class="brass-btn compact" type="button">Close</button>
          </div>
        </div>
        <div class="modal-tabs">
          <button id="dp-tab-up" class="brass-btn active" type="button">Upgrades</button>
          <button id="dp-tab-lo" class="brass-btn" type="button">Locomotives</button>
        </div>
        <div id="dp-body" class="modal-scroll"></div>
      </div>
    `;
    container.appendChild(this.root);
    this.bodyEl = this.root.querySelector('#dp-body')!;
    this.poundsEl = this.root.querySelector('#dp-pounds')!;
    this.tabUp = this.root.querySelector('#dp-tab-up')!;
    this.tabLo = this.root.querySelector('#dp-tab-lo')!;

    this.root.querySelector('#dp-close')!.addEventListener('click', () => this.setOpen(false));
    this.root.addEventListener('click', (e) => { if (e.target === this.root) this.setOpen(false); });
    this.tabUp.addEventListener('click', () => {
      this.activeTab = 'upgrades';
      this.tabUp.classList.add('active');
      this.tabLo.classList.remove('active');
      if (this.lastSave) this.render(this.lastSave, this.lastPounds);
    });
    this.tabLo.addEventListener('click', () => {
      this.activeTab = 'locos';
      this.tabLo.classList.add('active');
      this.tabUp.classList.remove('active');
      if (this.lastSave) this.render(this.lastSave, this.lastPounds);
    });
  }

  private lastSave: CareerSave | null = null;
  private lastPounds = 100;

  public render(save: CareerSave, pounds: number): void {
    this.lastSave = save;
    this.lastPounds = pounds;
    const rank = getDriverRank(save.reputation);
    const discTxt = rank.discountPct > 0 ? ` • -${rank.discountPct}%` : '';
    this.poundsEl.textContent = `${rank.title}${discTxt} • £${pounds}`;

    const priceLabel = (base: number, disc: number) =>
      disc < base ? `Buy £${disc} <small style="text-decoration:line-through;opacity:0.7;">£${base}</small>` : `Buy £${disc}`;

    if (this.activeTab === 'upgrades') {
      this.bodyEl.innerHTML = `<div class="log-runs-grid">${UPGRADE_CATALOG.map((u) => {
        const lvl = save.upgrades[u.id] ?? 0;
        const max = lvl >= 3;
        const baseCost = max ? 0 : u.costs[lvl];
        const cost = max ? 0 : getDiscountedCost(baseCost, save.reputation);
        const canBuy = !max && pounds >= cost;
        return `
          <div class="log-run-card">
            <div class="log-run-top">
              <div>
                <strong>${u.name}</strong> <span class="medal-tag gold">Lv ${lvl}/3</span>
                <div class="log-run-desc" style="margin:2px 0 0;color:#b8efc0;">Pro: ${u.desc}</div>
                ${u.tradeOff ? `<div class="log-run-desc" style="margin:2px 0 0;color:#f3c485;">Trade-off: ${u.tradeOff}</div>` : ''}
              </div>
              <button class="brass-btn${canBuy ? ' active' : ''}" data-upg="${u.id}" ${max || !canBuy ? 'disabled' : ''} type="button">
                ${max ? 'MAX' : priceLabel(baseCost, cost)}
              </button>
            </div>
          </div>
        `;
      }).join('')}</div>`;

      this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-upg]').forEach((btn) => {
        btn.addEventListener('click', () => this.onBuyUpgrade(btn.dataset.upg as keyof UpgradeLevels));
      });
    } else {
      this.bodyEl.innerHTML = `<div class="log-runs-grid">${LOCO_CATALOG.map((l) => {
        const owned = save.ownedLocos.includes(l.id);
        const active = save.activeLocoId === l.id;
        const cost = getDiscountedCost(l.cost, save.reputation);
        const canBuy = !owned && pounds >= cost;
        const swatch = `#${l.boilerHex.toString(16).padStart(6, '0')}`;
        return `
          <div class="log-run-card">
            <div class="log-run-top">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="width:18px;height:18px;border-radius:50%;background:${swatch};border:2px solid #e6c16a;flex-shrink:0;"></span>
                <div>
                  <strong>${l.name}</strong>
                  <div class="log-run-sub">${l.wheelArr}${l.speedBonusMPH ? ` • +${l.speedBonusMPH} MPH` : ''}</div>
                </div>
              </div>
              <button class="brass-btn${active || canBuy ? ' active' : ''}" data-loco="${l.id}" ${!owned && !canBuy ? 'disabled' : ''} type="button">
                ${active ? 'Active' : owned ? 'Select' : priceLabel(l.cost, cost)}
              </button>
            </div>
            <p class="log-run-desc">${l.desc}</p>
          </div>
        `;
      }).join('')}</div>`;

      this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-loco]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const loco = LOCO_CATALOG.find((x) => x.id === btn.dataset.loco);
          if (loco) this.onBuyOrSelectLoco(loco);
        });
      });
    }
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
