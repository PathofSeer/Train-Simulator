import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LOCO_BOUNDS } from '../src/train/locomotive';
import { COACH_CONFIGS, CONSIST_BOUNDS } from '../src/train/consist';
import { LOCO_CATALOG } from '../src/career/runs';
import {
  buildRailCrossSection,
  buildRailCrossSectionColors,
  computeTrackSurfaceState,
  HALF_GAUGE,
  RAIL_HEAD_COLOR_HEX,
  RAIL_WEB_COLOR_HEX,
} from '../src/world/track';
import { buildRoute } from '../src/world/routeData';

test('consist has 5 passenger carriages + 1 tender within British loading gauge and Cairn Moor platform', () => {
  assert.equal(COACH_CONFIGS.length, 5);
  assert.equal(CONSIST_BOUNDS.vehicleCount, 6);
  assert.ok(CONSIST_BOUNDS.coachWidth <= 2.82, `Coach width ${CONSIST_BOUNDS.coachWidth} exceeds 2.82 m gauge`);
  assert.ok(CONSIST_BOUNDS.coachRoofMaxY <= 4.02, `Coach height ${CONSIST_BOUNDS.coachRoofMaxY} exceeds 4.02 m gauge`);

  // Verify tender ends do not overlap first carriage and every carriage end is monotonic
  const tenderCenter = (CONSIST_BOUNDS.tenderFrontOffsetM + CONSIST_BOUNDS.tenderRearOffsetM) * 0.5;
  const tenderRear = tenderCenter + CONSIST_BOUNDS.tenderLenM * 0.5;
  assert.ok(
    CONSIST_BOUNDS.coachStartCursorM > tenderRear,
    `First coach (${CONSIST_BOUNDS.coachStartCursorM}) overlaps tender rear (${tenderRear})`
  );

  let cursor = CONSIST_BOUNDS.coachStartCursorM;
  let rakeLen = 0;
  for (let i = 0; i < COACH_CONFIGS.length; i++) {
    const cfg = COACH_CONFIGS[i];
    assert.ok(cfg.len > 10 && cfg.len <= 14.5);
    const front = cursor;
    const rear = cursor + cfg.len;
    assert.ok(rear > front);
    rakeLen += cfg.len;
    cursor = rear + CONSIST_BOUNDS.gangwayGapM;
  }

  assert.ok(Math.abs(rakeLen - CONSIST_BOUNDS.rakeLengthM) < 0.01);
  assert.equal(COACH_CONFIGS[COACH_CONFIGS.length - 1].isBrakeVan, true);

  // Verify total carriage span fits inside the shortest station platform (Cairn Moor Halt = 72 m)
  const route = buildRoute();
  const minPlatformLen = Math.min(...route.stations.map((s) => s.platformLen));
  const totalWithGaps = rakeLen + (COACH_CONFIGS.length - 1) * CONSIST_BOUNDS.gangwayGapM;
  assert.ok(
    totalWithGaps < minPlatformLen,
    `Rake with gangways (${totalWithGaps.toFixed(2)} m) exceeds shortest platform (${minPlatformLen} m)`
  );
});

