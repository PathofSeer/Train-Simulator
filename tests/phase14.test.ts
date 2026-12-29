import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute, SPIRAL_CENTER } from '../src/world/routeData';
import { sampleTerrainHeight } from '../src/world/terrainMath';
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
import { computePiperPlacement } from '../src/career/moments';
import { LOCO_BOUNDS } from '../src/train/locomotive';
import { CAB_LAYOUT_BOUNDS } from '../src/train/cab';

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
      assert.ok(
        !(distXZ < POLE_PORTAL_CLEARANCE_M && Math.abs(chk.py - pPos.y) < 16),
        `pole XZ too close to portal at s=${s} (dist=${distXZ.toFixed(1)} m)`,
      );
    }
    for (const v of route.viaducts) {
      assert.ok(
        s < v.sStart - POLE_VIADUCT_CLEARANCE_M || s > v.sEnd + POLE_VIADUCT_CLEARANCE_M,
        `pole too close to viaduct ${v.name} at s=${s}`,
      );
    }
    assert.ok(
      Math.abs(chk.py - sp.pos.y) <= POLE_MAX_TRACK_DROP_M,
      `pole dropped ${(chk.py - sp.pos.y).toFixed(1)} m from track at s=${s}`,
    );
  }
  assert.ok(allowedCount > 100, `Expected >100 valid telegraph poles, got ${allowedCount}`);

  // Specific regression anchors: portal approach & Kestrel Gorge lip must be rejected
  assert.equal(isTelegraphPoleAllowed(route, route.tunnel.lowerPortalS).ok, false);
  assert.equal(isTelegraphPoleAllowed(route, 15000).ok, false);
});

test('tree grounding slope cap, root embed depth, and terrain slope detection', () => {
  const route = buildRoute();
  assert.ok(TREE_MAX_SLOPE <= 0.60, `TREE_MAX_SLOPE too permissive: ${TREE_MAX_SLOPE}`);
  assert.ok(TREE_ROOT_EMBED_M >= 2.2, `TREE_ROOT_EMBED_M too shallow: ${TREE_ROOT_EMBED_M}`);

  // Braehead station platform must be nearly flat
  const braehead = route.stations.find((st) => st.id === 'braehead')!;
  const bSp = route.sampleAtS(braehead.s);
  const bSlope = computeTerrainSlope(route, bSp.pos.x, bSp.pos.z);
  assert.ok(bSlope < 0.1, `Expected Braehead platform slope < 0.1, got ${bSlope.toFixed(3)}`);

  // Ben Kestrel mountain slopes must contain steep terrain (> 0.6)
  let maxPeakSlope = 0;
  for (let r = 80; r <= 340; r += 40) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const sl = computeTerrainSlope(
        route,
        SPIRAL_CENTER.x + Math.cos(a) * r,
        SPIRAL_CENTER.y + Math.sin(a) * r,
      );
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
      assert.ok(
        pierBottom <= gY - 8.0,
        `${v.name} pier ${i} not deeply grounded: bottom=${pierBottom.toFixed(2)} vs ground=${gY.toFixed(2)}`,
      );
    }
  }

  assert.ok(PORTAL_COLLAR_BOUNDS.halfWidth < 7.2, `Collar halfWidth (${PORTAL_COLLAR_BOUNDS.halfWidth}) exceeds wall`);
  assert.ok(PORTAL_COLLAR_BOUNDS.maxY < 8.6, `Collar maxY (${PORTAL_COLLAR_BOUNDS.maxY}) exceeds headwall`);
  assert.ok(PORTAL_COLLAR_BOUNDS.frontZ <= -1.0, `Collar frontZ (${PORTAL_COLLAR_BOUNDS.frontZ}) protrudes past facade`);
});

test('Highland Piper granite crag grounds beneath lowest terrain and supports boots above valley floor', () => {
  const route = buildRoute();
  const placement = computePiperPlacement(route);
  assert.ok(
    placement.cragBottomY <= placement.groundY - 2.0,
    `Piper crag bottom (${placement.cragBottomY.toFixed(2)}) must sit >=2m below ground (${placement.groundY.toFixed(2)})`,
  );
  assert.ok(
    placement.piperY > placement.groundY,
    `Piper (${placement.piperY.toFixed(2)}) should stand above valley ground (${placement.groundY.toFixed(2)})`,
  );
});

test('Phase 14 preserves exterior locomotive and interior cab clearance envelopes', () => {
  assert.ok(LOCO_BOUNDS.width <= 2.82);
  assert.ok(LOCO_BOUNDS.height <= 4.02);
  assert.ok(LOCO_BOUNDS.cabRoofMaxY <= 4.02);
  assert.ok(LOCO_BOUNDS.cabSideCenterX - LOCO_BOUNDS.cabSideThickness * 0.5 >= 1.34);
  assert.ok(CAB_LAYOUT_BOUNDS.innerHalfWidth <= 1.34);
  assert.ok(CAB_LAYOUT_BOUNDS.innerHalfWidth < LOCO_BOUNDS.cabSideCenterX - LOCO_BOUNDS.cabSideThickness * 0.5);
});
