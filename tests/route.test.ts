import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRoute, ROUTE_LANDMARKS, SPIRAL_CENTER, type RouteSample } from '../src/world/routeData';
import { createRouteSample } from '../src/world/routeData';
import { isInsidePortalArch, sampleTerrainHeight } from '../src/world/terrainMath';
import { buildChunkGeometry, CHUNK_SIZE } from '../src/world/terrain';
import { QUALITY_PRESETS, type QualityTierId } from '../src/config/quality';
import {
  TREE_MAX_SLOPE,
  TREE_ROOT_EMBED_M,
  POLE_PORTAL_CLEARANCE_M,
  POLE_VIADUCT_CLEARANCE_M,
  POLE_MAX_TRACK_DROP_M,
  computeTerrainSlope,
  isTelegraphPoleAllowed,
} from '../src/world/vegetation';
import { VIADUCT_APPROACH_LEN_M, PORTAL_COLLAR_BOUNDS } from '../src/world/structures';
import { STOP_BOARD_LOCAL_Z } from '../src/world/operationsLogic';
import { computePiperPlacement } from '../src/career/moments';
import { sampleGradientAhead } from '../src/game/scoring';
import { resolveLevelSignals, resolveLevelSpeedZones } from '../src/game/scoring';
import { HARBOUR_LOOP } from '../src/game/levels/harbourLoop';

function sampleChunkSurfaceY(
  geo: THREE.BufferGeometry,
  segs: number,
  cx: number,
  cz: number,
  wx: number,
  wz: number,
): number {
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const cell = CHUNK_SIZE / segs;
  const u = (wx - x0) / cell;
  const v = (wz - z0) / cell;
  const ix = Math.max(0, Math.min(segs - 1, Math.floor(u)));
  const iz = Math.max(0, Math.min(segs - 1, Math.floor(v)));
  const fu = u - ix;
  const fv = v - iz;
  const pos = geo.attributes.position;
  const stride = segs + 1;
  const y00 = pos.getY(iz * stride + ix);
  const y10 = pos.getY(iz * stride + ix + 1);
  const y01 = pos.getY((iz + 1) * stride + ix);
  const y11 = pos.getY((iz + 1) * stride + ix + 1);
  if (fu + fv <= 1) return y00 + fu * (y10 - y00) + fv * (y01 - y00);
  return y11 + (1 - fu) * (y01 - y11) + (1 - fv) * (y10 - y11);
}

function assertSampleEqual(actual: RouteSample, expected: RouteSample, label: string): void {
  assert.equal(actual.s, expected.s, `${label}: s`);
  assert.deepEqual(actual.pos.toArray(), expected.pos.toArray(), `${label}: pos`);
  assert.deepEqual(actual.tan.toArray(), expected.tan.toArray(), `${label}: tan`);
  assert.deepEqual(actual.right.toArray(), expected.right.toArray(), `${label}: right`);
  assert.deepEqual(actual.up.toArray(), expected.up.toArray(), `${label}: up`);
  assert.deepEqual(actual.flatRight.toArray(), expected.flatRight.toArray(), `${label}: flatRight`);
  assert.equal(actual.grade, expected.grade, `${label}: grade`);
  assert.equal(actual.curvature, expected.curvature, `${label}: curvature`);
  assert.equal(actual.bankAngle, expected.bankAngle, `${label}: bankAngle`);
  assert.equal(actual.biome, expected.biome, `${label}: biome`);
  assert.equal(actual.inTunnel, expected.inTunnel, `${label}: inTunnel`);
  assert.equal(actual.onBridge, expected.onBridge, `${label}: onBridge`);
  assert.equal(actual.bridgeDepth, expected.bridgeDepth, `${label}: bridgeDepth`);
  assert.equal(actual.isStation, expected.isStation, `${label}: isStation`);
}

