import { fbm2D, ridged2D, lerp, smoothstep, clamp } from './noise';
import {
  LOCH_CENTER,
  LOCH_WATER_Y,
  SEA_CENTER,
  SEA_WATER_Y,
  SPIRAL_CENTER,
  type RouteData,
} from './routeData';

/**
 * Deterministic Highland elevation field combining:
 *  - Reflective Highland Loch basin
 *  - Coastal Fishing Harbour & Sea Loch
 *  - Ben Kestrel mountain massif solidly covering the Spiral Rock Tunnel
 *  - Cairn Snowy Summit massif (> 145 m snowline)
 *  - River gorges beneath both Glenmore & Kestrel stone viaducts
 *  - Strict trackbed & station siding flattening so ZERO terrain clips through rails at any LOD
 */
export function sampleTerrainHeight(
  route: RouteData,
  wx: number,
  wz: number,
  extraTrackDrop = 0,
  corridorPadM = 0
): number {
  // Base rolling Scottish Highland relief
  const macro = fbm2D(wx * 0.00042, wz * 0.00042, 4, 1936);
  const hills = fbm2D(wx * 0.0014, wz * 0.0014, 4, 4021) * 44;
  const ridge = ridged2D(wx * 0.00095, wz * 0.00095, 4, 7331) * 68;
  let h = 18 + macro * 66 + hills * 0.55 + ridge * 0.5;

  // Northern Peat Moor plateau (elevated windswept rolling tableland)
  const moorDist = Math.hypot((wx + 500) * 0.72, wz + 2250);
  const moorBlend = 1 - smoothstep(450, 1450, moorDist);
  h = lerp(h, 82 + fbm2D(wx * 0.0022, wz * 0.0022, 3, 2201) * 26, moorBlend * 0.75);

  // Ben Kestrel towering granite mountain dome solidly burying the entire 360° Spiral Rock Tunnel!
  const spDist = Math.hypot(wx - SPIRAL_CENTER.x, wz - SPIRAL_CENTER.y);
  const spiralDome = (1 - smoothstep(245, 455, spDist)) * 124;
  const spiralCrags = (1 - smoothstep(180, 410, spDist)) * ridged2D(wx * 0.006, wz * 0.006, 3, 5503) * 28;
  h += spiralDome + spiralCrags;

  // Cairn Snowy Summit alpine massif rising dramatically just EAST of the mountain pass!
  const sumDist = Math.hypot((wx - 4050) * 0.86, (wz - 920) * 0.80);
  const sumPeak = (1 - smoothstep(260, 1480, sumDist)) * 175;
  const sumCrag = (1 - smoothstep(240, 1200, sumDist)) * ridged2D(wx * 0.0045, wz * 0.0045, 4, 8821) * 52;
  h += sumPeak + sumCrag;

  // Far horizon Highland peaks wrapping the entire world so sky never meets flat edge
  const worldR = Math.hypot(wx, wz);
  const rim = smoothstep(3250, 4400, worldR);
  h += rim * (145 + ridged2D(wx * 0.0011, wz * 0.0011, 3, 9911) * 165);

  // Reflective Highland Loch basin hugging Braehead Halt (LOCH_WATER_Y = 8.0m)
  const lochDx = (wx - LOCH_CENTER.x) / 1280;
  const lochDz = (wz - LOCH_CENTER.y) / 740;
  const lochR = Math.hypot(lochDx, lochDz);
  if (lochR < 1.38) {
    const basin = 1 - smoothstep(0.62, 1.24, lochR);
    h = lerp(h, LOCH_WATER_Y - 12.5, basin);
  }

  // Coastal Fishing Harbour bay & Sea Loch south-east (SEA_WATER_Y = 3.5m)
  const seaDx = (wx - SEA_CENTER.x) / 1320;
  const seaDz = (wz - SEA_CENTER.y) / 780;
  const seaR = Math.hypot(seaDx, seaDz);
  if (seaR < 1.35) {
    const seaBasin = 1 - smoothstep(0.55, 1.22, seaR);
    h = lerp(h, SEA_WATER_Y - 14.0, seaBasin);
  }

  // Carve strict railway corridor, station shelves, and bridge gorges (ignoring tunnel!)
  const { dist, sample } = route.getNearestNonTunnel(wx, wz);
  if (sample) {
    const trackY = sample.pos.y;
    if (sample.bridgeDepth > 0.25) {
      // Deep river valley gorge plunging beneath Glenmore & Kestrel viaduct arches
      const gorgeBottom = trackY - sample.bridgeDepth - 2.2;
      const gorgeInner = Math.max(24, corridorPadM * 1.1);
      const gorgeOuter = Math.max(155, corridorPadM * 2.2);
      const across = smoothstep(gorgeInner, gorgeOuter, dist);
      h = Math.min(h, lerp(gorgeBottom, h, across));
      const gorgeHardR = Math.max(16, corridorPadM * 0.9);
      if (dist < gorgeHardR) {
        h = Math.min(h, trackY - sample.bridgeDepth * 0.65 - 1.5);
      }
    } else if (sample.isStation) {
      // Wide dead-flat shelf accommodating platforms, buildings, passing sidings & goods sheds
      const flatH = trackY - 0.72 - extraTrackDrop;
      const stInner = Math.max(24.0, corridorPadM * 1.12);
      const stOuter = Math.max(66.0, stInner + 42.0);
      const blend = smoothstep(stInner, stOuter, dist);
      h = lerp(flatH, h, blend);
      if (corridorPadM > 0 && dist < stInner) {
        h = Math.min(h, flatH);
      }
    } else {
      // Wide open cutting/embankment shelf so coarse LOD terrain triangles NEVER bridge over rails.
      // Tighten slightly around Ben Kestrel spiral portals so upper bore stays buried inside rock.
      const inSpiralApproach = spDist < 380;
      const innerR = inSpiralApproach
        ? Math.min(26.0, Math.max(14.0, corridorPadM * 0.95))
        : Math.max(20.0, corridorPadM * 1.22);
      const outerR = inSpiralApproach
        ? Math.max(42.0, innerR + 28.0)
        : Math.max(108.0, innerR + 82.0);
      const flatH = trackY - 0.85 - extraTrackDrop;
      const blend = smoothstep(innerR, outerR, dist);
      h = lerp(flatH, h, blend);
      const clampR = inSpiralApproach
        ? Math.min(24.0, Math.max(13.0, corridorPadM * 0.85))
        : Math.max(16.0, corridorPadM * 1.10);
      if (dist < clampR) {
        h = Math.min(h, trackY - 0.82 - extraTrackDrop);
      }
    }
  }

  return clamp(h, -18, 420);
}