test('locomotive bounds respect British loading gauge, cab.ts interior clearance, and aligned particle anchors', () => {
  assert.ok(LOCO_BOUNDS.width <= 2.82, `Loco width ${LOCO_BOUNDS.width} exceeds 2.82 m gauge`);
  assert.ok(LOCO_BOUNDS.height <= 4.02, `Loco height ${LOCO_BOUNDS.height} exceeds 4.02 m gauge`);
  assert.ok(LOCO_BOUNDS.cabRoofMaxY <= 4.02);

  // cab.ts inner wooden panels reach outer edge x = ±1.34 m
  const innerShellEdge = LOCO_BOUNDS.cabSideCenterX - LOCO_BOUNDS.cabSideThickness * 0.5;
  assert.ok(
    innerShellEdge >= 1.34,
    `Exterior cab shell inner edge (${innerShellEdge.toFixed(3)}) clips cab.ts interior panels (1.34)`
  );

  // Preserve exact valve-gear & wheel constants
  assert.equal(LOCO_BOUNDS.wheelRadiusDrive, 0.915);
  assert.equal(LOCO_BOUNDS.wheelRadiusBogie, 0.48);
  assert.deepEqual([...LOCO_BOUNDS.axleZ], [-4.8, -2.75, -0.7]);
  assert.equal(LOCO_BOUNDS.crankRadius, 0.34);

  // Verify all 5 particle anchors are finite and positioned within boiler/cylinder bounds
  const anchors = [
    LOCO_BOUNDS.chimneyLocal,
    LOCO_BOUNDS.whistleLocal,
    LOCO_BOUNDS.safetyLocal,
    LOCO_BOUNDS.cylLeftLocal,
    LOCO_BOUNDS.cylRightLocal,
  ];
  for (const a of anchors) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z));
    assert.ok(a.z < 0 && a.z > -9.2);
  }
  assert.ok(LOCO_BOUNDS.chimneyLocal.y >= 3.98 && LOCO_BOUNDS.chimneyLocal.y <= 4.05);
  assert.ok(LOCO_BOUNDS.cylLeftLocal.x < 0 && LOCO_BOUNDS.cylRightLocal.x > 0);
  assert.equal(LOCO_BOUNDS.cylLeftLocal.x, -LOCO_BOUNDS.cylRightLocal.x);
});

test('LOCO_CATALOG livery palette uses true Brunswick Green for Highland No. 42 and distinct heritage paints', () => {
  assert.equal(LOCO_CATALOG.length, 4);
  const highland = LOCO_CATALOG.find((l) => l.id === 'highland42');
  assert.ok(highland);
  assert.equal(highland.boilerHex, 0x1e4d33);

  const uniqueHexes = new Set<number>();
  for (const spec of LOCO_CATALOG) {
    assert.ok(spec.boilerHex >= 0 && spec.boilerHex <= 0xffffff);
    uniqueHexes.add(spec.boilerHex);
  }
  assert.equal(uniqueHexes.size, 4, 'All 4 Depot locomotives should have distinct livery hexes');
});

test('track rail cross-section vertex colors differentiate railhead vs web and surface state is idempotent', () => {
  const cross = buildRailCrossSection(HALF_GAUGE, 0.072);
  const cols = buildRailCrossSectionColors();
  assert.equal(cross.length, cols.length);
  assert.equal(cross.length, 6);

  const headRef = new THREE.Color(RAIL_HEAD_COLOR_HEX);
  const webRef = new THREE.Color(RAIL_WEB_COLOR_HEX);

  // Indices 2 & 3 are the top running railhead; indices 0,1,4,5 are the weathered web/foot
  const headLum = (cols[2][0] + cols[2][1] + cols[2][2]) / 3;
  const webLum = (cols[0][0] + cols[0][1] + cols[0][2]) / 3;
  assert.ok(headLum > webLum * 2.0, `Expected gleaming railhead (${headLum}) brighter than rusty web (${webLum})`);
  assert.ok(Math.abs(cols[2][0] - headRef.r) < 1e-4);
  assert.ok(Math.abs(cols[0][0] - webRef.r) < 1e-4);

  // Surface state composition: dry vs wet vs snow idempotence
  const dry = computeTrackSurfaceState(0, 0);
  const wet = computeTrackSurfaceState(0, 1);
  const wetSnow = computeTrackSurfaceState(0.8, 0.6);
  const wetSnowRepeat = computeTrackSurfaceState(0.8, 0.6);
  assert.ok(wet.railRoughness < dry.railRoughness);
  assert.ok(wet.ballastRoughness < dry.ballastRoughness);
  assert.ok(wet.sleeperRoughness < dry.sleeperRoughness);
  assert.deepEqual(wetSnow, wetSnowRepeat);
});