test('route builds a valid finite closed ~20.4 km loop', () => {
  const route = buildRoute();
  assert.ok(route.totalLength > 20_000 && route.totalLength < 21_000, `unexpected length ${route.totalLength}`);
  assert.equal(route.stations.length, 5);
  assert.equal(route.viaducts.length, 2);
  assert.ok(route.samples.length > 4000);

  for (const smp of route.samples) {
    assert.ok(Number.isFinite(smp.pos.x) && Number.isFinite(smp.pos.y) && Number.isFinite(smp.pos.z));
    assert.ok(Number.isFinite(smp.tan.x) && Number.isFinite(smp.tan.y) && Number.isFinite(smp.tan.z));
    assert.ok(Number.isFinite(smp.grade));
    assert.ok(Number.isFinite(smp.curvature));
  }

  const a = route.sampleAtS(0);
  const b = route.sampleAtS(route.totalLength);
  assert.ok(a.pos.distanceTo(b.pos) < 0.01);
});

test('every route sample has |grade| <= 3.5%', () => {
  const route = buildRoute();
  let worst = 0;
  let worstS = 0;
  for (const smp of route.samples) {
    const absG = Math.abs(smp.grade);
    if (absG > worst) { worst = absG; worstS = smp.s; }
    assert.ok(absG <= 0.035, `sample at s=${smp.s.toFixed(1)} (${smp.biome}) exceeds 3.5% grade: ${(smp.grade * 100).toFixed(2)}%`);
  }
  assert.ok(worst <= 0.035, `max |grade| ${(worst * 100).toFixed(2)}% at s=${worstS.toFixed(0)}`);
});

test('every station platform sample has |grade| <= 0.5% and Kestrel Falls sits near 76 m', () => {
  const route = buildRoute();
  for (const st of route.stations) {
    const half = st.platformLen * 0.5;
    for (let ds = -half; ds <= half; ds += 1) {
      const smp = route.sampleAtS(st.s + ds);
      assert.ok(Math.abs(smp.grade) <= 0.005, `${st.name} at ds=${ds}m exceeds 0.5% grade: ${(smp.grade * 100).toFixed(2)}%`);
    }
  }
  const kestrel = route.stations.find((s) => s.id === 'kestrel_falls')!;
  const kPos = route.sampleAtS(kestrel.s).pos;
  assert.ok(kPos.y >= 74 && kPos.y <= 78, `expected Kestrel Falls around 76 m, got ${kPos.y.toFixed(2)} m`);
});

test('spiral tunnel geometry and elevations remain unchanged', () => {
  const route = buildRoute();
  const { sStart, sEnd } = route.tunnel;
  const tunnelLen = sEnd - sStart;
  assert.ok(tunnelLen > 1450 && tunnelLen < 1700, `unexpected tunnel length ${tunnelLen}`);

  const lowerY = route.sampleAtS(sStart).pos.y;
  const upperY = route.sampleAtS(sEnd).pos.y;
  assert.ok(Math.abs(lowerY - 96) < 2.5, `expected lower portal ~96 m, got ${lowerY.toFixed(2)} m`);
  assert.ok(Math.abs(upperY - 130) < 2.5, `expected upper portal ~130 m, got ${upperY.toFixed(2)} m`);

  let maxSpiralG = 0;
  for (const smp of route.samples) {
    if (smp.inTunnel && Math.abs(smp.grade) > maxSpiralG) maxSpiralG = Math.abs(smp.grade);
  }
  assert.ok(maxSpiralG > 0.024 && maxSpiralG <= 0.028, `unexpected spiral max grade ${(maxSpiralG * 100).toFixed(2)}%`);
});

