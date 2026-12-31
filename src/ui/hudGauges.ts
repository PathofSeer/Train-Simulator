import type { GradientStripSample } from '../game/scoring';
import type { HorizonMarker } from '../world/operationsLogic';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/**
 * Tiny dirty-checked DOM write helpers preventing redundant layout/style churn inside rAF.
 */
export function setText(el: Element, value: string): void {
  if (el.textContent !== value) el.textContent = value;
}

export function setClassName(el: Element, cls: string): void {
  if (el.className !== cls) el.className = cls;
}

export function setWidthPct(el: HTMLElement, pct: number): void {
  const next = `${Math.round(pct)}%`;
  if (el.style.width !== next) el.style.width = next;
}

export function setInputValue(el: HTMLInputElement, value: string): void {
  if (el.value !== value) el.value = value;
}

function setAttr(el: Element, name: string, val: string): void {
  if (el.getAttribute(name) !== val) el.setAttribute(name, val);
}

// ---------------------------------------------------------------------------
// Pure Node-safe geometry & layout helpers (imported directly in tests/)
// ---------------------------------------------------------------------------

export const SPEED_ARC_MIN_DEG = -135;
export const SPEED_ARC_MAX_DEG = 135;
export const SPEED_ARC_MAX_MPH = 85;

export interface SpeedArcAngles {
  speedDeg: number;
  limitDeg: number;
  dangerStartDeg: number;
  dangerEndDeg: number;
  speedFrac: number;
  limitFrac: number;
  overspeeding: boolean;
}

export function computeSpeedArcAngles(
  speedMPH: number,
  limitMPH: number,
  maxMPH = SPEED_ARC_MAX_MPH,
): SpeedArcAngles {
  const safeMax = Math.max(1, maxMPH);
  const speedFrac = Math.max(0, Math.min(1, speedMPH / safeMax));
  const limitFrac = Math.max(0, Math.min(1, limitMPH / safeMax));
  const span = SPEED_ARC_MAX_DEG - SPEED_ARC_MIN_DEG;
  const speedDeg = SPEED_ARC_MIN_DEG + speedFrac * span;
  const limitDeg = SPEED_ARC_MIN_DEG + limitFrac * span;
  return {
    speedDeg,
    limitDeg,
    dangerStartDeg: limitDeg,
    dangerEndDeg: SPEED_ARC_MAX_DEG,
    speedFrac,
    limitFrac,
    overspeeding: speedMPH > limitMPH + 3,
  };
}

export interface MobileHudLayout {
  paddleW: number;
  paddleH: number;
  speedArcSize: number;
  actionBtnH: number;
  centerGapPx: number;
  overlapsHorizontally: boolean;
}

export function computeMobileHudLayout(viewportW: number, viewportH: number): MobileHudLayout {
  const paddleW = 52;
  const paddleH = Math.min(164, Math.max(124, Math.round(viewportH * 0.19)));
  const edgePad = 6;
  const speedArcSize = viewportW <= 420 ? 112 : 148;
  const actionBtnH = 44;
  const centerGapPx = viewportW - (edgePad + paddleW) * 2;
  return {
    paddleW,
    paddleH,
    speedArcSize,
    actionBtnH,
    centerGapPx,
    overlapsHorizontally: centerGapPx < speedArcSize + 12,
  };
}

export interface CruiseFadeInput {
  absSpeedMPH: number;
  idleSec: number;
  isPaused: boolean;
  pointerOverChrome: boolean;
  hasActiveWarning: boolean;
  hasActiveApproachOrPrompt: boolean;
}

/**
 * Pure helper controlling top-right chrome dimming during steady open-line cruising.
 */
export function shouldCruiseAutoFade(input: CruiseFadeInput): boolean {
  if (input.isPaused || input.pointerOverChrome || input.hasActiveWarning || input.hasActiveApproachOrPrompt) {
    return false;
  }
  return input.absSpeedMPH > 8 && input.idleSec >= 3.5;
}

function polarToXY(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + Math.cos(rad) * r, cy + Math.sin(rad) * r];
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const delta = Math.min(359.5, endDeg - startDeg);
  if (delta <= 0.25) return '';
  const [x0, y0] = polarToXY(cx, cy, r, startDeg);
  const [x1, y1] = polarToXY(cx, cy, r, startDeg + delta);
  const large = delta > 180 ? 1 : 0;
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

