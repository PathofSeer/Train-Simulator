import * as THREE from 'three';
import {
  LOCH_CENTER,
  LOCH_WATER_Y,
  SEA_CENTER,
  SEA_WATER_Y,
  type BiomeId,
  type RouteData,
} from './routeData';
import { sampleTerrainHeight } from './terrainMath';
import { SeededRNG } from './noise';
import type { QualityPreset, QualityTierId } from '../config/quality';
import { mergeNormalizedGeometries, disposeObject3D } from './geometryMerge';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Biome-aware instanced vegetation & trackside line furniture:
 *  - 3 tree species (Spruce, Scots Pine, Silver Birch), each merged into 1 trunk + 1 crown InstancedMesh
 *  - Upper crown brightening baked as Float32 linear vertex-color multipliers (> 1.0 supported)
 *  - Base-anchored GPU wind sway rescaled so crown tips match original Phase 5 amplitude
 *  - Trackside alpha-tested crossed-quad ground cover (heather, bracken, sedge, reeds)
 *  - Granite moor boulders, telegraph poles & batched sagging catenary wires
 */
export interface VegetationSystem {
  group: THREE.Group;
  update(cameraPos: THREE.Vector3): void;
  setSeasonAndWeather(foliageTint: THREE.Color, snowCover: number, windStrength: number, dt: number): void;
  dispose(): void;
}

export const TREE_MAX_SLOPE = 0.58;
export const TREE_ROOT_EMBED_M = 2.6;
export const POLE_PORTAL_CLEARANCE_M = 32;
export const POLE_VIADUCT_CLEARANCE_M = 20;
export const POLE_MAX_TRACK_DROP_M = 4.5;

export const GROUND_COVER_MIN_DIST_M = 3.6;
export const GROUND_COVER_MAX_DIST_M = 19.0;
export const GROUND_COVER_MAX_SLOPE = 0.65;
export const GROUND_COVER_COUNTS: Record<QualityTierId, number> = {
  high: 2800,
  medium: 1800,
  low: 800,
  mobile: 800,
};

export function computeTerrainSlope(route: RouteData, x: number, z: number, step = 5): number {
  const gx = (sampleTerrainHeight(route, x + step, z) - sampleTerrainHeight(route, x - step, z)) / (2 * step);
  const gz = (sampleTerrainHeight(route, x, z + step) - sampleTerrainHeight(route, x, z - step)) / (2 * step);
  return Math.hypot(gx, gz);
}

function circularDistS(a: number, b: number, total: number): number {
  const d = Math.abs(a - b) % total;
  return Math.min(d, total - d);
}

/**
 * Pure placement check for trackside ground-cover cards (heather, bracken, sedge, reeds).
 * Rejects tunnel/portal zones, viaduct decks, station platforms, deep water, and steep cliffs.
 */
export function isGroundCoverAllowed(
  route: RouteData,
  wx: number,
  wz: number,
  groundY?: number,
  slopeOverride?: number
): { ok: boolean; y: number; slope: number; biome: BiomeId | null; nearWater: boolean } {
  const near = route.getNearestNonTunnel(wx, wz);
  if (!near.sample) {
    return { ok: false, y: groundY ?? 0, slope: slopeOverride ?? 0, biome: null, nearWater: false };
  }
  const ns = near.sample;
  const s = ns.s;
  const total = route.totalLength;
  const trackDist = Math.abs((wx - ns.pos.x) * ns.flatRight.x + (wz - ns.pos.z) * ns.flatRight.z);
  if (
    ns.inTunnel ||
    ns.onBridge ||
    ns.bridgeDepth > 0.2 ||
    ns.isStation ||
    near.dist > GROUND_COVER_MAX_DIST_M + 6.0 ||
    trackDist < GROUND_COVER_MIN_DIST_M ||
    trackDist > GROUND_COVER_MAX_DIST_M
  ) {
    return { ok: false, y: groundY ?? 0, slope: slopeOverride ?? 0, biome: ns.biome, nearWater: false };
  }
  if (
    circularDistS(s, route.tunnel.lowerPortalS, total) < 28 ||
    circularDistS(s, route.tunnel.upperPortalS, total) < 28
  ) {
    return { ok: false, y: groundY ?? 0, slope: slopeOverride ?? 0, biome: near.sample.biome, nearWater: false };
  }
  for (const v of route.viaducts) {
    if (s >= v.sStart - 12 && s <= v.sEnd + 12) {
      return { ok: false, y: groundY ?? 0, slope: slopeOverride ?? 0, biome: near.sample.biome, nearWater: false };
    }
  }
  for (const st of route.stations) {
    if (circularDistS(s, st.s, total) <= st.platformLen * 0.5 + 14) {
      return { ok: false, y: groundY ?? 0, slope: slopeOverride ?? 0, biome: near.sample.biome, nearWater: false };
    }
  }

  const y = groundY ?? sampleTerrainHeight(route, wx, wz);
  const inLoch = Math.hypot((wx - LOCH_CENTER.x) / 1380, (wz - LOCH_CENTER.y) / 840) < 1.25;
  const inSea = Math.hypot((wx - SEA_CENTER.x) / 1420, (wz - SEA_CENTER.y) / 880) < 1.25;
  if ((inLoch && y <= LOCH_WATER_Y + 0.12) || (inSea && y <= SEA_WATER_Y + 0.12) || y <= SEA_WATER_Y + 0.12) {
    return { ok: false, y, slope: slopeOverride ?? 0, biome: near.sample.biome, nearWater: false };
  }
  if (y > 168) {
    return { ok: false, y, slope: slopeOverride ?? 0, biome: near.sample.biome, nearWater: false };
  }
  const slope = slopeOverride ?? computeTerrainSlope(route, wx, wz);
  if (slope > GROUND_COVER_MAX_SLOPE) {
    return { ok: false, y, slope, biome: near.sample.biome, nearWater: false };
  }
  const nearWater =
    (inLoch && y <= LOCH_WATER_Y + 2.4) ||
    (inSea && y <= SEA_WATER_Y + 2.4);
  return { ok: true, y, slope, biome: near.sample.biome, nearWater };
}