test('no non-tunnel route sample is buried or floating above terrain', () => {
  const route = buildRoute();
  for (const smp of route.samples) {
    if (smp.inTunnel) continue;
    const h = sampleTerrainHeight(route, smp.pos.x, smp.pos.z);
    assert.ok(h <= smp.pos.y - 0.5, `buried track at s=${smp.s.toFixed(0)} (${smp.biome}): terrain=${h.toFixed(2)} track=${smp.pos.y.toFixed(2)}`);
    const nearBridge = route.viaducts.some((v) => smp.s >= v.sStart - 45 && smp.s <= v.sEnd + 45);
    if (!nearBridge && !smp.onBridge && smp.bridgeDepth < 0.25) {
      assert.ok(h >= smp.pos.y - 1.5, `floating track at s=${smp.s.toFixed(0)} (${smp.biome}): terrain=${h.toFixed(2)} track=${smp.pos.y.toFixed(2)}`);
    }
  }
});

test('sampleGradientAhead returns 15 samples matching route.sampleAtS over 1500 m', () => {
  const route = buildRoute();
  const startS = route.stations.find((s) => s.id === 'braehead')!.s;
  const endS = route.stations.find((s) => s.id === 'glenmore_bridge')!.s;
  const strip = sampleGradientAhead(route, startS, endS, 1500, 15);

  assert.equal(strip.length, 15);
  for (let i = 0; i < strip.length; i++) {
    const smp = route.sampleAtS(startS + i * 100);
    assert.equal(strip[i].distM, i * 100);
    assert.ok(Math.abs(strip[i].gradePct - smp.grade * 100) < 1e-6);
    assert.equal(strip[i].onBridge, smp.onBridge);
  }

  const approachStrip = sampleGradientAhead(route, endS - 500, endS, 1500, 15);
  assert.ok(approachStrip.some((b) => b.isStop), 'Expected isStop marker near Glenmore Bridge');
});

test('Cairn Moor Halt splits the 10 km Glenmore-Pinecrest gap into two <= 6 km legs', () => {
  const route = buildRoute();
  const glen = route.stations.find((s) => s.id === 'glenmore_bridge')!;
  const cairn = route.stations.find((s) => s.id === 'cairn_moor')!;
  const pine = route.stations.find((s) => s.id === 'pinecrest')!;

  assert.ok(cairn, 'Expected cairn_moor station');
  assert.equal(cairn.isWaterStop, true);
  assert.ok(cairn.s > glen.s && cairn.s < pine.s, 'Cairn Moor must sit between Glenmore and Pinecrest');

  const legA = cairn.s - glen.s;
  const legB = pine.s - cairn.s;
  assert.ok(legA <= 6000 && legB <= 6000, `Expected both legs <= 6 km, got ${legA.toFixed(0)} m and ${legB.toFixed(0)} m`);

  for (let ds = -cairn.platformLen * 0.5; ds <= cairn.platformLen * 0.5; ds += 1) {
    const smp = route.sampleAtS(cairn.s + ds);
    assert.ok(Math.abs(smp.grade) <= 0.005, `Cairn Moor platform exceeds 0.5%: ${(smp.grade * 100).toFixed(2)}%`);
  }
});

test('harbour_loop signals resolve seam-safely and route.landmarks centralizes anchors', () => {
  const route = buildRoute();
  assert.equal(route.landmarks.deerS, ROUTE_LANDMARKS.deerS);
  assert.equal(route.landmarks.piperS, ROUTE_LANDMARKS.piperS);
  assert.equal(route.landmarks.ghostS, ROUTE_LANDMARKS.ghostS);
  assert.equal(route.landmarks.snowdriftS, ROUTE_LANDMARKS.snowdriftS);
  assert.equal(route.landmarks.summitS, 16400);
  assert.equal(route.landmarks.harbourS, route.harbourCenterS);

  const sigs = resolveLevelSignals(HARBOUR_LOOP, route);
  assert.equal(sigs.length, 3);
  for (const sg of sigs) {
    assert.ok(sg.s >= 0 && sg.s < route.totalLength, `Signal ${sg.id} out of loop bounds: ${sg.s}`);
  }
  const zones = resolveLevelSpeedZones(HARBOUR_LOOP, route);
  for (const z of zones) {
    assert.ok(z.sStart >= 0 && z.sStart < route.totalLength, `Zone ${z.reason} sStart out of bounds: ${z.sStart}`);
    assert.ok(z.sEnd >= 0 && z.sEnd < route.totalLength, `Zone ${z.reason} sEnd out of bounds: ${z.sEnd}`);
  }
});