/**
 * Pure archway cutout test matching the GLSL fragment discard in terrain.ts identically.
 * Cuts terrain strictly inside the vaulted tunnel portal mouth so mountain faces never plug the bore.
 */
export function isInsidePortalArch(
  wx: number,
  wy: number,
  wz: number,
  portalPos: { x: number; y: number; z: number },
  intoDir: { x: number; y: number; z: number }
): boolean {
  const dx = wx - portalPos.x;
  const dy = wy - portalPos.y;
  const dz = wz - portalPos.z;
  const along = dx * intoDir.x + dy * intoDir.y + dz * intoDir.z;
  if (along < -16 || along > 42) return false;
  const hlen = Math.hypot(intoDir.x, intoDir.z) || 1;
  const rx = -intoDir.z / hlen;
  const rz = intoDir.x / hlen;
  const lat = Math.abs(dx * rx + dz * rz);
  if (lat > 3.42) return false;
  const relY = dy - along * intoDir.y;
  if (relY < -0.35) return false;
  if (relY <= 3.20) return true;
  const archDy = relY - 3.20;
  return lat * lat + archDy * archDy <= 3.42 * 3.42;
}

/** Determine terrain biome color blend weights (meadow, peat, granite, snow) */
export function sampleTerrainColor(wx: number, wz: number, y: number, slopeY: number): [number, number, number] {
  // slopeY: normal.y (1 = flat, 0 = vertical cliff)
  const rockMask = clamp(smoothstep(0.84, 0.58, slopeY) + smoothstep(170, 240, y) * 0.45, 0, 1);
  const snowMask = smoothstep(142, 178, y) * smoothstep(0.55, 0.78, slopeY);

  // Highland peat moor patch (north)
  const moorDist = Math.hypot((wx + 500) * 0.68, wz + 2250);
  const moorMask = (1 - smoothstep(450, 1550, moorDist)) * smoothstep(40, 68, y);

  // Coastal sand / shingle shore near water lines
  const nearLoch = Math.hypot((wx - LOCH_CENTER.x) / 1180, (wz - LOCH_CENTER.y) / 690) < 1.32 && y < LOCH_WATER_Y + 3.2;
  const nearSea = Math.hypot((wx - SEA_CENTER.x) / 1280, (wz - SEA_CENTER.y) / 760) < 1.32 && y < SEA_WATER_Y + 4.0;

  const macro = fbm2D(wx * 0.0028, wz * 0.0028, 2, 123);
  // Base meadow green (rich Scottish moss/olive)
  let r = lerp(0.32, 0.46, macro);
  let g = lerp(0.45, 0.56, macro);
  let b = lerp(0.20, 0.27, macro);

  // Blend peat moorland heather bronze-purple
  r = lerp(r, 0.42 + macro * 0.1, moorMask);
  g = lerp(g, 0.29 + macro * 0.07, moorMask);
  b = lerp(b, 0.26 + macro * 0.12, moorMask);

  // Blend shoreline pebble/sand
  if (nearLoch || nearSea) {
    const shMask = nearSea ? (1 - smoothstep(SEA_WATER_Y, SEA_WATER_Y + 4.0, y)) : (1 - smoothstep(LOCH_WATER_Y, LOCH_WATER_Y + 3.2, y));
    r = lerp(r, 0.50, shMask * 0.72);
    g = lerp(g, 0.44, shMask * 0.72);
    b = lerp(b, 0.34, shMask * 0.72);
  }

  // Blend exposed granite cliff rock
  r = lerp(r, 0.44, rockMask);
  g = lerp(g, 0.42, rockMask);
  b = lerp(b, 0.39, rockMask);

  // Blend crisp wind-blown alpine summit snow
  r = lerp(r, 0.88, snowMask);
  g = lerp(g, 0.91, snowMask);
  b = lerp(b, 0.95, snowMask);

  return [r, g, b];
}

