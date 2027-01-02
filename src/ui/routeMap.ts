import { createRouteSample, type RouteData } from '../world/routeData';
import type { SignalAspect } from '../world/operationsLogic';

/**
 * Interactive Vintage Parchment SVG Route Map of the entire 20.44 km Highland loop:
 *  - Shows all 5 stations, Glenmore & Kestrel viaducts, Ben Kestrel Spiral Tunnel, Snowy Summit & Fishing Harbour
 *  - Live moving locomotive marker & colorblind-safe signal tag
 */
export class RouteMapModal {
  public isOpen = false;
  private root: HTMLElement;
  private locoDot: SVGCircleElement;
  private locoRing: SVGCircleElement;
  private metaEl: HTMLElement;
  private route: RouteData;
  private colorblind = false;
  private minX = Infinity;
  private maxX = -Infinity;
  private minZ = Infinity;
  private maxZ = -Infinity;
  private onTogglePause?: (paused: boolean) => void;
  private onBackToHub?: () => void;
  private readonly scratchSample = createRouteSample();

  constructor(
    container: HTMLElement,
    route: RouteData,
    onTogglePause?: (paused: boolean) => void,
    onBackToHub?: () => void,
  ) {
    this.route = route;
    this.onTogglePause = onTogglePause;
    this.onBackToHub = onBackToHub;
    for (const sp of route.samples) {
      if (sp.pos.x < this.minX) this.minX = sp.pos.x;
      if (sp.pos.x > this.maxX) this.maxX = sp.pos.x;
      if (sp.pos.z < this.minZ) this.minZ = sp.pos.z;
      if (sp.pos.z > this.maxZ) this.maxZ = sp.pos.z;
    }

    const pad = 42;
    const W = 520;
    const H = 360;
    const mapX = (x: number) => this.projectX(x, W, pad);
    const mapY = (z: number) => this.projectY(z, H, pad);

    const pathD = route.samples
      .filter((_, i) => i % 16 === 0)
      .map((sp, i) => `${i === 0 ? 'M' : 'L'} ${mapX(sp.pos.x).toFixed(1)} ${mapY(sp.pos.z).toFixed(1)}`)
      .join(' ') + ' Z';

    const stationLabelOffsets: Record<string, { dx: number; dy: number; anchor: 'start' | 'end' | 'middle' }> = {
      cairn_moor: { dx: 0, dy: -12, anchor: 'middle' },
      pinecrest: { dx: -10, dy: 4, anchor: 'end' },
      kestrel_falls: { dx: -10, dy: 4, anchor: 'end' },
    };

    const stationMarks = route.stations.map((st) => {
      const sp = route.sampleAtS(st.s);
      const sx = mapX(sp.pos.x);
      const sy = mapY(sp.pos.z);
      const fill = st.isWaterStop ? '#2d6fa8' : '#8c261b';
      const rDot = st.isWaterStop ? 5 : 6;
      const lbl = st.isWaterStop ? `${st.short} (Water)` : st.name;
      const off = stationLabelOffsets[st.id] ?? (sx > W * 0.62
        ? { dx: -10, dy: 4, anchor: 'end' as const }
        : { dx: 9, dy: 4, anchor: 'start' as const });
      return `
        <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${rDot}" fill="${fill}" stroke="#f6edd4" stroke-width="2" />
        <text x="${(sx + off.dx).toFixed(1)}" y="${(sy + off.dy).toFixed(1)}" text-anchor="${off.anchor}" font-family="Georgia,serif" font-size="10.5" font-weight="bold" fill="#2d1a0a">${lbl}</text>
      `;
    }).join('');

    const landmarkMarks = [
      { label: 'Glenmore Viaduct', s: (route.viaducts[0].sStart + route.viaducts[0].sEnd) * 0.5, col: '#5c3c1c', dx: 8, dy: 4, anchor: 'start' as const },
      { label: 'Ben Kestrel Tunnel', s: (route.tunnel.sStart + route.tunnel.sEnd) * 0.5, col: '#3a3430', dx: 0, dy: 15, anchor: 'middle' as const },
      { label: 'Kestrel Viaduct', s: (route.viaducts[1].sStart + route.viaducts[1].sEnd) * 0.5, col: '#5c3c1c', dx: 8, dy: -8, anchor: 'middle' as const },
      { label: 'Snowy Summit', s: route.landmarks.summitS, col: '#2d5980', dx: -9, dy: 4, anchor: 'end' as const },
    ].map((lm) => {
      const sp = route.sampleAtS(lm.s);
      const lx = mapX(sp.pos.x);
      const ly = mapY(sp.pos.z);
      return `
        <rect x="${(lx - 4).toFixed(1)}" y="${(ly - 4).toFixed(1)}" width="8" height="8" fill="${lm.col}" stroke="#f6edd4" stroke-width="1.2" />
        <text x="${(lx + lm.dx).toFixed(1)}" y="${(ly + lm.dy).toFixed(1)}" text-anchor="${lm.anchor}" font-family="Georgia,serif" font-size="9.5" font-style="italic" fill="#4e341c">${lm.label}</text>
      `;
    }).join('');

    this.root = document.createElement('div');
    this.root.id = 'map-modal';
    this.root.className = 'brass-modal hidden';
    this.root.innerHTML = `
      <div class="modal-card panel modal-lg">
        <div class="modal-head">
          <div>
            <div class="modal-eyebrow">20.44 km Highland Loop</div>
            <h2 class="modal-title">Route Map</h2>
          </div>
          <div class="modal-head-actions">
            <span id="rm-meta" class="modal-badge">0.00 km</span>
            ${this.onBackToHub ? '<button id="rm-hub" class="brass-btn compact" type="button">Hub</button>' : ''}
            <button id="rm-close" class="brass-btn compact" type="button" aria-label="Close Route Map">Close</button>
          </div>
        </div>
        <div class="map-parchment">
          <svg class="map-svg" viewBox="0 0 ${W} ${H}">
            <rect width="${W}" height="${H}" fill="#efe3c4" stroke="#5c3c1c" stroke-width="3" rx="8" />
            <path d="${pathD}" fill="none" stroke="#47301b" stroke-width="4.5" stroke-linejoin="round" />
            <path d="${pathD}" fill="none" stroke="#d9bd7b" stroke-width="1.5" stroke-dasharray="6 5" />
            ${landmarkMarks}
            ${stationMarks}
            <circle id="rm-ring" cx="0" cy="0" r="11" fill="rgba(214,68,42,0.28)" stroke="#c92f22" stroke-width="1.8" />
            <circle id="rm-dot" cx="0" cy="0" r="5" fill="#d93221" stroke="#fff4d6" stroke-width="1.8" />
          </svg>
        </div>
      </div>
    `;
    container.appendChild(this.root);
    this.locoDot = this.root.querySelector('#rm-dot')!;
    this.locoRing = this.root.querySelector('#rm-ring')!;
    this.metaEl = this.root.querySelector('#rm-meta')!;
    this.root.querySelector('#rm-close')!.addEventListener('click', () => this.setOpen(false));
    this.root.querySelector('#rm-hub')?.addEventListener('click', () => {
      this.setOpen(false);
      this.onBackToHub?.();
    });
    this.root.addEventListener('click', (e) => { if (e.target === this.root) this.setOpen(false); });
  }

