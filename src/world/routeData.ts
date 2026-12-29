import * as THREE from 'three';
import { clamp, lerp, smoothstep, wrapMod } from './noise';

export type BiomeId =
  | 'loch_shore'
  | 'pine_forest'
  | 'peat_moor'
  | 'spiral_tunnel'
  | 'snow_summit'
  | 'harbour';

export interface RouteSample {
  s: number;
  pos: THREE.Vector3;
  tan: THREE.Vector3;
  right: THREE.Vector3; // horizontal/banked right vector (+X local)
  up: THREE.Vector3;    // banked up vector (+Y local)
  flatRight: THREE.Vector3;
  grade: number;        // rise/run (+ uphill)
  curvature: number;    // signed rad/m (+ turning right)
  bankAngle: number;    // radians (+ leans right)
  biome: BiomeId;
  inTunnel: boolean;
  onBridge: boolean;
  bridgeDepth: number;
  isStation: boolean;
}

export interface StationDef {
  id: string;
  name: string;
  short: string;
  elevText: string;
  s: number;
  platformLen: number;
  roofColor: number;
  sidingSide: -1 | 1;
  sidingLen: number;
  isWaterStop?: boolean;
}

export interface ViaductDef {
  name: string;
  sStart: number;
  sEnd: number;
  arches: number;
  depth: number;
}

export interface BiomeBookmark {
  id: string;
  label: string;
  s: number;
  defaultCam: 'cab' | 'chase' | 'trackside' | 'drone';
}

export const SPIRAL_CENTER = new THREE.Vector2(1550, -1650);
export const SPIRAL_RADIUS = 220;
export const LOCH_CENTER = new THREE.Vector2(-350, 1540);
export const LOCH_WATER_Y = 8.0;
export const SEA_CENTER = new THREE.Vector2(1720, 3160);
export const SEA_WATER_Y = 3.5;

export interface RouteLandmarks {
  deerS: number;
  piperS: number;
  ghostS: number;
  snowdriftS: number;
  summitS: number;
  harbourS: number;
}

export const ROUTE_LANDMARKS = {
  deerS: 2480,
  piperS: 4080,
  ghostS: 9650,
  snowdriftS: 16250,
  summitS: 16400,
} as const;

export interface RouteData {
  samples: RouteSample[];
  totalLength: number;
  sampleStep: number;
  stations: StationDef[];
  viaducts: ViaductDef[];
  tunnel: { sStart: number; sEnd: number; lowerPortalS: number; upperPortalS: number };
  harbourCenterS: number;
  landmarks: RouteLandmarks;
  bookmarks: BiomeBookmark[];
  sampleAtS(s: number): RouteSample;
  sampleAtSInto(s: number, out: RouteSample): RouteSample;
  getNearestNonTunnel(wx: number, wz: number): { dist: number; sample: RouteSample | null };
  getNearestAny(wx: number, wz: number): { dist: number; sample: RouteSample };
}