// ---------------------------------------------------------------------------
// Modern 1936 Curved Brass Speed & Redline Arc (148x148 desktop, 112x112 mobile)
// ---------------------------------------------------------------------------

export interface SpeedArcHandle {
  svg: SVGSVGElement;
  speedFill: SVGElement;
  dangerArc: SVGElement;
  limitNotch: SVGElement;
  limitText: SVGTextElement;
  throttleArc: SVGElement;
  redlineArc: SVGElement;
  brakeArc: SVGElement;
  numeral: SVGTextElement;
  statusText: SVGTextElement;
  lastLimit: number;
  lastStateKey: string;
}

export function buildSpeedArcSVG(svg: SVGSVGElement): SpeedArcHandle {
  svg.innerHTML = '';
  const cx = 80;
  const cy = 80;

  const defs = svgEl('defs', {});
  const speedG = svgEl('linearGradient', { id: 'spdArcGrad', x1: '0%', y1: '100%', x2: '100%', y2: '0%' });
  speedG.append(
    svgEl('stop', { offset: '0%', 'stop-color': '#c5973e' }),
    svgEl('stop', { offset: '65%', 'stop-color': '#f5d88e' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#fff1c2' }),
  );
  defs.appendChild(speedG);

  const glowF = svgEl('filter', { id: 'arcGlow', x: '-20%', y: '-20%', width: '140%', height: '140%' });
  glowF.appendChild(svgEl('feGaussianBlur', { stdDeviation: '2.2', result: 'blur' }));
  const feMerge = svgEl('feMerge', {});
  feMerge.append(svgEl('feMergeNode', { in: 'blur' }), svgEl('feMergeNode', { in: 'SourceGraphic' }));
  glowF.appendChild(feMerge);
  defs.appendChild(glowF);
  svg.appendChild(defs);

  // Smoked-glass circular backdrop
  svg.appendChild(svgEl('circle', {
    cx, cy, r: 76,
    fill: 'rgba(14, 10, 7, 0.72)',
    stroke: 'rgba(197, 151, 62, 0.36)',
    'stroke-width': 1.2,
  }));

  // Outer Brake Air / Heat track & fill (r=71)
  svg.appendChild(svgEl('path', {
    d: describeArc(cx, cy, 71, SPEED_ARC_MIN_DEG, SPEED_ARC_MAX_DEG),
    fill: 'none', stroke: 'rgba(255, 255, 255, 0.08)', 'stroke-width': 4.5, 'stroke-linecap': 'round',
  }));
  const brakeArc = svgEl('path', {
    d: '', fill: 'none', stroke: '#e0664a', 'stroke-width': 4.5, 'stroke-linecap': 'round',
    class: 'arc-brake',
  });
  svg.appendChild(brakeArc);

  // Main Speed track (r=58)
  svg.appendChild(svgEl('path', {
    d: describeArc(cx, cy, 58, SPEED_ARC_MIN_DEG, SPEED_ARC_MAX_DEG),
    fill: 'none', stroke: 'rgba(255, 255, 255, 0.12)', 'stroke-width': 10, 'stroke-linecap': 'round',
  }));

  // Danger arc from current limit to max MPH
  const dangerArc = svgEl('path', {
    d: '', fill: 'none', stroke: 'rgba(220, 52, 42, 0.55)', 'stroke-width': 10, 'stroke-linecap': 'butt',
    class: 'arc-danger',
  });
  svg.appendChild(dangerArc);

  // Live speed fill arc
  const speedFill = svgEl('path', {
    d: '', fill: 'none', stroke: 'url(#spdArcGrad)', 'stroke-width': 8.5, 'stroke-linecap': 'round',
    class: 'arc-speed',
  });
  svg.appendChild(speedFill);

  // Minor ticks every 10 MPH
  for (let mph = 0; mph <= SPEED_ARC_MAX_MPH; mph += 10) {
    const a = SPEED_ARC_MIN_DEG + (mph / SPEED_ARC_MAX_MPH) * (SPEED_ARC_MAX_DEG - SPEED_ARC_MIN_DEG);
    const [x0, y0] = polarToXY(cx, cy, 51.5, a);
    const [x1, y1] = polarToXY(cx, cy, 54.5, a);
    svg.appendChild(svgEl('line', {
      x1: x0.toFixed(1), y1: y0.toFixed(1), x2: x1.toFixed(1), y2: y1.toFixed(1),
      stroke: 'rgba(244, 235, 210, 0.32)', 'stroke-width': mph % 20 === 0 ? 1.5 : 0.9,
    }));
  }

  // Inner Throttle / Redline Overdrive track & arcs (r=44)
  svg.appendChild(svgEl('path', {
    d: describeArc(cx, cy, 44, SPEED_ARC_MIN_DEG, SPEED_ARC_MAX_DEG),
    fill: 'none', stroke: 'rgba(255, 255, 255, 0.08)', 'stroke-width': 4.5, 'stroke-linecap': 'round',
  }));
  const throttleArc = svgEl('path', {
    d: '', fill: 'none', stroke: '#f0be52', 'stroke-width': 4.5, 'stroke-linecap': 'round',
  });
  svg.appendChild(throttleArc);
  const redlineArc = svgEl('path', {
    d: '', fill: 'none', stroke: '#ff3b30', 'stroke-width': 5.5, 'stroke-linecap': 'round',
    filter: 'url(#arcGlow)', class: 'arc-redline', display: 'none',
  });
  svg.appendChild(redlineArc);

  // Speed limit radial notch
  const limitNotch = svgEl('line', {
    x1: cx, y1: cy, x2: cx, y2: cy,
    stroke: '#fff7e0', 'stroke-width': 2.6, 'stroke-linecap': 'round',
  });
  svg.appendChild(limitNotch);

  const limitText = svgEl('text', {
    x: cx, y: 141, 'text-anchor': 'middle',
    'font-family': "var(--font-ui)", 'font-size': 10, 'font-weight': 'bold', fill: '#f5d88e',
  }) as SVGTextElement;
  limitText.textContent = 'LIM 20';
  svg.appendChild(limitText);

  // Center digital readout
  const numeral = svgEl('text', {
    x: cx, y: 88, 'text-anchor': 'middle',
    'font-family': "var(--font-ui)", 'font-size': 38, 'font-weight': 'bold',
    fill: '#fff6de', style: 'font-variant-numeric: tabular-nums;',
  }) as SVGTextElement;
  numeral.textContent = '0';
  svg.appendChild(numeral);

  const unit = svgEl('text', {
    x: cx, y: 105, 'text-anchor': 'middle',
    'font-family': "var(--font-ui)", 'font-size': 10, 'font-weight': 'bold',
    'letter-spacing': '0.16em', fill: '#d6b672',
  });
  unit.textContent = 'MPH';
  svg.appendChild(unit);

  const statusText = svgEl('text', {
    x: cx, y: 120, 'text-anchor': 'middle',
    'font-family': "var(--font-ui)", 'font-size': 9, 'font-weight': 'bold',
    'letter-spacing': '0.12em', fill: '#ff6b5e',
  }) as SVGTextElement;
  statusText.textContent = '';
  svg.appendChild(statusText);

  return {
    svg,
    speedFill,
    dangerArc,
    limitNotch,
    limitText,
    throttleArc,
    redlineArc,
    brakeArc,
    numeral,
    statusText,
    lastLimit: -1,
    lastStateKey: '',
  };
}

export interface SpeedArcUpdate {
  speedMPH: number;
  limitMPH: number;
  regulator: number;
  brakeCylinderPSI: number;
  overdriveActive: boolean;
  setBackActive: boolean;
  lowAirWarn: boolean;
  emergencyBrake: boolean;
}

export function updateSpeedArc(h: SpeedArcHandle, u: SpeedArcUpdate): void {
  const ang = computeSpeedArcAngles(u.speedMPH, u.limitMPH, SPEED_ARC_MAX_MPH);
  const cx = 80;
  const cy = 80;

  setAttr(h.speedFill, 'd', describeArc(cx, cy, 58, SPEED_ARC_MIN_DEG, ang.speedDeg));
  if (ang.overspeeding) {
    setAttr(h.speedFill, 'stroke', '#ff4f42');
  } else if (u.overdriveActive) {
    setAttr(h.speedFill, 'stroke', '#ff8e54');
  } else {
    setAttr(h.speedFill, 'stroke', 'url(#spdArcGrad)');
  }

  if (u.limitMPH !== h.lastLimit) {
    h.lastLimit = u.limitMPH;
    setAttr(h.dangerArc, 'd', describeArc(cx, cy, 58, ang.dangerStartDeg, ang.dangerEndDeg));
    const [nx0, ny0] = polarToXY(cx, cy, 51, ang.limitDeg);
    const [nx1, ny1] = polarToXY(cx, cy, 65, ang.limitDeg);
    setAttr(h.limitNotch, 'x1', nx0.toFixed(1));
    setAttr(h.limitNotch, 'y1', ny0.toFixed(1));
    setAttr(h.limitNotch, 'x2', nx1.toFixed(1));
    setAttr(h.limitNotch, 'y2', ny1.toFixed(1));
    setText(h.limitText, `LIM ${Math.round(u.limitMPH)}`);
  }

  const thrFrac = Math.max(0, Math.min(1, u.regulator));
  const thrSpan = SPEED_ARC_MAX_DEG - SPEED_ARC_MIN_DEG;
  const thrEnd = SPEED_ARC_MIN_DEG + thrFrac * thrSpan * (u.overdriveActive ? 0.88 : 0.88);
  setAttr(h.throttleArc, 'd', describeArc(cx, cy, 44, SPEED_ARC_MIN_DEG, thrEnd));
  setAttr(h.throttleArc, 'stroke', u.overdriveActive ? '#ff8b3d' : '#f0be52');

  if (u.overdriveActive) {
    setAttr(h.redlineArc, 'd', describeArc(cx, cy, 44, SPEED_ARC_MIN_DEG + 0.86 * thrSpan, SPEED_ARC_MAX_DEG));
    h.redlineArc.removeAttribute('display');
  } else {
    setAttr(h.redlineArc, 'display', 'none');
  }

  const brkFrac = Math.max(0, Math.min(1, u.brakeCylinderPSI / 72));
  const brkEnd = SPEED_ARC_MIN_DEG + brkFrac * thrSpan;
  setAttr(h.brakeArc, 'd', describeArc(cx, cy, 71, SPEED_ARC_MIN_DEG, brkEnd));
  setAttr(h.brakeArc, 'stroke', u.lowAirWarn ? '#ffc93d' : u.emergencyBrake ? '#ff2f21' : '#e0664a');

  setText(h.numeral, String(Math.round(u.speedMPH)));

  const status = u.emergencyBrake
    ? 'E-STOP'
    : u.overdriveActive
      ? 'REDLINE'
      : ang.overspeeding
        ? 'OVERSPEED'
        : u.setBackActive
          ? 'SET BACK'
          : '';
  setText(h.statusText, status);
  const stateKey = `${ang.overspeeding ? 1 : 0}|${u.overdriveActive ? 1 : 0}|${u.lowAirWarn ? 1 : 0}`;
  if (stateKey !== h.lastStateKey) {
    h.lastStateKey = stateKey;
    h.svg.classList.toggle('is-overspeed', ang.overspeeding);
    h.svg.classList.toggle('is-overdrive', u.overdriveActive);
    h.svg.classList.toggle('is-low-air', u.lowAirWarn);
  }
}

// ---------------------------------------------------------------------------
// Compact Circular Radial Resource Rings (PSI, COAL, WATER, SAND/AIR)
// ---------------------------------------------------------------------------

export type RadialRingIcon = 'psi' | 'coal' | 'water' | 'sand';

export interface RadialRingHandle {
  svg: SVGSVGElement;
  fillArc: SVGElement;
  subArc: SVGElement | null;
  valText: SVGTextElement;
  iconEl: SVGElement;
  lastKey: string;
}

const RING_ICONS: Record<RadialRingIcon, string> = {
  psi: 'M12 3a9 9 0 1 0 9 9h-2a7 7 0 1 1-7-7V3zm1 4h-2v5l3.5 3.5 1.4-1.4L13 11.2V7z',
  coal: 'M12 2c.7 3.6 4.2 5.4 4.2 9.4A4.8 4.8 0 0 1 12 16a4.8 4.8 0 0 1-4.8-4.8c0-2 1-3.8 2.2-5 .3 1.4 1.1 2.2 2 2.4-.2-2.2.2-4.6.6-6.6zM6 19.5c0-1.1 2.7-2 6-2s6 .9 6 2S15.3 21.5 12 21.5s-6-.9-6-2z',
  water: 'M12 2.5C8.5 7.5 6 10.6 6 14a6 6 0 0 0 12 0c0-3.4-2.5-6.5-6-11.5z',
  sand: 'M12 3l8 16H4L12 3zm-1 6v4h2V9h-2zm0 6v2h2v-2h-2z',
};

export function buildRadialRingSVG(
  svg: SVGSVGElement,
  icon: RadialRingIcon,
  color: string,
  hasSubArc = false,
): RadialRingHandle {
  svg.innerHTML = '';
  const cx = 24;
  const cy = 24;
  const r = 19;

  svg.appendChild(svgEl('circle', {
    cx, cy, r: 22.5,
    fill: 'rgba(14, 10, 7, 0.72)',
    stroke: 'rgba(197, 151, 62, 0.28)',
    'stroke-width': 1,
  }));
  svg.appendChild(svgEl('path', {
    d: describeArc(cx, cy, r, -135, 135),
    fill: 'none', stroke: 'rgba(255, 255, 255, 0.14)', 'stroke-width': 3.5, 'stroke-linecap': 'round',
  }));
  const fillArc = svgEl('path', {
    d: '', fill: 'none', stroke: color, 'stroke-width': 3.5, 'stroke-linecap': 'round',
  });
  svg.appendChild(fillArc);

  let subArc: SVGElement | null = null;
  if (hasSubArc) {
    svg.appendChild(svgEl('path', {
      d: describeArc(cx, cy, 14.5, -135, 135),
      fill: 'none', stroke: 'rgba(255, 255, 255, 0.09)', 'stroke-width': 2, 'stroke-linecap': 'round',
    }));
    subArc = svgEl('path', {
      d: '', fill: 'none', stroke: '#89d4ff', 'stroke-width': 2, 'stroke-linecap': 'round',
    });
    svg.appendChild(subArc);
  }

  const iconEl = svgEl('path', {
    d: RING_ICONS[icon],
    fill: color,
    transform: 'translate(16.8, 10) scale(0.60)',
    opacity: 0.92,
  });
  svg.appendChild(iconEl);

  const valText = svgEl('text', {
    x: cx, y: 34.0, 'text-anchor': 'middle',
    'font-family': "var(--font-ui)", 'font-size': hasSubArc ? 8.0 : 9.0, 'font-weight': 'bold',
    fill: '#f7edd5', style: 'font-variant-numeric: tabular-nums;',
  }) as SVGTextElement;
  valText.textContent = '--';
  svg.appendChild(valText);

  return { svg, fillArc, subArc, valText, iconEl, lastKey: '' };
}

export function updateRadialRing(
  h: RadialRingHandle,
  fracRaw: number,
  label: string,
  color: string,
  warn = false,
  subFracRaw?: number,
  subColor?: string,
): void {
  const frac = Math.max(0, Math.min(1, fracRaw));
  const endDeg = -135 + frac * 270;
  setAttr(h.fillArc, 'd', describeArc(24, 24, 19, -135, endDeg));
  setAttr(h.fillArc, 'stroke', color);
  setAttr(h.iconEl, 'fill', color);
  if (h.subArc && subFracRaw !== undefined) {
    const sf = Math.max(0, Math.min(1, subFracRaw));
    setAttr(h.subArc, 'd', describeArc(24, 24, 14.5, -135, -135 + sf * 270));
    if (subColor) setAttr(h.subArc, 'stroke', subColor);
  }
  setText(h.valText, label);
  const key = warn ? 'w' : 'n';
  if (key !== h.lastKey) {
    h.lastKey = key;
    h.svg.classList.toggle('is-warn', warn);
  }
}

// ---------------------------------------------------------------------------
// Pro Steam Cutoff & Damper Micro-Arcs
// ---------------------------------------------------------------------------

export interface ProMicroArcHandle {
  fillArc: SVGElement;
  valText: SVGTextElement;
  tagText: SVGTextElement;
  svg: SVGSVGElement;
}

export function buildProMicroArcSVG(svg: SVGSVGElement, tag: string, color: string): ProMicroArcHandle {
  svg.innerHTML = '';
  svg.appendChild(svgEl('circle', {
    cx: 22, cy: 22, r: 20,
    fill: 'rgba(14, 10, 7, 0.72)', stroke: 'rgba(197, 151, 62, 0.34)', 'stroke-width': 1,
  }));
  svg.appendChild(svgEl('path', {
    d: describeArc(22, 22, 16, -130, 130),
    fill: 'none', stroke: 'rgba(255, 255, 255, 0.14)', 'stroke-width': 3.2, 'stroke-linecap': 'round',
  }));
  const fillArc = svgEl('path', {
    d: '', fill: 'none', stroke: color, 'stroke-width': 3.2, 'stroke-linecap': 'round',
  });
  svg.appendChild(fillArc);
  const valText = svgEl('text', {
    x: 22, y: 24, 'text-anchor': 'middle',
    'font-family': "var(--font-ui)", 'font-size': 9.5, 'font-weight': 'bold',
    fill: '#f7edd5', style: 'font-variant-numeric: tabular-nums;',
  }) as SVGTextElement;
  valText.textContent = '--';
  svg.appendChild(valText);
  const tagText = svgEl('text', {
    x: 22, y: 34, 'text-anchor': 'middle',
    'font-family': "var(--font-ui)", 'font-size': 7.5, 'font-weight': 'bold',
    'letter-spacing': '0.06em', fill: '#d6b672',
  }) as SVGTextElement;
  tagText.textContent = tag;
  svg.appendChild(tagText);
  return { svg, fillArc, valText, tagText };
}

export function updateProMicroArc(
  h: ProMicroArcHandle,
  fracRaw: number,
  label: string,
  tag: string,
  color: string,
  highlight = false,
): void {
  const frac = Math.max(0, Math.min(1, fracRaw));
  setAttr(h.fillArc, 'd', describeArc(22, 22, 16, -130, -130 + frac * 260));
  setAttr(h.fillArc, 'stroke', color);
  setText(h.valText, label);
  setText(h.tagText, tag);
  h.svg.classList.toggle('is-groove', highlight);
}

// ---------------------------------------------------------------------------
// Top-Center 1.5 km Horizon Ribbon (cached SVG nodes — zero innerHTML churn)
// ---------------------------------------------------------------------------

export interface HorizonRibbonHandle {
  svg: SVGSVGElement;
  rects: SVGRectElement[];
  cache: string[];
  markerPool: Array<{ g: SVGGElement; badge: SVGElement; txt: SVGTextElement; dot: SVGElement }>;
  ghostPip: SVGGElement;
  lastGhostX: string;
}

const RIBBON_W = 220;
const RIBBON_RANGE_M = 1500;
const MARKER_POOL_SIZE = 8;

export function createHorizonRibbon(svg: SVGSVGElement, maxBars = 15): HorizonRibbonHandle {
  svg.innerHTML = '';
  svg.appendChild(svgEl('line', {
    x1: 0, y1: 16, x2: RIBBON_W, y2: 16,
    stroke: 'rgba(243,210,133,0.32)', 'stroke-width': 0.9,
  }));
  const rects: SVGRectElement[] = [];
  const cache: string[] = [];
  for (let i = 0; i < maxBars; i++) {
    const r = svgEl('rect', { x: 0, y: 16, width: 0, height: 0, rx: 1, fill: '#72b86a' }) as SVGRectElement;
    svg.appendChild(r);
    rects.push(r);
    cache.push('');
  }

  const markerPool: HorizonRibbonHandle['markerPool'] = [];
  for (let i = 0; i < MARKER_POOL_SIZE; i++) {
    const g = svgEl('g', { display: 'none' }) as SVGGElement;
    const badge = svgEl('rect', { x: -12, y: 0, width: 24, height: 10, rx: 3, fill: '#b83226' });
    const dot = svgEl('circle', { cx: 0, cy: 16, r: 3.4, fill: '#4dff7e', stroke: '#100c08', 'stroke-width': 0.9 });
    const txt = svgEl('text', {
      x: 0, y: 7.5, 'text-anchor': 'middle',
      'font-family': "var(--font-ui)", 'font-size': 7.5, 'font-weight': 'bold', fill: '#fff5e6',
    }) as SVGTextElement;
    g.append(badge, dot, txt);
    svg.appendChild(g);
    markerPool.push({ g, badge, txt, dot });
  }

  const ghostPip = svgEl('g', { display: 'none', transform: 'translate(0, 0)' }) as SVGGElement;
  ghostPip.appendChild(svgEl('line', {
    x1: 0, y1: 1, x2: 0, y2: 25,
    stroke: '#7ce8ff', 'stroke-width': 1.3, 'stroke-dasharray': '2,2', opacity: 0.9,
  }));
  ghostPip.appendChild(svgEl('polygon', {
    points: '0,2 4,7 0,12 -4,7',
    fill: '#7ce8ff', stroke: '#ffe799', 'stroke-width': 0.9,
  }));
  svg.appendChild(ghostPip);
  return { svg, rects, cache, markerPool, ghostPip, lastGhostX: 'hidden' };
}

export function updateHorizonRibbon(
  handle: HorizonRibbonHandle,
  bars: GradientStripSample[],
  markers: HorizonMarker[],
  pbGhostDistAheadM?: number | null,
): void {
  const count = bars.length;
  const bw = RIBBON_W / Math.max(1, count);
  for (let i = 0; i < handle.rects.length; i++) {
    const rect = handle.rects[i];
    if (i >= count) {
      if (handle.cache[i] !== 'hidden') {
        handle.cache[i] = 'hidden';
        rect.setAttribute('display', 'none');
      }
      continue;
    }
    const bar = bars[i];
    const g = bar.gradePct;
    const mag = Math.min(9.5, Math.max(1.8, Math.abs(g) * 3.6));
    const x = (i * bw + 0.6).toFixed(1);
    const w = Math.max(1, bw - 1.2).toFixed(1);
    const y = (g >= 0 ? 16 - mag : 16).toFixed(1);
    const h = mag.toFixed(1);
    const fill = bar.isStop
      ? '#5eff87'
      : bar.inTunnel
        ? '#8f849c'
        : bar.onBridge
          ? '#7fd8ff'
          : Math.abs(g) >= 2.2
            ? '#e05a47'
            : g > 0.35
              ? '#e6b84d'
              : '#72b86a';
    const sig = `${x}|${y}|${w}|${h}|${fill}`;
    if (sig !== handle.cache[i]) {
      handle.cache[i] = sig;
      rect.removeAttribute('display');
      rect.setAttribute('x', x);
      rect.setAttribute('y', y);
      rect.setAttribute('width', w);
      rect.setAttribute('height', h);
      rect.setAttribute('fill', fill);
    }
  }

  for (let i = 0; i < handle.markerPool.length; i++) {
    const slot = handle.markerPool[i];
    const m = markers[i];
    if (!m) {
      setAttr(slot.g, 'display', 'none');
      continue;
    }
    const mx = Math.max(8, Math.min(RIBBON_W - 8, (m.distM / RIBBON_RANGE_M) * RIBBON_W));
    slot.g.removeAttribute('display');
    setAttr(slot.g, 'transform', `translate(${mx.toFixed(1)}, 0)`);
    if (m.kind === 'signal') {
      setAttr(slot.badge, 'display', 'none');
      setAttr(slot.txt, 'display', 'none');
      slot.dot.removeAttribute('display');
      const col = m.aspect === 'red' ? '#ff3b30' : m.aspect === 'yellow' ? '#ffc93d' : '#4dff7e';
      setAttr(slot.dot, 'fill', col);
    } else {
      setAttr(slot.dot, 'display', 'none');
      slot.badge.removeAttribute('display');
      slot.txt.removeAttribute('display');
      const bg = m.kind === 'speed_drop'
        ? '#b83226'
        : m.kind === 'stop'
          ? '#247840'
          : m.kind === 'mail'
            ? '#9a6b1b'
            : m.kind === 'viaduct'
              ? '#2e688a'
              : '#574f63';
      setAttr(slot.badge, 'fill', bg);
      const lbl = m.label ?? '';
      const bwTag = Math.max(12, lbl.length * 5.2 + 5);
      setAttr(slot.badge, 'width', bwTag.toFixed(1));
      setAttr(slot.badge, 'x', (-bwTag / 2).toFixed(1));
      setText(slot.txt, lbl);
    }
  }

  if (
    pbGhostDistAheadM !== null
    && pbGhostDistAheadM !== undefined
    && Number.isFinite(pbGhostDistAheadM)
    && pbGhostDistAheadM >= -150
    && pbGhostDistAheadM <= RIBBON_RANGE_M
  ) {
    const gx = Math.max(3, Math.min(RIBBON_W - 3, (pbGhostDistAheadM / RIBBON_RANGE_M) * RIBBON_W)).toFixed(1);
    if (gx !== handle.lastGhostX) {
      handle.lastGhostX = gx;
      handle.ghostPip.removeAttribute('display');
      handle.ghostPip.setAttribute('transform', `translate(${gx}, 0)`);
    }
  } else if (handle.lastGhostX !== 'hidden') {
    handle.lastGhostX = 'hidden';
    handle.ghostPip.setAttribute('display', 'none');
  }
}

// ---------------------------------------------------------------------------
// Prioritized Single Critical Alert Pill Resolver (pure, Node-safe)
// ---------------------------------------------------------------------------

export type PrimaryAlertKind = 'bad' | 'warn' | 'prompt' | 'info';

export interface PrimaryAlertInput {
  fusiblePlugBlown: boolean;
  inScriptedLevel: boolean;
  dryCrownSec: number;
  slipActive: boolean;
  sandersOn: boolean;
  criticalWater: boolean;
  waterGlassPct: number;
  lowWaterWarn: boolean;
  lowAirWarn: boolean;
  activePromptText: string | null;
  mailApproachText: string | null;
  onboardingText: string | null;
}

export interface PrimaryAlertResult {
  id:
    | 'fusible_plug'
    | 'dry_crown'
    | 'wheelslip'
    | 'crit_water'
    | 'low_water'
    | 'low_air'
    | 'prompt'
    | 'mail'
    | 'onboarding';
  kind: PrimaryAlertKind;
  text: string;
  isCritical: boolean;
}

/**
 * Resolves at most ONE pill for `#alert-pill` directly beneath `#horizon-bar`.
 * Priority: Fusible Plug > Dry Crown > Wheelslip > Critical/Low Water > Low Air > Prompt > Mail > Onboarding.
 */
export function selectPrimaryHudAlert(inp: PrimaryAlertInput): PrimaryAlertResult | null {
  if (inp.fusiblePlugBlown) {
    return {
      id: 'fusible_plug',
      kind: 'bad',
      text: inp.inScriptedLevel
        ? 'FUSIBLE PLUG BLOWN — Boiler crown sheet ran dry!'
        : 'FUSIBLE PLUG BLOWN — Tap Repair to re-tube boiler',
      isCritical: true,
    };
  }
  if (inp.dryCrownSec > 0.25) {
    return {
      id: 'dry_crown',
      kind: 'bad',
      text: 'CROWN SHEET EXPOSED — Open Water Injector [I] NOW!',
      isCritical: true,
    };
  }
  if (inp.slipActive) {
    return {
      id: 'wheelslip',
      kind: 'warn',
      text: inp.sandersOn
        ? 'SANDING RAILS — Easing wheelslip…'
        : 'WHEELSLIP! Ease throttle or hold Sand [X]',
      isCritical: true,
    };
  }
  if (inp.criticalWater || inp.waterGlassPct < 10) {
    return {
      id: 'crit_water',
      kind: 'bad',
      text: 'CRITICAL LOW WATER — Open Injector [I] now!',
      isCritical: true,
    };
  }
  if (inp.lowWaterWarn || inp.waterGlassPct < 20) {
    return {
      id: 'low_water',
      kind: 'warn',
      text: 'Low water glass (<20%) — open Injector [I]',
      isCritical: true,
    };
  }
  if (inp.lowAirWarn) {
    return {
      id: 'low_air',
      kind: 'warn',
      text: 'LOW AIR (<75 PSI) — release brake to recharge',
      isCritical: true,
    };
  }
  if (inp.activePromptText) {
    return { id: 'prompt', kind: 'prompt', text: inp.activePromptText, isCritical: false };
  }
  if (inp.mailApproachText) {
    return { id: 'mail', kind: 'prompt', text: inp.mailApproachText, isCritical: false };
  }
  if (inp.onboardingText) {
    return { id: 'onboarding', kind: 'info', text: inp.onboardingText, isCritical: false };
  }
  return null;
}