  private projectX(x: number, w = 520, pad = 42): number {
    return pad + ((x - this.minX) / (this.maxX - this.minX)) * (w - pad * 2);
  }

  private projectY(z: number, h = 360, pad = 42): number {
    return pad + ((z - this.minZ) / (this.maxZ - this.minZ)) * (h - pad * 2);
  }

  public setColorblind(on: boolean): void {
    this.colorblind = on;
  }

  public update(s: number, signalAspect?: SignalAspect): void {
    if (!this.isOpen) return;
    const sp = this.route.sampleAtSInto(s, this.scratchSample);
    const mx = this.projectX(sp.pos.x).toFixed(1);
    const my = this.projectY(sp.pos.z).toFixed(1);
    this.locoDot.setAttribute('cx', mx);
    this.locoDot.setAttribute('cy', my);
    this.locoRing.setAttribute('cx', mx);
    this.locoRing.setAttribute('cy', my);

    const sigTag = signalAspect
      ? (this.colorblind
          ? (signalAspect === 'green' ? 'CLR' : signalAspect === 'yellow' ? 'CAU' : 'STP')
          : signalAspect.toUpperCase())
      : 'CLR';
    this.metaEl.textContent = `${(s / 1000).toFixed(2)} km • Sig ${sigTag}`;
  }

  public setOpen(open: boolean): void {
    if (this.isOpen === open) return;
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
