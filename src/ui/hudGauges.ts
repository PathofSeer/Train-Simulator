import type { GradientStripSample } from '../game/scoring';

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

export interface BrassGaugeHandle {
  needle: SVGElement;
  readout: SVGTextElement;
  minDeg: number;
  maxDeg: number;
  maxVal: number;
  lastDeg: string;
  lastText: string;
}

export function buildBrassGaugeSVG(
  svg: SVGSVGElement,
  label: string,
  unit: string,
  maxVal: number,
  dangerFrom?: number,
  majorStep = 20
): BrassGaugeHandle {
  svg.innerHTML = '';

  const defs = svgEl('defs', {});
  const bezelG = svgEl('linearGradient', { id: `bg_${label}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
  bezelG.append(
    svgEl('stop', { offset: '0%', 'stop-color': '#fae29e' }),
    svgEl('stop', { offset: '55%', 'stop-color': '#b88329' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#5d3d10' }),
  );
  defs.appendChild(bezelG);

  const dialG = svgEl('radialGradient', { id: `dial_${label}`, cx: '48%', cy: '44%', r: '56%' });
  dialG.append(
    svgEl('stop', { offset: '0%', 'stop-color': '#f8efd6' }),
    svgEl('stop', { offset: '70%', 'stop-color': '#ead9ae' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#c8ae74' }),
  );
  defs.appendChild(dialG);

  const glintG = svgEl('linearGradient', { id: `glint_${label}`, x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
  glintG.append(
    svgEl('stop', { offset: '0%', 'stop-color': '#ffffff', 'stop-opacity': '0.32' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#ffffff', 'stop-opacity': '0' }),
  );
  defs.appendChild(glintG);
  svg.appendChild(defs);

  svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 48, fill: `url(#bg_${label})`, stroke: '#2c1805', 'stroke-width': 2 }));
  svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 42, fill: `url(#dial_${label})`, stroke: '#4c3211', 'stroke-width': 1.5 }));
  svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 40.8, fill: 'none', stroke: 'rgba(44, 24, 5, 0.42)', 'stroke-width': 2.2 }));

  const minDeg = -132;
  const maxDeg = 132;

  if (dangerFrom !== undefined) {
    const a0 = (minDeg + (dangerFrom / maxVal) * (maxDeg - minDeg) - 90) * (Math.PI / 180);
    const a1 = (maxDeg - 90) * (Math.PI / 180);
    const r = 36;
    const x0 = 50 + Math.cos(a0) * r;
    const y0 = 50 + Math.sin(a0) * r;
    const x1 = 50 + Math.cos(a1) * r;
    const y1 = 50 + Math.sin(a1) * r;
    svg.appendChild(svgEl('path', {
      d: `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      fill: 'none',
      stroke: '#c92f22',
      'stroke-width': 5,
      opacity: 0.72,
    }));
  }

  for (let v = 0; v <= maxVal; v += majorStep / 2) {
    const isMaj = v % majorStep === 0;
    const deg = minDeg + (v / maxVal) * (maxDeg - minDeg);
    const rad = (deg - 90) * (Math.PI / 180);
    const rOut = 38;
    const rIn = isMaj ? 30 : 34;
    svg.appendChild(svgEl('line', {
      x1: (50 + Math.cos(rad) * rIn).toFixed(1),
      y1: (50 + Math.sin(rad) * rIn).toFixed(1),
      x2: (50 + Math.cos(rad) * rOut).toFixed(1),
      y2: (50 + Math.sin(rad) * rOut).toFixed(1),
      stroke: '#24160a',
      'stroke-width': isMaj ? 2.2 : 1.1,
    }));
    if ((isMaj && v % (majorStep * 2) === 0) || (maxVal <= 90 && isMaj)) {
      const tr = 23;
      const t = svgEl('text', {
        x: (50 + Math.cos(rad) * tr).toFixed(1),
        y: (50 + Math.sin(rad) * tr + 3).toFixed(1),
        'text-anchor': 'middle',
        'font-family': 'Georgia, serif',
        'font-size': 8.5,
        'font-weight': 'bold',
        fill: '#24160a',
      });
      t.textContent = String(v);
      svg.appendChild(t);
    }
  }

  const lblEl = svgEl('text', {
    x: 50, y: 69, 'text-anchor': 'middle',
    'font-family': 'Georgia, serif', 'font-size': 8.5, 'font-weight': 'bold', fill: '#5c3415',
  });
  lblEl.textContent = unit;
  svg.appendChild(lblEl);

  const readout = svgEl('text', {
    x: 50, y: 80.5, 'text-anchor': 'middle',
    'font-family': "'Gill Sans', 'Trebuchet MS', system-ui, sans-serif",
    'font-size': 12, 'font-weight': 'bold', fill: '#1d1007',
  }) as SVGTextElement;
  readout.textContent = '0';
  svg.appendChild(readout);

  const needle = svgEl('g', {
    transform: `rotate(${minDeg} 50 50)`,
  });
  needle.appendChild(svgEl('line', {
    x1: 50.9, y1: 62, x2: 50.9, y2: 15,
    stroke: 'rgba(30, 14, 4, 0.24)', 'stroke-width': 2.2, 'stroke-linecap': 'round',
  }));
  needle.appendChild(svgEl('polygon', {
    points: '48.3,50 49.1,63 50.9,63 51.7,50',
    fill: '#3c2512',
  }));
  needle.appendChild(svgEl('circle', { cx: 50, cy: 61, r: 2.3, fill: '#b88329', stroke: '#2c1805', 'stroke-width': 0.8 }));
  needle.appendChild(svgEl('polygon', {
    points: '48.6,50 50,13.5 51.4,50',
    fill: '#8f1e15',
    stroke: '#3c0f0a',
    'stroke-width': 0.4,
  }));
  svg.appendChild(needle);

  svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 5.0, fill: '#2a180a', stroke: '#e8c468', 'stroke-width': 1.2 }));
  svg.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 2.1, fill: '#d6a444' }));
  svg.appendChild(svgEl('path', {
    d: 'M 17 41 A 36 36 0 0 1 78 26 A 42 30 0 0 0 21 44 Z',
    fill: `url(#glint_${label})`,
    'pointer-events': 'none',
  }));

  return {
    needle,
    readout,
    minDeg,
    maxDeg,
    maxVal,
    lastDeg: '',
    lastText: '0',
  };
}

export function updateGauge(g: BrassGaugeHandle, val: number, textVal?: string): void {
  const frac = Math.max(0, Math.min(1, val / g.maxVal));
  const deg = (g.minDeg + frac * (g.maxDeg - g.minDeg)).toFixed(1);
  if (deg !== g.lastDeg) {
    g.lastDeg = deg;
    g.needle.setAttribute('transform', `rotate(${deg} 50 50)`);
  }
  const txt = textVal ?? String(Math.round(val));
  if (txt !== g.lastText) {
    g.lastText = txt;
    g.readout.textContent = txt;
  }
}

export interface GradientStripHandle {
  svg: SVGSVGElement;
  rects: SVGRectElement[];
  cache: string[];
  ghostPip: SVGGElement;
  lastGhostX: string;
}

export function createGradientStrip(svg: SVGSVGElement, maxBars = 15): GradientStripHandle {
  svg.innerHTML = '';
  svg.appendChild(svgEl('line', {
    x1: 0, y1: 14, x2: 150, y2: 14,
    stroke: 'rgba(243,210,133,0.35)', 'stroke-width': 0.8,
  }));
  const rects: SVGRectElement[] = [];
  const cache: string[] = [];
  for (let i = 0; i < maxBars; i++) {
    const r = svgEl('rect', { x: 0, y: 14, width: 0, height: 0, rx: 1, fill: '#72b86a' }) as SVGRectElement;
    svg.appendChild(r);
    rects.push(r);
    cache.push('');
  }
  const ghostPip = svgEl('g', { display: 'none', transform: 'translate(0, 0)' }) as SVGGElement;
  ghostPip.appendChild(svgEl('line', {
    x1: 0, y1: 1, x2: 0, y2: 27,
    stroke: '#7ce8ff', 'stroke-width': 1.2, 'stroke-dasharray': '2,2', opacity: 0.85,
  }));
  ghostPip.appendChild(svgEl('polygon', {
    points: '0,2 4,7 0,12 -4,7',
    fill: '#7ce8ff', stroke: '#ffe799', 'stroke-width': 1.0,
  }));
  svg.appendChild(ghostPip);
  return { svg, rects, cache, ghostPip, lastGhostX: 'hidden' };
}

/**
 * Updates cached SVG rect nodes in-place (zero innerHTML parsing or node churn per frame).
 */
export function updateGradientStrip(
  handle: GradientStripHandle,
  bars: GradientStripSample[],
  pbGhostDistAheadM?: number | null,
): void {
  const count = bars.length;
  const bw = 150 / Math.max(1, count);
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
    const mag = Math.min(12, Math.max(1.8, Math.abs(g) * 4.5));
    const x = (i * bw + 0.6).toFixed(1);
    const w = Math.max(1, bw - 1.2).toFixed(1);
    const y = (g >= 0 ? 14 - mag : 14).toFixed(1);
    const h = mag.toFixed(1);
    const fill = bar.isStop
      ? '#5eff87'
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

  if (
    pbGhostDistAheadM !== null
    && pbGhostDistAheadM !== undefined
    && Number.isFinite(pbGhostDistAheadM)
    && pbGhostDistAheadM >= -150
    && pbGhostDistAheadM <= 1500
  ) {
    const gx = Math.max(3, Math.min(147, (pbGhostDistAheadM / 1500) * 150)).toFixed(1);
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