function makeBotanicalSpriteSheet(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const half = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const rng = new SeededRNG(193618);

  const drawTuftBase = (ox: number, oy: number, color: string, count: number, spread: number) => {
    for (let i = 0; i < count; i++) {
      const bx = ox + half * 0.5 + (rng.next() - 0.5) * spread;
      const by = oy + half - 6;
      const lean = (bx - (ox + half * 0.5)) * 0.9 + (rng.next() - 0.5) * 28;
      const h = 42 + rng.next() * 58;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4 + rng.next() * 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + lean * 0.35, by - h * 0.55, bx + lean, by - h);
      ctx.stroke();
    }
  };

  // Quadrant (0, 0): Purple Bell Heather
  drawTuftBase(0, 0, '#3e4226', 24, 58);
  drawTuftBase(0, 0, '#5a3a2f', 16, 48);
  for (let i = 0; i < 62; i++) {
    const t = rng.next();
    const x = 18 + t * 92 + (rng.next() - 0.5) * 16;
    const arch = Math.sin(t * Math.PI);
    const y = 114 - 28 - arch * 54 - rng.next() * 24;
    const r = 3.2 + rng.next() * 4.5;
    ctx.fillStyle = i % 3 === 0 ? '#9c5ea2' : i % 3 === 1 ? '#7d447e' : '#b77ab8';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Quadrant (128, 0): Golden-Rust Bracken Fern
  for (let f = 0; f < 5; f++) {
    const bx = 128 + 42 + f * 11;
    const lean = (f - 2) * 21 + (rng.next() - 0.5) * 8;
    const topY = 24 + Math.abs(f - 2) * 12;
    ctx.strokeStyle = '#6f4b21';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(bx, 122);
    ctx.quadraticCurveTo(bx + lean * 0.3, 72, bx + lean, topY);
    ctx.stroke();
    for (let s = 2; s <= 10; s++) {
      const t = s / 10;
      const sx = bx + lean * (0.3 * 2 * (1 - t) * t + t * t);
      const sy = 122 + (topY - 122) * t;
      const wing = (1 - t * 0.72) * 22;
      ctx.strokeStyle = s % 2 === 0 ? '#a86c2c' : '#856527';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(sx - wing, sy + 4);
      ctx.lineTo(sx, sy);
      ctx.lineTo(sx + wing, sy + 4);
      ctx.stroke();
    }
  }

  // Quadrant (0, 128): Olive Highland Sedge Grass
  drawTuftBase(0, 128, '#465828', 22, 62);
  drawTuftBase(0, 128, '#627236', 20, 68);
  drawTuftBase(0, 128, '#8a8642', 12, 56);

  // Quadrant (128, 128): Damp Lochside Reeds
  for (let i = 0; i < 20; i++) {
    const bx = 128 + 26 + rng.next() * 76;
    const tx = bx + (rng.next() - 0.5) * 34;
    const ty = 136 + rng.next() * 44;
    ctx.strokeStyle = i % 2 === 0 ? '#3f5a44' : '#586d42';
    ctx.lineWidth = 3.0 + rng.next() * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, 250);
    ctx.quadraticCurveTo((bx + tx) * 0.5, (250 + ty) * 0.5, tx, ty);
    ctx.stroke();
    if (i % 3 === 0) {
      ctx.fillStyle = '#4e3322';
      ctx.beginPath();
      ctx.ellipse(tx, ty + 4, 3.6, 8.5, (tx - bx) * 0.015, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function buildCrossedQuadGeometry(
  col: 0 | 1,
  row: 0 | 1,
  width: number,
  height: number
): THREE.BufferGeometry {
  const pad = 0.015;
  const u0 = col * 0.5 + pad;
  const u1 = (col + 1) * 0.5 - pad;
  // Canvas Y=0 is top -> UV V=1 is top in Three.js CanvasTexture
  const vTop = (row === 0 ? 1.0 : 0.5) - pad;
  const vBot = (row === 0 ? 0.5 : 0.0) + pad;

  const makePlane = (rotY: number) => {
    const p = new THREE.PlaneGeometry(width, height, 1, 1);
    p.translate(0, height * 0.5, 0);
    const uv = p.attributes.uv as THREE.BufferAttribute;
    uv.setXY(0, u0, vTop);
    uv.setXY(1, u1, vTop);
    uv.setXY(2, u0, vBot);
    uv.setXY(3, u1, vBot);
    uv.needsUpdate = true;
    p.rotateY(rotY);
    return p;
  };
  const a = makePlane(Math.PI * 0.25);
  const b = makePlane(-Math.PI * 0.25);
  const m = new THREE.Matrix4();
  const merged = mergeNormalizedGeometries(
    [{ geometry: a, matrix: m }, { geometry: b, matrix: m }],
    `groundcover_${col}_${row}`,
  );
  a.dispose();
  b.dispose();
  return merged;
}

export function isTelegraphPoleAllowed(
  route: RouteData,
  s: number,
): { ok: boolean; px: number; py: number; pz: number } {
  const sp = route.sampleAtS(s);
  const px = sp.pos.x + sp.flatRight.x * 4.9;
  const pz = sp.pos.z + sp.flatRight.z * 4.9;
  const py = sampleTerrainHeight(route, px, pz);

  if (sp.inTunnel || sp.onBridge || sp.bridgeDepth > 0.25 || sp.isStation) {
    return { ok: false, px, py, pz };
  }
  const nearLower = Math.abs(s - route.tunnel.lowerPortalS) < POLE_PORTAL_CLEARANCE_M;
  const nearUpper = Math.abs(s - route.tunnel.upperPortalS) < POLE_PORTAL_CLEARANCE_M;
  if (nearLower || nearUpper) {
    return { ok: false, px, py, pz };
  }
  for (const pS of [route.tunnel.lowerPortalS, route.tunnel.upperPortalS]) {
    const pPos = route.sampleAtS(pS).pos;
    if (Math.hypot(px - pPos.x, pz - pPos.z) < POLE_PORTAL_CLEARANCE_M && Math.abs(py - pPos.y) < 16) {
      return { ok: false, px, py, pz };
    }
  }
  for (const v of route.viaducts) {
    if (s >= v.sStart - POLE_VIADUCT_CLEARANCE_M && s <= v.sEnd + POLE_VIADUCT_CLEARANCE_M) {
      return { ok: false, px, py, pz };
    }
  }
  if (Math.abs(py - sp.pos.y) > POLE_MAX_TRACK_DROP_M) {
    return { ok: false, px, py, pz };
  }
  return { ok: true, px, py, pz };
}

export function buildVegetationAndLineFurniture(route: RouteData, quality: QualityPreset): VegetationSystem {
  const group = new THREE.Group();
  group.name = 'vegetation_and_poles';

  const rng = new SeededRNG(193642);
  const treeCountTarget = Math.min(2200, quality.treesPerChunk * 42);
  const rockCountTarget = Math.min(480, quality.rocksPerChunk * 32);

  type TreeKind = 0 | 1 | 2; // 0: Highland Spruce, 1: Scots Pine, 2: Silver Birch
  type TreeRec = { x: number; y: number; z: number; s: number; ry: number; color: THREE.Color; kind: TreeKind };
  const trees: TreeRec[] = [];

  let attempts = 0;
  while (trees.length < treeCountTarget && attempts < treeCountTarget * 10) {
    attempts++;
    let x: number;
    let z: number;
    if (rng.next() < 0.72) {
      const smp = route.samples[Math.floor(rng.next() * route.samples.length)];
      if (smp.inTunnel) continue;
      const side = rng.next() < 0.5 ? -1 : 1;
      const dist = 16 + Math.pow(rng.next(), 1.35) * 280;
      x = smp.pos.x + smp.flatRight.x * side * dist + (rng.next() - 0.5) * 40;
      z = smp.pos.z + smp.flatRight.z * side * dist + (rng.next() - 0.5) * 40;
    } else {
      x = rng.range(-3600, 3600);
      z = rng.range(-2900, 3100);
    }

    const near = route.getNearestNonTunnel(x, z);
    if (near.sample) {
      const clear = near.sample.isStation ? 24 : near.sample.onBridge ? 36 : 13.5;
      if (near.dist < clear) continue;
    }

    const y = sampleTerrainHeight(route, x, z);
    if (y < LOCH_WATER_Y + 0.8 || y < SEA_WATER_Y + 1.4 || y > 172) continue;

    const slope = computeTerrainSlope(route, x, z);
    if (slope > TREE_MAX_SLOPE) continue;

    const moorDist = Math.hypot((x + 500) * 0.68, z + 2250);
    if (moorDist < 1050 && rng.next() < 0.82) continue;

    const yMin = Math.min(
      y,
      sampleTerrainHeight(route, x + 7, z),
      sampleTerrainHeight(route, x - 7, z),
      sampleTerrainHeight(route, x, z + 7),
      sampleTerrainHeight(route, x, z - 7),
    );
    const seatedY = Math.min(y - slope * 1.4, yMin + 0.35);

    const rKind = rng.next();
    let kind: TreeKind;
    if (y >= 125) {
      kind = 0; // Pure frosted Highland Spruce above treeline margin
    } else if (moorDist < 1550 || near.sample?.biome === 'peat_moor') {
      kind = rKind < 0.60 ? 0 : 1; // Spruce + Scots Pine along moor margins
    } else {
      kind = rKind < 0.38 ? 0 : rKind < 0.72 ? 1 : 2; // Mixed Spruce + Scots Pine + Silver Birch
    }

    const sc = rng.range(0.85, 1.95);
    const col = new THREE.Color();
    if (y > 142) {
      col.setHSL(0.32, 0.22, rng.range(0.28, 0.42));
    } else if (kind === 1) {
      col.setHSL(0.26 + rng.range(-0.03, 0.03), rng.range(0.34, 0.48), rng.range(0.18, 0.27));
    } else if (kind === 2) {
      col.setHSL(0.21 + rng.range(-0.04, 0.04), rng.range(0.38, 0.52), rng.range(0.26, 0.38));
    } else {
      col.setHSL(0.28 + rng.range(-0.04, 0.04), rng.range(0.34, 0.50), rng.range(0.17, 0.27));
    }
    trees.push({ x, y: seatedY, z, s: sc, ry: rng.range(0, Math.PI * 2), color: col, kind });
  }

  // Build base-anchored merged crown geometries with Float32 >1.0 linear multipliers
  const matOf = (x: number, y: number, z: number, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz));
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  };

  // Shape 0: Highland Spruce (deep flared root anchor -2.6..+4.8 + 4 irregular 7-sided tiers)
  const spruceH = 4.8 + TREE_ROOT_EMBED_M;
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.58, spruceH, 6);
  trunkGeo.translate(0, 4.8 - spruceH * 0.5, 0);
  const c1 = new THREE.ConeGeometry(4.1, 6.4, 7);
  const c2 = new THREE.ConeGeometry(3.2, 5.6, 7);
  const c3 = new THREE.ConeGeometry(2.35, 4.8, 7);
  const c4 = new THREE.ConeGeometry(1.45, 3.9, 7);
  const spruceCrownGeo = mergeNormalizedGeometries([
    { geometry: c1, matrix: matOf(0.12, 5.4, -0.08, 0.15, 0, 1.06, 1.0, 0.96), vertexColor: new THREE.Color(1.0, 1.0, 1.0) },
    { geometry: c2, matrix: matOf(-0.14, 8.2, 0.10, 0.62, 0, 0.95, 1.0, 1.05), vertexColor: new THREE.Color(1.10, 1.10, 1.10) },
    { geometry: c3, matrix: matOf(0.08, 10.9, 0.12, 1.12, 0, 1.04, 1.0, 0.96), vertexColor: new THREE.Color(1.22, 1.22, 1.22) },
    { geometry: c4, matrix: matOf(-0.04, 13.3, -0.05, 0.35, 0, 0.98, 1.05, 1.02), vertexColor: new THREE.Color(1.35, 1.35, 1.35) },
  ], 'spruce_crown');
  c1.dispose();
  c2.dispose();
  c3.dispose();
  c4.dispose();

  // Shape 1: Scots Pine (deep trunk -2.6..+8.6 + 2 angled upper boughs + 3 asymmetric umbrella puffs)
  const pineH = 8.6 + TREE_ROOT_EMBED_M;
  const pineMain = new THREE.CylinderGeometry(0.22, 0.50, pineH, 6);
  pineMain.translate(0, 8.6 - pineH * 0.5, 0);
  const pineBough1 = new THREE.CylinderGeometry(0.09, 0.16, 3.2, 5);
  const pineBough2 = new THREE.CylinderGeometry(0.08, 0.14, 2.7, 5);
  const pineTrunkGeo = mergeNormalizedGeometries([
    { geometry: pineMain, matrix: matOf(0, 0, 0), vertexColor: new THREE.Color(1, 1, 1) },
    { geometry: pineBough1, matrix: matOf(1.1, 7.6, 0.2, 0.2, -0.78), vertexColor: new THREE.Color(1, 1, 1) },
    { geometry: pineBough2, matrix: matOf(-0.95, 7.9, -0.35, -0.4, 0.72), vertexColor: new THREE.Color(1, 1, 1) },
  ], 'pine_trunk');
  pineMain.dispose();
  pineBough1.dispose();
  pineBough2.dispose();

  const pLo = new THREE.DodecahedronGeometry(3.8, 0);
  pLo.scale(1.26, 0.38, 1.12);
  const pMid = new THREE.DodecahedronGeometry(3.1, 0);
  pMid.scale(1.15, 0.34, 1.06);
  const pHi = new THREE.DodecahedronGeometry(2.45, 0);
  pHi.scale(1.18, 0.36, 1.08);
  const pineCrownGeo = mergeNormalizedGeometries([
    { geometry: pLo, matrix: matOf(-0.55, 8.5, 0.2, 0.25), vertexColor: new THREE.Color(1.0, 1.0, 1.0) },
    { geometry: pMid, matrix: matOf(1.45, 9.25, -0.35, 1.1), vertexColor: new THREE.Color(1.14, 1.14, 1.14) },
    { geometry: pHi, matrix: matOf(0.25, 10.35, 0.45, 0.7), vertexColor: new THREE.Color(1.26, 1.26, 1.26) },
  ], 'pine_crown');
  pLo.dispose();
  pMid.dispose();
  pHi.dispose();

  // Shape 2: Silver Birch (pale deep-rooted trunk -2.5..+6.5 + 3 airy cluster puffs)
  const birchH = 6.5 + 2.5;
  const birchTrunkGeo = new THREE.CylinderGeometry(0.14, 0.32, birchH, 6);
  birchTrunkGeo.translate(0, 6.5 - birchH * 0.5, 0);
  const bLo = new THREE.IcosahedronGeometry(2.85, 0);
  bLo.scale(1.06, 0.84, 0.96);
  const bMid = new THREE.IcosahedronGeometry(2.3, 0);
  bMid.scale(0.98, 0.88, 1.04);
  const bHi = new THREE.IcosahedronGeometry(1.9, 0);
  bHi.scale(1.0, 0.80, 0.94);
  const birchCrownGeo = mergeNormalizedGeometries([
    { geometry: bLo, matrix: matOf(-0.35, 6.6, -0.15, 0.2), vertexColor: new THREE.Color(1.0, 1.0, 1.0) },
    { geometry: bMid, matrix: matOf(1.05, 7.85, 0.55, 0.9), vertexColor: new THREE.Color(1.12, 1.12, 1.12) },
    { geometry: bHi, matrix: matOf(-0.55, 8.95, 0.45, 1.5), vertexColor: new THREE.Color(1.22, 1.22, 1.22) },
  ], 'birch_crown');
  bLo.dispose();
  bMid.dispose();
  bHi.dispose();

  const windUniforms = {
    uWindTime: { value: 0 },
    uWindAmp: { value: 0.22 },
  };
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    flatShading: true,
    vertexColors: true,
  });
  leafMat.customProgramCacheKey = () => 'highland_leaf_wind_v1';
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;
    shader.vertexShader = `uniform float uWindTime;\nuniform float uWindAmp;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      // Rescaled for base-anchored merged crowns so upper tips match original Phase 5 amplitude
      float swayH = clamp((position.y - 2.0) / 10.0, 0.0, 1.0) * 0.8;
      float phase = 0.0;
      #ifdef USE_INSTANCING
        phase = instanceMatrix[3][0] * 0.09 + instanceMatrix[3][2] * 0.07;
      #endif
      transformed.x += sin(uWindTime * 1.45 + phase) * uWindAmp * swayH;
      transformed.z += cos(uWindTime * 1.15 + phase * 1.3) * uWindAmp * 0.6 * swayH;`
    );
  };

  const TREE_SECTOR = 900;
  const treeBuckets = new Map<string, TreeRec[]>();
  for (const t of trees) {
    const k = `${Math.floor(t.x / TREE_SECTOR)},${Math.floor(t.z / TREE_SECTOR)}`;
    let arr = treeBuckets.get(k);
    if (!arr) { arr = []; treeBuckets.set(k, arr); }
    arr.push(t);
  }

  const darkBark = new THREE.Color(0x4f3520);
  const pineBark = new THREE.Color(0x6e472c);
  const birchBark = new THREE.Color(0xd2d0c7);
  const dummy = new THREE.Object3D();
  const treeSectors: Array<{ cx: number; cz: number; grp: THREE.Group }> = [];

  for (const [k, list] of treeBuckets) {
    const [sx, sz] = k.split(',').map(Number);
    const sGrp = new THREE.Group();

    const addSpecies = (
      items: TreeRec[],
      tGeo: THREE.BufferGeometry,
      crGeo: THREE.BufferGeometry,
      barkCol: THREE.Color,
      scaleMul = 1.0,
    ) => {
      if (items.length === 0) return;
      const n = items.length;
      const trunks = new THREE.InstancedMesh(tGeo, trunkMat, n);
      const crowns = new THREE.InstancedMesh(crGeo, leafMat, n);
      for (let i = 0; i < n; i++) {
        const t = items[i];
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.ry, 0);
        dummy.scale.setScalar(t.s * scaleMul);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        trunks.setColorAt(i, barkCol);
        crowns.setMatrixAt(i, dummy.matrix);
        crowns.setColorAt(i, t.color);
      }
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      sGrp.add(trunks, crowns);
    };

    addSpecies(list.filter((t) => t.kind === 0), trunkGeo, spruceCrownGeo, darkBark, 1.0);
    addSpecies(list.filter((t) => t.kind === 1), pineTrunkGeo, pineCrownGeo, pineBark, 1.0);
    addSpecies(list.filter((t) => t.kind === 2), birchTrunkGeo, birchCrownGeo, birchBark, 0.92);

    group.add(sGrp);
    treeSectors.push({ cx: (sx + 0.5) * TREE_SECTOR, cz: (sz + 0.5) * TREE_SECTOR, grp: sGrp });
  }

  // Granite boulders & moorland tors (firmly embedded into hillside slopes)
  const bGeo = new THREE.DodecahedronGeometry(1.6, 0);
  const bMat = new THREE.MeshStandardMaterial({ color: 0x736c61, roughness: 0.94, flatShading: true });
  const boulders = new THREE.InstancedMesh(bGeo, bMat, rockCountTarget);
  let placed = 0;
  attempts = 0;
  while (placed < rockCountTarget && attempts < rockCountTarget * 8) {
    attempts++;
    const smp = route.samples[Math.floor(rng.next() * route.samples.length)];
    if (smp.inTunnel) continue;
    const side = rng.next() < 0.5 ? -1 : 1;
    const dist = 14 + rng.next() * 220;
    const x = smp.pos.x + smp.flatRight.x * side * dist;
    const z = smp.pos.z + smp.flatRight.z * side * dist;
    const near = route.getNearestNonTunnel(x, z);
    if (near.sample && (near.dist < 11 || (near.sample.isStation && near.dist < 55))) continue;
    const y = sampleTerrainHeight(route, x, z);
    if (y < SEA_WATER_Y + 0.5) continue;

    const slope = computeTerrainSlope(route, x, z);
    if (slope > 0.48) continue;
    const sx = rng.range(0.7, 3.0);
    const yMin = Math.min(
      y,
      sampleTerrainHeight(route, x + 4, z),
      sampleTerrainHeight(route, x - 4, z),
      sampleTerrainHeight(route, x, z + 4),
      sampleTerrainHeight(route, x, z - 4),
    );
    dummy.position.set(x, Math.min(y - slope * 1.2, yMin) - sx * 0.45, z);
    dummy.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
    dummy.scale.set(sx, sx * rng.range(0.45, 0.9), sx * rng.range(0.7, 1.3));
    dummy.updateMatrix();
    boulders.setMatrixAt(placed++, dummy.matrix);
  }
  boulders.count = placed;
  boulders.instanceMatrix.needsUpdate = true;
  boulders.frustumCulled = false;
  group.add(boulders);

  // Telegraph poles, ceramic insulators & fog-aware sagging catenary wires
  const poleStep = 68;
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.16, 7.4, 6);
  const barRaw = new THREE.BoxGeometry(1.75, 0.12, 0.12);
  const insL = new THREE.CylinderGeometry(0.055, 0.068, 0.16, 6);
  const insR = new THREE.CylinderGeometry(0.055, 0.068, 0.16, 6);
  const barGeo = mergeNormalizedGeometries([
    { geometry: barRaw, matrix: matOf(0, 0, 0), vertexColor: new THREE.Color(0x5c422c) },
    { geometry: insL, matrix: matOf(-0.68, 0.12, 0), vertexColor: new THREE.Color(0xeee8dc) },
    { geometry: insR, matrix: matOf(0.68, 0.12, 0), vertexColor: new THREE.Color(0xeee8dc) },
  ], 'telegraph_crossbar');
  barRaw.dispose();
  insL.dispose();
  insR.dispose();

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.92 });
  const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, vertexColors: true });
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x26211c, roughness: 0.85, side: THREE.DoubleSide });
  const poleNodes: Array<{ pos: THREE.Vector3; right: THREE.Vector3 } | null> = [];
  const basisMat = new THREE.Matrix4();

  const poleCountMax = Math.ceil(route.totalLength / poleStep) + 2;
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleCountMax);
  const barInst = new THREE.InstancedMesh(barGeo, barMat, poleCountMax);
  let pCount = 0;

  for (let s = 40; s < route.totalLength - 40; s += poleStep) {
    const chk = isTelegraphPoleAllowed(route, s);
    if (!chk.ok) {
      poleNodes.push(null);
      continue;
    }
    const sp = route.sampleAtS(s);
    const { px, py, pz } = chk;

    basisMat.makeBasis(sp.flatRight, WORLD_UP, sp.tan.clone().negate());
    dummy.quaternion.setFromRotationMatrix(basisMat);
    dummy.scale.set(1, 1, 1);

    dummy.position.set(px, py + 2.5, pz);
    dummy.updateMatrix();
    poleInst.setMatrixAt(pCount, dummy.matrix);

    dummy.position.set(px, py + 5.55, pz);
    dummy.updateMatrix();
    barInst.setMatrixAt(pCount, dummy.matrix);

    poleNodes.push({
      pos: new THREE.Vector3(px, py + 5.68, pz),
      right: sp.flatRight.clone(),
    });
    pCount++;
  }
  poleInst.count = pCount;
  barInst.count = pCount;
  poleInst.instanceMatrix.needsUpdate = true;
  barInst.instanceMatrix.needsUpdate = true;
  poleInst.frustumCulled = false;
  barInst.frustumCulled = false;
  group.add(poleInst, barInst);

  const wireVerts: number[] = [];
  const wireIdx: number[] = [];
  const halfH = 0.032;
  const segs = 10;
  for (let i = 0; i < poleNodes.length - 1; i++) {
    const a = poleNodes[i];
    const b = poleNodes[i + 1];
    if (!a || !b || a.pos.distanceTo(b.pos) > 95) continue;
    for (const off of [-0.68, 0.68]) {
      const ax = a.pos.x + a.right.x * off;
      const az = a.pos.z + a.right.z * off;
      const bx = b.pos.x + b.right.x * off;
      const bz = b.pos.z + b.right.z * off;
      const base = wireVerts.length / 3;
      for (let k = 0; k <= segs; k++) {
        const t = k / segs;
        const x = ax + (bx - ax) * t;
        const y = a.pos.y + (b.pos.y - a.pos.y) * t - Math.sin(t * Math.PI) * 0.95;
        const z = az + (bz - az) * t;
        wireVerts.push(x, y - halfH, z, x, y + halfH, z);
        if (k > 0) {
          const p = base + (k - 1) * 2;
          const c = base + k * 2;
          wireIdx.push(p, p + 1, c + 1, p, c + 1, c);
        }
      }
    }
  }
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
  wGeo.setIndex(wireIdx);
  wGeo.computeVertexNormals();
  const wireMesh = new THREE.Mesh(wGeo, wireMat);
  wireMesh.frustumCulled = false;
  group.add(wireMesh);

  // Trackside alpha-tested crossed-quad ground cover (heather, bracken, sedge, reeds)
  const botanicalTex = makeBotanicalSpriteSheet();
  const gcGeos = [
    buildCrossedQuadGeometry(0, 0, 1.35, 0.92), // 0: purple bell heather
    buildCrossedQuadGeometry(1, 0, 1.55, 1.12), // 1: golden-rust bracken fern
    buildCrossedQuadGeometry(0, 1, 1.30, 0.88), // 2: olive highland sedge grass
    buildCrossedQuadGeometry(1, 1, 1.25, 1.48), // 3: damp lochside reeds
  ];
  const groundCoverMat = new THREE.MeshStandardMaterial({
    map: botanicalTex ?? undefined,
    color: 0xffffff,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
  });
  groundCoverMat.customProgramCacheKey = () => 'highland_groundcover_wind_v1';
  groundCoverMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;
    shader.vertexShader = `uniform float uWindTime;\nuniform float uWindAmp;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float gcSwayH = clamp(position.y, 0.0, 1.5) * 0.14;
      float gcPhase = 0.0;
      #ifdef USE_INSTANCING
        gcPhase = instanceMatrix[3][0] * 0.17 + instanceMatrix[3][2] * 0.13;
      #endif
      transformed.x += sin(uWindTime * 1.9 + gcPhase) * uWindAmp * gcSwayH;
      transformed.z += cos(uWindTime * 1.5 + gcPhase * 1.1) * uWindAmp * 0.65 * gcSwayH;`
    );
  };

  type GCRec = { x: number; y: number; z: number; ry: number; s: number; kind: 0 | 1 | 2 | 3 };
  const gcTarget = GROUND_COVER_COUNTS[quality.id];
  const gcBuckets = new Map<string, GCRec[]>();
  const gcRng = new SeededRNG(193688);
  let gcPlaced = 0;
  let gcAttempts = 0;
  while (gcPlaced < gcTarget && gcAttempts < gcTarget * 12) {
    gcAttempts++;
    const smp = route.samples[Math.floor(gcRng.next() * route.samples.length)];
    if (smp.inTunnel || smp.onBridge || smp.isStation) continue;
    const side = gcRng.next() < 0.5 ? -1 : 1;
    const dist = GROUND_COVER_MIN_DIST_M + gcRng.next() * (GROUND_COVER_MAX_DIST_M - GROUND_COVER_MIN_DIST_M);
    const x = smp.pos.x + smp.flatRight.x * side * dist + (gcRng.next() - 0.5) * 2.5;
    const z = smp.pos.z + smp.flatRight.z * side * dist + (gcRng.next() - 0.5) * 2.5;
    const chk = isGroundCoverAllowed(route, x, z);
    if (!chk.ok) continue;

    let kind: 0 | 1 | 2 | 3 = 2;
    const roll = gcRng.next();
    if (chk.nearWater) {
      kind = roll < 0.65 ? 3 : 2;
    } else if (chk.biome === 'peat_moor') {
      kind = roll < 0.52 ? 0 : roll < 0.84 ? 1 : 2;
    } else if (chk.biome === 'pine_forest') {
      kind = roll < 0.45 ? 1 : roll < 0.78 ? 2 : 0;
    } else {
      kind = roll < 0.40 ? 2 : roll < 0.70 ? 0 : 1;
    }

    const k = `${Math.floor(x / TREE_SECTOR)},${Math.floor(z / TREE_SECTOR)}`;
    let arr = gcBuckets.get(k);
    if (!arr) { arr = []; gcBuckets.set(k, arr); }
    arr.push({
      x,
      y: chk.y - 0.15,
      z,
      ry: gcRng.range(0, Math.PI * 2),
      s: gcRng.range(0.75, 1.45),
      kind,
    });
    gcPlaced++;
  }

  const gcSectors: Array<{ cx: number; cz: number; grp: THREE.Group }> = [];
  for (const [k, list] of gcBuckets) {
    const [sx, sz] = k.split(',').map(Number);
    const sGrp = new THREE.Group();
    for (let kind = 0; kind < 4; kind++) {
      const items = list.filter((r) => r.kind === kind);
      if (items.length === 0) continue;
      const inst = new THREE.InstancedMesh(gcGeos[kind], groundCoverMat, items.length);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.ry, 0);
        dummy.scale.setScalar(it.s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      sGrp.add(inst);
    }
    group.add(sGrp);
    gcSectors.push({ cx: (sx + 0.5) * TREE_SECTOR, cz: (sz + 0.5) * TREE_SECTOR, grp: sGrp });
  }

  const TREE_DRAW_DIST = 1850;
  const GC_DRAW_DIST = 750;
  const snowTint = new THREE.Color(0xeef5fc);
  return {
    group,
    update(cameraPos: THREE.Vector3) {
      for (let i = 0; i < treeSectors.length; i++) {
        const sec = treeSectors[i];
        sec.grp.visible = Math.hypot(sec.cx - cameraPos.x, sec.cz - cameraPos.z) < TREE_DRAW_DIST;
      }
      for (let i = 0; i < gcSectors.length; i++) {
        const sec = gcSectors[i];
        sec.grp.visible = Math.hypot(sec.cx - cameraPos.x, sec.cz - cameraPos.z) < GC_DRAW_DIST;
      }
    },
    setSeasonAndWeather(foliageTint: THREE.Color, snowCover: number, windStrength: number, dt: number) {
      windUniforms.uWindTime.value += dt * (0.75 + windStrength * 0.65);
      windUniforms.uWindAmp.value = 0.08 + windStrength * 0.24;
      leafMat.color.copy(foliageTint).lerp(snowTint, snowCover * 0.42);
      leafMat.emissive.setHex(0xcbd8e6).multiplyScalar(snowCover * 0.14);
      groundCoverMat.color.copy(foliageTint).lerp(snowTint, snowCover * 0.45);
    },
    dispose() {
      disposeObject3D(group);
      for (const g of gcGeos) g.dispose();
      groundCoverMat.dispose();
      botanicalTex?.dispose();
    },
  };
}