test('sampleGradientAhead wraps cleanly across the s = 0 loop seam', () => {
  const route = buildRoute();
  const brae = route.stations.find((s) => s.id === 'braehead')!;

  const seamStrip = sampleGradientAhead(route, 19900, 400, 1500, 15);
  assert.equal(seamStrip.length, 15);
  assert.ok(seamStrip.some((b) => b.isStop), 'Expected isStop marker across s=0 wraparound seam');

  const braeStrip = sampleGradientAhead(route, 19900, brae.s, 2500, 25);
  assert.equal(braeStrip.length, 25);
  assert.ok(braeStrip.some((b) => b.isStop), 'Expected isStop marker at Braehead Halt across loop seam');
});

test('STOP_BOARD_LOCAL_Z aligns locomotive nose near 0 m stop offset and fits inside shortest platform', () => {
  const locoFrontBufferZ = -9.08;
  assert.ok(Math.abs(STOP_BOARD_LOCAL_Z - locoFrontBufferZ) <= 0.5, `Expected STOP_BOARD_LOCAL_Z (${STOP_BOARD_LOCAL_Z}) within 0.5 m of loco front (${locoFrontBufferZ})`);
  const route = buildRoute();
  const minHalfPlatform = Math.min(...route.stations.map((s) => s.platformLen)) * 0.5;
  assert.ok(Math.abs(STOP_BOARD_LOCAL_Z) < minHalfPlatform, `Expected |STOP_BOARD_LOCAL_Z| (${Math.abs(STOP_BOARD_LOCAL_Z)}) inside shortest half-platform (${minHalfPlatform} m)`);
});

test('zero triangulated terrain encroachments at rendered LOD 0 across all 4 tiers and non-spiral LOD 1/2', () => {
  const route = buildRoute();
  const p0 = route.sampleAtS(route.tunnel.lowerPortalS);
  const p1 = route.sampleAtS(route.tunnel.upperPortalS);
  const p0Into = p0.tan.clone().normalize();
  const p1Into = p1.tan.clone().negate().normalize();

  for (const qid of ['high', 'medium', 'low', 'mobile'] as QualityTierId[]) {
    const q = QUALITY_PRESETS[qid];
    for (const lod of [0, 1, 2] as const) {
      const segs = lod === 0 ? q.terrainHighSegs : lod === 1 ? q.terrainMidSegs : q.terrainLowSegs;
      const cache = new Map<string, THREE.BufferGeometry>();
      try {
        for (const smp of route.samples) {
          if (smp.inTunnel) continue;
          const spDist = Math.hypot(smp.pos.x - SPIRAL_CENTER.x, smp.pos.z - SPIRAL_CENTER.y);
          const cellStep = CHUNK_SIZE / segs;
          if (lod > 0 && spDist < 380 + cellStep) continue;

          const cx = Math.floor(smp.pos.x / CHUNK_SIZE);
          const cz = Math.floor(smp.pos.z / CHUNK_SIZE);
          const k = `${cx},${cz}`;
          let geo = cache.get(k);
          if (!geo) {
            geo = buildChunkGeometry(route, cx, cz, segs, lod);
            cache.set(k, geo);
          }
          const my = sampleChunkSurfaceY(geo, segs, cx, cz, smp.pos.x, smp.pos.z);
          if (my > smp.pos.y - 0.15) {
            const cutByPortal =
              isInsidePortalArch(smp.pos.x, my, smp.pos.z, p0.pos, p0Into) ||
              isInsidePortalArch(smp.pos.x, my, smp.pos.z, p1.pos, p1Into);
            assert.ok(cutByPortal, `${qid} LOD${lod} terrain encroaches at s=${smp.s.toFixed(0)} (${smp.biome}): mesh=${my.toFixed(2)} vs track=${smp.pos.y.toFixed(2)}`);
          }
        }
      } finally {
        for (const g of cache.values()) g.dispose();
      }
    }
  }
});