/**
 * Pure height-based valley mist factor matching terrain.ts and water GLSL shaders.
 * Pools mist at low loch/harbour/gorge elevations while high ridges pierce cleanly above.
 */
export function computeHeightFogFactor(
  worldY: number,
  viewDist: number,
  baseY: number,
  falloff: number,
  density: number
): number {
  if (density <= 0 || viewDist <= 0) return 0;
  const heightTerm = Math.exp(-Math.max(0, worldY - baseY) * Math.max(0, falloff));
  const distTerm = 1 - Math.exp(-viewDist * density * 0.0028);
  return clamp(heightTerm * distTerm * clamp(density, 0, 1.5), 0, 0.92);
}

/**
 * Pure directional shadow-frustum edge fade matching terrain.ts GLSL.
 * Returns 1.0 in [0.06..0.94], exact 0.0 for borders < 0.02 or > 0.98 (or z outside [0..1]).
 */
export function computeShadowFrustumFade(u: number, v: number, z: number): number {
  if (z < 0 || z > 1) return 0;
  const fx = smoothstep(0.02, 0.06, u) * smoothstep(0.98, 0.94, u);
  const fy = smoothstep(0.02, 0.06, v) * smoothstep(0.98, 0.94, v);
  return clamp(fx * fy, 0, 1);
}

/**
 * Pure water shoreline absorption, foam band, and soft edge alpha matching water GLSL.
 */
export function computeWaterShoreline(
  depth: number,
  wavePhase = 0
): { alpha: number; foam: number; depthFactor: number } {
  if (depth <= 0) return { alpha: 0, foam: 0, depthFactor: 0 };
  const alpha = smoothstep(0.0, 0.40, depth) * 0.94;
  const depthFactor = clamp((depth - 0.6) / 3.9, 0, 1);
  const foamBand = smoothstep(0.0, 0.14, depth) * (1 - smoothstep(0.28, 0.85, depth));
  const waveMod = 0.62 + 0.38 * Math.sin(wavePhase);
  const foam = clamp(foamBand * waveMod, 0, 1);
  return { alpha, foam, depthFactor };
}