export function createRouteSample(): RouteSample {
  return {
    s: 0,
    pos: new THREE.Vector3(),
    tan: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
    flatRight: new THREE.Vector3(1, 0, 0),
    grade: 0,
    curvature: 0,
    bankAngle: 0,
    biome: 'loch_shore',
    inTunnel: false,
    onBridge: false,
    bridgeDepth: 0,
    isStation: false,
  };
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function nearestS(samples: RouteSample[], targetX: number, targetZ: number, minS = 0, maxS = Infinity): number {
  let bestD = Infinity;
  let bestS = samples[0].s;
  for (const smp of samples) {
    if (smp.s < minS || smp.s > maxS) continue;
    const d = Math.hypot(smp.pos.x - targetX, smp.pos.z - targetZ);
    if (d < bestD) {
      bestD = d;
      bestS = smp.s;
    }
  }
  return bestS;
}

export function buildRoute(): RouteData {
  // Build true 360-degree climbing helical spiral around Ben Kestrel mountain core
  const spiralPts: THREE.Vector3[] = [];
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    const ang = THREE.MathUtils.degToRad(-90 + t * 360);
    const x = SPIRAL_CENTER.x + Math.cos(ang) * SPIRAL_RADIUS;
    const z = SPIRAL_CENTER.y + Math.sin(ang) * SPIRAL_RADIUS;
    const y = 96 + t * 34;
    spiralPts.push(new THREE.Vector3(x, y, z));
  }

  // Full ~20.5 km closed loop control points (West Highland spirit, regraded <= 3.5%)
  const ctrl: THREE.Vector3[] = [
    // Return Meadow -> Braehead Halt & Loch Shore (heading -X along north edge of Loch)
    new THREE.Vector3(1150, 50, 2180),
    new THREE.Vector3(380, 31, 2280),
    new THREE.Vector3(-480, 14, 2240),   // Braehead Halt (~s=1600)
    new THREE.Vector3(-1320, 17, 2080),
    new THREE.Vector3(-2120, 28, 1760),
    // Glenmore Stone Viaduct SW climbing
    new THREE.Vector3(-2660, 42, 1180),
    new THREE.Vector3(-2900, 56, 460),
    // Dense Pine Forest & Glenmore Bridge Station
    new THREE.Vector3(-2960, 60, -400),
    new THREE.Vector3(-2800, 64, -1240),
    new THREE.Vector3(-2340, 76, -1980),
    // Peat Moor & Highland Tarn sweeping East into Ben Kestrel Spiral Tunnel
    new THREE.Vector3(-1520, 84, -2380),
    new THREE.Vector3(-580, 89, -2420),
    new THREE.Vector3(380, 92, -2180),
    new THREE.Vector3(1120, 95, -1940),
    ...spiralPts,
    // Upper portal exits at (1550, 130, -1870) heading pure +X!
    new THREE.Vector3(2080, 134, -1840),
    new THREE.Vector3(2720, 146, -1580),
    // Kestrel Gorge Viaduct & Pinecrest Junction
    new THREE.Vector3(3120, 156, -920),
    new THREE.Vector3(3240, 166, -120),
    // Cairn Snowy Mountain Summit Pass
    new THREE.Vector3(3320, 146, 760),
    new THREE.Vector3(3180, 122, 1580),
    new THREE.Vector3(2860, 102, 2220),
    // Long sweeping coastal descent into Fishing Harbour & Kestrel Falls
    new THREE.Vector3(2480, 84, 2660),
    new THREE.Vector3(2060, 76, 2840),
    new THREE.Vector3(1680, 68, 2680),
    new THREE.Vector3(1440, 59, 2380),
  ];

  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'catmullrom', 0.45);
  const rawLength = curve.getLength();

  // Resample uniformly every ~5 meters (~4,100 samples for smooth rails/banking)
  const SAMPLE_COUNT = 4100;
  const sampleStep = rawLength / SAMPLE_COUNT;
  const positions: THREE.Vector3[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    positions.push(curve.getPointAt(i / SAMPLE_COUNT));
  }

  // Smooth vertical transitions gently outside spiral vertical separation zone
  const smoothY = new Float32Array(SAMPLE_COUNT);
  for (let pass = 0; pass < 16; pass++) {
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      let acc = 0;
      const rad = 14;
      for (let k = -rad; k <= rad; k++) {
        acc += positions[(i + k + SAMPLE_COUNT) % SAMPLE_COUNT].y;
      }
      smoothY[i] = acc / (rad * 2 + 1);
    }
    for (let i = 0; i < SAMPLE_COUNT; i++) positions[i].y = smoothY[i];
  }

  // Smoothly level all 4 station platform shelves (<= 0.5% grade) with long ease-in/out ramps
  const findNearestIdx = (tx: number, tz: number, lo: number, hi: number): number => {
    let best = lo;
    let bestD = Infinity;
    for (let i = lo; i < hi; i++) {
      const d = Math.hypot(positions[i].x - tx, positions[i].z - tz);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };
  const cairnMoorIdx = Math.min(SAMPLE_COUNT - 1, Math.round(10000 / sampleStep));
  const platformShelves: Array<{ idx: number; len: number }> = [
    { idx: findNearestIdx(-480, 2240, 0, 800), len: 88 },
    { idx: findNearestIdx(-2960, -400, 700, 1600), len: 92 },
    { idx: cairnMoorIdx, len: 72 },
    { idx: findNearestIdx(3240, -120, 2200, 3300), len: 96 },
    { idx: findNearestIdx(2060, 2840, 3300, 4050), len: 90 },
  ];
  for (const shelf of platformShelves) {
    const targetY = positions[shelf.idx].y;
    const flatHalf = Math.ceil((shelf.len * 0.55) / sampleStep) + 4;
    const blendHalf = flatHalf + 70;
    const prevY = Float32Array.from(positions, (p) => p.y);
    for (let k = -blendHalf; k <= blendHalf; k++) {
      const idx = (shelf.idx + k + SAMPLE_COUNT) % SAMPLE_COUNT;
      const w = 1 - smoothstep(flatHalf, blendHalf, Math.abs(k));
      positions[idx].y = lerp(prevY[idx], targetY, w);
    }
  }
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      let acc = 0;
      const rad = 6;
      for (let k = -rad; k <= rad; k++) {
        acc += positions[(i + k + SAMPLE_COUNT) % SAMPLE_COUNT].y;
      }
      smoothY[i] = acc / (rad * 2 + 1);
    }
    for (let i = 0; i < SAMPLE_COUNT; i++) positions[i].y = smoothY[i];
  }

  // Compute exact cumulative arc lengths
  const cumS = new Float64Array(SAMPLE_COUNT + 1);
  cumS[0] = 0;
  for (let i = 1; i <= SAMPLE_COUNT; i++) {
    cumS[i] = cumS[i - 1] + positions[i % SAMPLE_COUNT].distanceTo(positions[i - 1]);
  }
  const totalLength = cumS[SAMPLE_COUNT];

  // Build base sample objects
  const samples: RouteSample[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = positions[(i - 2 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const next = positions[(i + 2) % SAMPLE_COUNT];
    const tan = new THREE.Vector3().subVectors(next, prev).normalize();
    const flatRight = new THREE.Vector3().crossVectors(tan, WORLD_UP).normalize();
    const horiz = Math.hypot(tan.x, tan.z) || 1;
    const grade = tan.y / horiz;

    samples.push({
      s: cumS[i],
      pos: positions[i],
      tan,
      right: flatRight.clone(),
      up: new THREE.Vector3().crossVectors(flatRight, tan).normalize(),
      flatRight,
      grade,
      curvature: 0,
      bankAngle: 0,
      biome: 'pine_forest',
      inTunnel: false,
      onBridge: false,
      bridgeDepth: 0,
      isStation: false,
    });
  }

  // Curvature & gentle railway superelevation (banking) up to ±3.8 degrees
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const a = samples[(i - 5 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const b = samples[(i + 5) % SAMPLE_COUNT];
    const ds = 10 * sampleStep;
    const crossY = a.tan.z * b.tan.x - a.tan.x * b.tan.z; // signed turn rate
    const rawCurv = crossY / ds;
    samples[i].curvature = rawCurv;
  }
  // Smooth banking angle
  const bankTmp = new Float32Array(SAMPLE_COUNT);
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      let acc = 0;
      for (let k = -8; k <= 8; k++) acc += samples[(i + k + SAMPLE_COUNT) % SAMPLE_COUNT].curvature;
      const avgCurv = acc / 17;
      // Gentle cant leaning INTO the curve (max ~0.062 rad ≈ 3.55°)
      bankTmp[i] = clamp(avgCurv * 14.0, -0.062, 0.062);
    }
    for (let i = 0; i < SAMPLE_COUNT; i++) samples[i].bankAngle = bankTmp[i];
  }

  // Locate exact landmark positions along arc length
  const braeheadS = nearestS(samples, -480, 2240, 0, 4000);
  const glenmoreBridgeS = nearestS(samples, -2960, -400, 3500, 8000);
  const pinecrestS = nearestS(samples, 3240, -120, 11000, 16000);
  const harbourS = nearestS(samples, 1780, 2740, 16000, 20500);
  const summitS = nearestS(samples, 3320, 760, 12500, 17000);

  // Locate spiral tunnel portals strictly outside the vertical helix crossover so neither portal is buried
  const spiralStartS = nearestS(samples, 1550, -1870, 7500, 12000);
  const spiralEndS = nearestS(samples, 1550, -1870, spiralStartS + 900, spiralStartS + 1700);
  const tunnelStartS = spiralStartS - 120;
  const tunnelEndS = spiralEndS + 85;

  // Two signature stone arch viaducts matching prototype heritage
  const glenmoreViaductS = nearestS(samples, -2660, 1180, 2000, 5000);
  const kestrelViaductS = nearestS(samples, 3120, -920, 10500, 14800);

  const viaducts: ViaductDef[] = [
    { name: 'Glenmore Stone Viaduct', sStart: glenmoreViaductS - 180, sEnd: glenmoreViaductS + 180, arches: 11, depth: 32 },
    { name: 'Kestrel Gorge Viaduct', sStart: kestrelViaductS - 165, sEnd: kestrelViaductS + 165, arches: 9, depth: 34 },
  ];

  // Fix Kestrel Falls station location carefully if near harbour
  const kestrelStationS = nearestS(samples, 2060, 2840, 16200, 19800);
  const cairnMoorS = cumS[cairnMoorIdx];
  const cairnElevFt = Math.round(samples[cairnMoorIdx].pos.y * 3.28084);
  const stations: StationDef[] = [
    { id: 'braehead', name: 'Braehead Halt', short: 'BRAEHEAD', elevText: 'Elev. 46 ft', s: braeheadS, platformLen: 88, roofColor: 0x2d4636, sidingSide: 1, sidingLen: 210 },
    { id: 'glenmore_bridge', name: 'Glenmore Bridge', short: 'GLENMORE', elevText: 'Elev. 197 ft', s: glenmoreBridgeS, platformLen: 92, roofColor: 0x244248, sidingSide: 1, sidingLen: 220 },
    { id: 'cairn_moor', name: 'Cairn Moor Halt', short: 'CAIRN MOOR', elevText: `Elev. ${cairnElevFt} ft • Water`, s: cairnMoorS, platformLen: 72, roofColor: 0x3b4852, sidingSide: 1, sidingLen: 0, isWaterStop: true },
    { id: 'pinecrest', name: 'Pinecrest Junction', short: 'PINECREST', elevText: 'Elev. 545 ft', s: pinecrestS, platformLen: 96, roofColor: 0x5c2420, sidingSide: -1, sidingLen: 240 },
    { id: 'kestrel_falls', name: 'Kestrel Falls', short: 'KESTREL FALLS', elevText: 'Elev. 249 ft', s: kestrelStationS, platformLen: 90, roofColor: 0x284730, sidingSide: 1, sidingLen: 210 },
  ];

  // Tag biomes, bridges, tunnels, stations & apply banked right/up basis (zero cant inside stations)
  for (const smp of samples) {
    const s = smp.s;
    let inStation = false;
    let stationFade = 1;
    for (const st of stations) {
      const d = Math.min(wrapMod(s - st.s, totalLength), wrapMod(st.s - s, totalLength));
      if (d < st.platformLen * 0.95) inStation = true;
      stationFade = Math.min(stationFade, smoothstep(st.platformLen * 0.6, st.platformLen * 1.4, d));
    }
    smp.isStation = inStation;

    // Apply banked right/up frame
    const effectiveBank = smp.bankAngle * stationFade;
    smp.bankAngle = effectiveBank;
    const cb = Math.cos(effectiveBank);
    const sb = Math.sin(effectiveBank);
    const baseUp = new THREE.Vector3().crossVectors(smp.flatRight, smp.tan).normalize();
    smp.right.copy(smp.flatRight).multiplyScalar(cb).addScaledVector(baseUp, sb).normalize();
    smp.up.copy(baseUp).multiplyScalar(cb).addScaledVector(smp.flatRight, -sb).normalize();

    // Tunnel flag
    if (s >= tunnelStartS && s <= tunnelEndS) {
      smp.inTunnel = true;
      smp.biome = 'spiral_tunnel';
    }

    // Bridge flag & smooth gorge depth profile
    for (const v of viaducts) {
      const margin = 38;
      if (s >= v.sStart - margin && s <= v.sEnd + margin) {
        const l = smoothstep(v.sStart - margin, v.sStart + 28, s);
        const r = 1 - smoothstep(v.sEnd - 28, v.sEnd + margin, s);
        const d = l * r * v.depth;
        if (d > smp.bridgeDepth) smp.bridgeDepth = d;
        if (s >= v.sStart && s <= v.sEnd) smp.onBridge = true;
      }
    }

    // Biome classification around the 20 km loop
    if (!smp.inTunnel) {
      if (s < 3200 || s > harbourS + 650) smp.biome = 'loch_shore';
      else if (s < 6700) smp.biome = 'pine_forest';
      else if (s < tunnelStartS) smp.biome = 'peat_moor';
      else if (s < kestrelViaductS + 260) smp.biome = 'pine_forest';
      else if (s < harbourS - 1350) smp.biome = 'snow_summit';
      else smp.biome = 'harbour';
    }
  }

  // Fast 2D spatial hash grid for non-tunnel track carving (O(1) terrain height queries, zero string keys!)
  const CELL = 120;
  const HASH_BIAS = 32768;
  const HASH_STRIDE = 65536;
  const grid = new Map<number, RouteSample[]>();
  const allGrid = new Map<number, RouteSample[]>();
  const cellKey = (cx: number, cz: number): number => (cx + HASH_BIAS) * HASH_STRIDE + (cz + HASH_BIAS);

  // Step by 2 (~10m spacing) for terrain query accuracy & speed
  for (let i = 0; i < SAMPLE_COUNT; i += 2) {
    const smp = samples[i];
    const cx = Math.floor(smp.pos.x / CELL);
    const cz = Math.floor(smp.pos.z / CELL);
    const k = cellKey(cx, cz);
    let arrAll = allGrid.get(k);
    if (!arrAll) { arrAll = []; allGrid.set(k, arrAll); }
    arrAll.push(smp);

    if (!smp.inTunnel) {
      let arr = grid.get(k);
      if (!arr) { arr = []; grid.set(k, arr); }
      arr.push(smp);
    }
  }

  function queryGrid(targetMap: Map<number, RouteSample[]>, wx: number, wz: number) {
    const cx = Math.floor(wx / CELL);
    const cz = Math.floor(wz / CELL);
    let bestD2 = Infinity;
    let best: RouteSample | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = targetMap.get(cellKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const s = bucket[i];
          const ex = wx - s.pos.x;
          const ez = wz - s.pos.z;
          const d2 = ex * ex + ez * ez;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = s;
          }
        }
      }
    }
    return { dist: Math.sqrt(bestD2), sample: best };
  }

  function sampleAtSInto(sRaw: number, out: RouteSample): RouteSample {
    const s = wrapMod(sRaw, totalLength);
    const approx = Math.floor((s / totalLength) * SAMPLE_COUNT) % SAMPLE_COUNT;
    // Short local walk for exact arc-length lookup
    let idx = approx;
    while (idx < SAMPLE_COUNT - 1 && samples[idx + 1].s <= s) idx++;
    while (idx > 0 && samples[idx].s > s) idx--;
    const a = samples[idx];
    const b = samples[(idx + 1) % SAMPLE_COUNT];
    const span = idx === SAMPLE_COUNT - 1 ? totalLength - a.s : b.s - a.s;
    const t = span > 1e-4 ? clamp((s - a.s) / span, 0, 1) : 0;

    out.s = s;
    out.pos.lerpVectors(a.pos, b.pos, t);
    out.tan.lerpVectors(a.tan, b.tan, t).normalize();
    out.right.lerpVectors(a.right, b.right, t).normalize();
    out.up.lerpVectors(a.up, b.up, t).normalize();
    out.flatRight.lerpVectors(a.flatRight, b.flatRight, t).normalize();
    out.grade = lerp(a.grade, b.grade, t);
    out.curvature = lerp(a.curvature, b.curvature, t);
    out.bankAngle = lerp(a.bankAngle, b.bankAngle, t);
    out.biome = t < 0.5 ? a.biome : b.biome;
    out.inTunnel = a.inTunnel && b.inTunnel;
    out.onBridge = a.onBridge || b.onBridge;
    out.bridgeDepth = lerp(a.bridgeDepth, b.bridgeDepth, t);
    out.isStation = a.isStation || b.isStation;
    return out;
  }

  function sampleAtS(sRaw: number): RouteSample {
    return sampleAtSInto(sRaw, createRouteSample());
  }

  // Biome & landmark jump bookmarks for the Milestone 1 inspection camera switcher
  const bookmarks: BiomeBookmark[] = [
    { id: 'loch', label: 'Loch & Braehead', s: braeheadS - 60, defaultCam: 'chase' },
    { id: 'glenmore_v', label: 'Glenmore Viaduct', s: glenmoreViaductS - 110, defaultCam: 'drone' },
    { id: 'forest', label: 'Pine Forest', s: glenmoreBridgeS - 90, defaultCam: 'chase' },
    { id: 'moor', label: 'Peat Moor', s: nearestS(samples, -580, -2420, 5000, 10000), defaultCam: 'cab' },
    { id: 'tunnel', label: 'Spiral Tunnel', s: tunnelStartS - 95, defaultCam: 'chase' },
    { id: 'kestrel_v', label: 'Kestrel Viaduct', s: kestrelViaductS - 110, defaultCam: 'drone' },
    { id: 'summit', label: 'Snowy Summit', s: summitS - 80, defaultCam: 'chase' },
    { id: 'harbour', label: 'Fishing Harbour', s: harbourS - 60, defaultCam: 'drone' },
  ];

  return {
    samples,
    totalLength,
    sampleStep,
    stations,
    viaducts,
    tunnel: { sStart: tunnelStartS, sEnd: tunnelEndS, lowerPortalS: tunnelStartS, upperPortalS: tunnelEndS },
    harbourCenterS: harbourS,
    landmarks: {
      ...ROUTE_LANDMARKS,
      harbourS,
    },
    bookmarks,
    sampleAtS,
    sampleAtSInto,
    getNearestNonTunnel: (wx, wz) => queryGrid(grid, wx, wz),
    getNearestAny: (wx, wz) => {
      const r = queryGrid(allGrid, wx, wz);
      return { dist: r.dist, sample: r.sample || samples[0] };
    },
  };
}