test('isInsidePortalArch opens both Ben Kestrel tunnel mouths while preserving roof and trackbed', () => {
  const route = buildRoute();
  for (const [label, s, sign] of [
    ['lower', route.tunnel.lowerPortalS, 1],
    ['upper', route.tunnel.upperPortalS, -1],
  ] as const) {
    const sp = route.sampleAtS(s);
    const into = sp.tan.clone().multiplyScalar(sign).normalize();
    assert.equal(isInsidePortalArch(sp.pos.x + into.x * 5, sp.pos.y + into.y * 5 + 2.0, sp.pos.z + into.z * 5, sp.pos, into), true, `${label} portal mouth center should be cut out`);
    assert.equal(isInsidePortalArch(sp.pos.x + into.x * 5, sp.pos.y + into.y * 5 + 12.0, sp.pos.z + into.z * 5, sp.pos, into), false, `${label} portal roof must stay solid`);
    assert.equal(isInsidePortalArch(sp.pos.x + into.x * 5, sp.pos.y + into.y * 5 - 0.6, sp.pos.z + into.z * 5, sp.pos, into), false, `${label} portal trackbed must stay solid`);
  }
});

test('telegraph pole placement clears portals, viaducts, and deep gorge drops', () => {
  const route = buildRoute();
  let allowedCount = 0;
  for (let s = 40; s < route.totalLength - 40; s += 68) {
    const chk = isTelegraphPoleAllowed(route, s);
    if (!chk.ok) continue;
    allowedCount++;
    const sp = route.sampleAtS(s);
    assert.ok(
      Math.abs(s - route.tunnel.lowerPortalS) >= POLE_PORTAL_CLEARANCE_M &&
      Math.abs(s - route.tunnel.upperPortalS) >= POLE_PORTAL_CLEARANCE_M,
      `pole too close to tunnel portal at s=${s}`,
    );
    for (const pS of [route.tunnel.lowerPortalS, route.tunnel.upperPortalS]) {
      const pPos = route.sampleAtS(pS).pos;
      const distXZ = Math.hypot(chk.px - pPos.x, chk.pz - pPos.z);
      assert.ok(!(distXZ < POLE_PORTAL_CLEARANCE_M && Math.abs(chk.py - pPos.y) < 16), `pole XZ too close to portal at s=${s} (dist=${distXZ.toFixed(1)} m)`);
    }
    for (const v of route.viaducts) {
      assert.ok(s < v.sStart - POLE_VIADUCT_CLEARANCE_M || s > v.sEnd + POLE_VIADUCT_CLEARANCE_M, `pole too close to viaduct ${v.name} at s=${s}`);
    }
    assert.ok(Math.abs(chk.py - sp.pos.y) <= POLE_MAX_TRACK_DROP_M, `pole dropped ${(chk.py - sp.pos.y).toFixed(1)} m from track at s=${s}`);
  }
  assert.ok(allowedCount > 100, `Expected >100 valid telegraph poles, got ${allowedCount}`);
  assert.equal(isTelegraphPoleAllowed(route, route.tunnel.lowerPortalS).ok, false);
  assert.equal(isTelegraphPoleAllowed(route, 15000).ok, false);
});

test('tree grounding slope cap, root embed depth, and terrain slope detection', () => {
  const route = buildRoute();
  assert.ok(TREE_MAX_SLOPE <= 0.60, `TREE_MAX_SLOPE too permissive: ${TREE_MAX_SLOPE}`);
  assert.ok(TREE_ROOT_EMBED_M >= 2.2, `TREE_ROOT_EMBED_M too shallow: ${TREE_ROOT_EMBED_M}`);

  const braehead = route.stations.find((st) => st.id === 'braehead')!;
  const bSp = route.sampleAtS(braehead.s);
  const bSlope = computeTerrainSlope(route, bSp.pos.x, bSp.pos.z);
  assert.ok(bSlope < 0.1, `Expected Braehead platform slope < 0.1, got ${bSlope.toFixed(3)}`);

  let maxPeakSlope = 0;
  for (let r = 80; r <= 340; r += 40) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const sl = computeTerrainSlope(route, SPIRAL_CENTER.x + Math.cos(a) * r, SPIRAL_CENTER.y + Math.sin(a) * r);
      if (sl > maxPeakSlope) maxPeakSlope = sl;
    }
  }
  assert.ok(maxPeakSlope > 0.6, `Expected steep Ben Kestrel slope > 0.6, got ${maxPeakSlope.toFixed(3)}`);
});

test('viaduct approach abutment length, grounded piers, and tucked tunnel collars', () => {
  const route = buildRoute();
  assert.ok(VIADUCT_APPROACH_LEN_M >= 40, `Expected approach abutments >= 40 m, got ${VIADUCT_APPROACH_LEN_M}`);
  for (const v of route.viaducts) {
    const spanLen = (v.sEnd - v.sStart) / v.arches;
    for (let i = 0; i <= v.arches; i++) {
      const smp = route.sampleAtS(v.sStart + i * spanLen);
      const gY = Math.min(
        sampleTerrainHeight(route, smp.pos.x, smp.pos.z),
        sampleTerrainHeight(route, smp.pos.x + smp.flatRight.x * 3, smp.pos.z + smp.flatRight.z * 3),
        sampleTerrainHeight(route, smp.pos.x - smp.flatRight.x * 3, smp.pos.z - smp.flatRight.z * 3),
      );
      const pierH = Math.max(v.depth + 14, smp.pos.y - gY + 12);
      const pierBottom = smp.pos.y - pierH - 0.65;
      assert.ok(pierBottom <= gY - 8.0, `${v.name} pier ${i} not deeply grounded: bottom=${pierBottom.toFixed(2)} vs ground=${gY.toFixed(2)}`);
    }
  }
  assert.ok(PORTAL_COLLAR_BOUNDS.halfWidth < 7.2, `Collar halfWidth (${PORTAL_COLLAR_BOUNDS.halfWidth}) exceeds wall`);
  assert.ok(PORTAL_COLLAR_BOUNDS.maxY < 8.6, `Collar maxY (${PORTAL_COLLAR_BOUNDS.maxY}) exceeds headwall`);
  assert.ok(PORTAL_COLLAR_BOUNDS.frontZ <= -1.0, `Collar frontZ (${PORTAL_COLLAR_BOUNDS.frontZ}) protrudes past facade`);
});

test('Highland Piper granite crag grounds beneath lowest terrain and supports boots above valley floor', () => {
  const route = buildRoute();
  const placement = computePiperPlacement(route);
  assert.ok(placement.cragBottomY <= placement.groundY - 2.0, `Piper crag bottom (${placement.cragBottomY.toFixed(2)}) must sit >=2m below ground (${placement.groundY.toFixed(2)})`);
  assert.ok(placement.piperY > placement.groundY, `Piper (${placement.piperY.toFixed(2)}) should stand above valley ground (${placement.groundY.toFixed(2)})`);
});

test('route.sampleAtSInto matches sampleAtS bit-for-bit and packed spatial hash matches brute force', () => {
  const route = buildRoute();
  const len = route.totalLength;
  const out = createRouteSample();
  const testSValues = [
    -125.4, -0.01, 0, 0.5, 12.34,
    route.stations[0].s, route.stations[1].s, route.stations[2].s, route.stations[3].s, route.stations[4].s,
    route.viaducts[0].sStart, (route.viaducts[0].sStart + route.viaducts[0].sEnd) * 0.5, route.viaducts[0].sEnd,
    route.viaducts[1].sStart, route.viaducts[1].sEnd,
    route.tunnel.sStart - 5, route.tunnel.sStart + 50, (route.tunnel.sStart + route.tunnel.sEnd) * 0.5, route.tunnel.sEnd + 5,
    route.landmarks.deerS, route.landmarks.piperS, route.landmarks.ghostS, route.landmarks.summitS,
    len - 0.01, len + 12.5,
  ];
  for (const s of testSValues) {
    const ret = route.sampleAtSInto(s, out);
    assert.equal(ret, out, `sampleAtSInto(${s}) must return out in place`);
    assertSampleEqual(ret, route.sampleAtS(s), `s=${s}`);
  }

  const probeCoords: Array<[number, number]> = [
    ...route.stations.slice(0, 5).map((st): [number, number] => {
      const sp = route.sampleAtS(st.s);
      return [sp.pos.x + 12, sp.pos.z - 8];
    }),
    (() => {
      const sp = route.sampleAtS((route.tunnel.sStart + route.tunnel.sEnd) * 0.5);
      return [sp.pos.x + 5, sp.pos.z + 5] as [number, number];
    })(),
    (() => {
      const sp = route.sampleAtS(route.tunnel.lowerPortalS + 100);
      return [sp.pos.x - 18, sp.pos.z + 10] as [number, number];
    })(),
    [-350, 1540], [-800, -400], [-1200, 900], [1550, -1650], [1720, 3160],
    [400, -900], [0, 0], [2500, 2500], [-2500, -2500],
    [route.sampleAtS(route.landmarks.summitS).pos.x - 35, route.sampleAtS(route.landmarks.summitS).pos.z + 25],
    [route.sampleAtS(route.landmarks.harbourS).pos.x + 28, route.sampleAtS(route.landmarks.harbourS).pos.z - 22],
    [route.sampleAtS(3500).pos.x + 90, route.sampleAtS(3500).pos.z - 60],
    [-1900, 2600],
  ];
  assert.equal(probeCoords.length, 20);

  const CELL = 120;
  for (const [wx, wz] of probeCoords) {
    const qcx = Math.floor(wx / CELL);
    const qcz = Math.floor(wz / CELL);
    let bruteAnyDist = Infinity;
    let bruteNonTunnelDist = Infinity;
    for (let i = 0; i < route.samples.length; i += 2) {
      const sp = route.samples[i];
      const scx = Math.floor(sp.pos.x / CELL);
      const scz = Math.floor(sp.pos.z / CELL);
      if (Math.abs(scx - qcx) > 1 || Math.abs(scz - qcz) > 1) continue;
      const d = Math.hypot(wx - sp.pos.x, wz - sp.pos.z);
      if (d < bruteAnyDist) bruteAnyDist = d;
      if (!sp.inTunnel && d < bruteNonTunnelDist) bruteNonTunnelDist = d;
    }

    const gotAny = route.getNearestAny(wx, wz);
    if (Number.isFinite(bruteAnyDist)) {
      assert.ok(Math.abs(gotAny.dist - bruteAnyDist) < 1e-6, `getNearestAny(${wx}, ${wz}): got ${gotAny.dist}, brute ${bruteAnyDist}`);
    } else {
      assert.equal(gotAny.dist, Infinity, `getNearestAny(${wx}, ${wz}) expected Infinity outside 3x3 window`);
    }

    const gotNonTunnel = route.getNearestNonTunnel(wx, wz);
    if (Number.isFinite(bruteNonTunnelDist)) {
      assert.ok(gotNonTunnel.sample !== null, `getNearestNonTunnel(${wx}, ${wz}) expected sample`);
      assert.equal(gotNonTunnel.sample.inTunnel, false);
      assert.ok(Math.abs(gotNonTunnel.dist - bruteNonTunnelDist) < 1e-6, `getNearestNonTunnel(${wx}, ${wz}): got ${gotNonTunnel.dist}, brute ${bruteNonTunnelDist}`);
    } else {
      assert.equal(gotNonTunnel.sample, null, `getNearestNonTunnel(${wx}, ${wz}) expected null outside 3x3 window`);
    }
  }
});
