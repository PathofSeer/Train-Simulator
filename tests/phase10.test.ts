import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRoute } from '../src/world/routeData';
import { sampleTerrainHeight } from '../src/world/terrainMath';
import { sampleGradientAhead, scoreLevelRun } from '../src/game/scoring';
import { LevelRunner } from '../src/game/runner';
import { FULL_LEVEL_CATALOG } from '../src/game/levels/index';
import { CAREER_RUNS, getDiscountedCost, getDriverRank, defaultCareerSave } from '../src/career/runs';
import { SteamPhysics } from '../src/train/physics';
import { CameraRig } from '../src/app/cameraRig';

const noopCb = { onCallumSay: () => {}, onPromptSeen: () => {}, onFinish: () => {} };

test('sampleGradientAhead wraps cleanly across the s = 0 loop seam', () => {
  const route = buildRoute();
  const brae = route.stations.find((s) => s.id === 'braehead')!;

  // Seam test: s=19900 -> endStationS=400 within rangeM=1500
  const seamStrip = sampleGradientAhead(route, 19900, 400, 1500, 15);
  assert.equal(seamStrip.length, 15);
  assert.ok(seamStrip.some((b) => b.isStop), 'Expected isStop marker across s=0 wraparound seam');

  // Braehead test: s=19900 -> Braehead (1640) is ~2181 m ahead, visible with rangeM=2500
  const braeStrip = sampleGradientAhead(route, 19900, brae.s, 2500, 25);
  assert.equal(braeStrip.length, 25);
  assert.ok(braeStrip.some((b) => b.isStop), 'Expected isStop marker at Braehead Halt across loop seam');
});

test('scoreLevelRun dynamic max denominators always sum to 100 and bound every category', () => {
  const baseLevel = FULL_LEVEL_CATALOG.find((l) => l.id === 'glenmore_stopper')!;
  const profiles: Array<{ name: string; sw?: number; pw?: number }> = [
    { name: 'default', sw: 1, pw: 1 },
    ...CAREER_RUNS.map((r) => ({ name: r.id, sw: r.smoothWeight, pw: r.punctualityWeight })),
  ];

  for (const p of profiles) {
    const level = { ...baseLevel, smoothWeight: p.sw, punctualityWeight: p.pw };
    const r = scoreLevelRun({
      level,
      failed: false,
      stopOffsetM: 0,
      elapsedSec: level.bookedTimeSec,
      comfortPct: 100,
      overspeedSec: 0,
      spadCount: 0,
      deerHit: false,
      shovelsUsed: 8,
      overfireCount: 0,
    });
    const maxSum = r.maxStop + r.maxPunctuality + r.maxComfort + r.maxDiscipline;
    assert.equal(maxSum, 100, `${p.name}: expected max sum 100, got ${maxSum}`);
    assert.ok(r.stopAccuracy <= r.maxStop, `${p.name}: stopAccuracy exceeded maxStop`);
    assert.ok(r.punctuality <= r.maxPunctuality, `${p.name}: punctuality exceeded maxPunctuality`);
    assert.ok(r.comfort <= r.maxComfort, `${p.name}: comfort exceeded maxComfort`);
    assert.ok(r.discipline <= r.maxDiscipline, `${p.name}: discipline exceeded maxDiscipline`);
    assert.equal(r.total, 100, `${p.name}: perfect run should score 100`);
  }
});

test('getDriverRank thresholds, getDiscountedCost rounding, and legacy save compatibility', () => {
  assert.equal(getDriverRank(0).title, 'Relief Fireman');
  assert.equal(getDriverRank(0).discountPct, 0);
  assert.equal(getDriverRank(149).title, 'Relief Fireman');
  assert.equal(getDriverRank(150).title, 'Shed Driver');
  assert.equal(getDriverRank(150).discountPct, 10);
  assert.equal(getDriverRank(349).title, 'Shed Driver');
  assert.equal(getDriverRank(350).title, 'Highland Express');
  assert.equal(getDriverRank(350).discountPct, 15);
  assert.equal(getDriverRank(599).title, 'Highland Express');
  assert.equal(getDriverRank(600).title, 'Royal Mail Master');
  assert.equal(getDriverRank(600).discountPct, 20);

  assert.equal(getDiscountedCost(0, 600), 0);
  assert.equal(getDiscountedCost(120, 0), 120);
  assert.equal(getDiscountedCost(120, 150), 108);
  assert.equal(getDiscountedCost(350, 350), 298);
  assert.equal(getDiscountedCost(1400, 600), 1120);

  const legacy = defaultCareerSave();
  assert.equal(typeof legacy.reputation, 'number');
  assert.equal(getDriverRank(legacy.reputation).title, 'Relief Fireman');
});

test('approach-controlled red signals stay red >20 MPH, clear <20 MPH inside 420 m, and SPAD once', () => {
  const route = buildRoute();
  for (const [levelId, sigId] of [['peat_moor_run', 'sig_cairn_app'], ['spiral_ascent', 'sig_pine_app']] as const) {
    const level = FULL_LEVEL_CATALOG.find((l) => l.id === levelId)!;
    const runner = new LevelRunner(level, route, []);
    const sig = runner.signals.find((s) => s.id === sigId)!;
    assert.equal(sig.aspect, 'red');

    // Frame-1 prevS initialization right past signal must never false-trigger SPAD
    const phys = new SteamPhysics(sig.s + 2);
    phys.state.speedMs = 12;
    phys.state.absSpeedMPH = 26.8;
    runner.step(1 / 60, phys.state, noopCb);
    assert.equal(runner.spadCount, 0, `${levelId}: frame 1 must not false-trigger SPAD`);

    // Reset and approach at 28 MPH inside 420 m -> remains red
    runner.reset();
    assert.equal(sig.aspect, 'red');
    phys.state.s = sig.s - 200;
    phys.state.absSpeedMPH = 28;
    phys.state.speedMs = 12.5;
    runner.step(1 / 60, phys.state, noopCb);
    assert.equal(sig.aspect, 'red', `${levelId}: must stay red above 20 MPH`);

    // Approach crossing while still red -> records SPAD exactly once even if duplicated
    phys.state.s = sig.s - 10;
    runner.step(1 / 60, phys.state, noopCb);
    phys.state.s = sig.s + 10;
    runner.step(1 / 60, phys.state, noopCb);
    runner.recordSpad(sig.id);
    assert.equal(runner.spadCount, 1, `${levelId}: must deduplicate SPAD to 1`);

    // Reset and approach below 20 MPH inside 420 m -> clears to yellow with callback
    runner.reset();
    const seen: string[] = [];
    phys.state.s = sig.s - 350;
    phys.state.absSpeedMPH = 16;
    phys.state.speedMs = 7.15;
    runner.step(1 / 60, phys.state, {
      ...noopCb,
      onSignalAspect: (id, aspect) => seen.push(`${id}:${aspect}`),
    });
    assert.equal(sig.aspect, 'yellow', `${levelId}: must clear to yellow below 20 MPH`);
    assert.deepEqual(seen, [`${sigId}:yellow`]);
  }
});

test('paceDeltaSec gates on 8s elapsed and Ghost Signal allowance only forgives lateness', () => {
  const route = buildRoute();
  const peat = FULL_LEVEL_CATALOG.find((l) => l.id === 'peat_moor_run')!;
  const runner = new LevelRunner(peat, route, []);
  const phys = new SteamPhysics(runner.startS);

  // Before 8 s elapsed: paceDeltaSec is null
  phys.state.distanceDrivenM = 5;
  phys.state.absSpeedMPH = 12;
  let snap = runner.step(2, phys.state, noopCb);
  assert.equal(snap.paceDeltaSec, null);

  // After >= 8 s elapsed: paceDeltaSec is signed number
  snap = runner.step(7, phys.state, noopCb);
  assert.equal(typeof snap.paceDeltaSec, 'number');

  // Late run with Ghost Signal discovered gets 40 s forgiven
  const lateNoGhost = scoreLevelRun({
    level: peat,
    failed: false,
    stopOffsetM: 0,
    elapsedSec: peat.bookedTimeSec + 45,
    comfortPct: 100,
    overspeedSec: 0,
    spadCount: 0,
    deerHit: false,
    shovelsUsed: 8,
    overfireCount: 0,
    timeAllowanceSec: 0,
  });
  const lateWithGhost = scoreLevelRun({
    level: peat,
    failed: false,
    stopOffsetM: 0,
    elapsedSec: peat.bookedTimeSec + 45,
    comfortPct: 100,
    overspeedSec: 0,
    spadCount: 0,
    deerHit: false,
    shovelsUsed: 8,
    overfireCount: 0,
    timeAllowanceSec: 40,
  });
  assert.equal(lateNoGhost.timeDeltaSec, 45);
  assert.equal(lateWithGhost.timeDeltaSec, 5);
  assert.ok(lateWithGhost.punctuality > lateNoGhost.punctuality);

  // Early run with Ghost Signal discovered must NOT be penalized as "even earlier"
  const earlyWithGhost = scoreLevelRun({
    level: peat,
    failed: false,
    stopOffsetM: 0,
    elapsedSec: peat.bookedTimeSec - 10,
    comfortPct: 100,
    overspeedSec: 0,
    spadCount: 0,
    deerHit: false,
    shovelsUsed: 8,
    overfireCount: 0,
    timeAllowanceSec: 40,
  });
  assert.equal(earlyWithGhost.timeDeltaSec, -10);
});

test('CameraRig clamps chase/trackside above terrain, blends cabLeanOut, and uses deterministic slipShake', () => {
  const route = buildRoute();
  const s = 4157;
  const sp = route.sampleAtS(s);
  const rig = new CameraRig(route, s);
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  const basis = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tan.clone().negate());
  const coach = new THREE.Object3D();
  const phys = new SteamPhysics(s).state;

  // Chase terrain clamp
  rig.setMode('chase', s);
  rig.lookPitch = 0.65; // push camera low
  rig.update(1 / 60, cam, sp, basis, phys, coach, false);
  const chaseGround = sampleTerrainHeight(route, cam.position.x, cam.position.z);
  assert.ok(cam.position.y >= chaseGround + 1.79, `chase cam below terrain clearance: ${cam.position.y} < ${chaseGround + 1.8}`);

  // Trackside terrain clamp
  rig.setMode('trackside', s);
  rig.update(1 / 60, cam, sp, basis, phys, coach, false);
  const tsGround = sampleTerrainHeight(route, cam.position.x, cam.position.z);
  assert.ok(cam.position.y >= tsGround + 1.79, `trackside cam below terrain clearance: ${cam.position.y} < ${tsGround + 1.8}`);

  // Cab lean-out toggle & deterministic slipShake
  rig.setMode('cab', s);
  phys.slipActive = true;
  phys.wheelSlip = 1;
  rig.update(1 / 60, cam, sp, basis, phys, coach, false);
  const outPos = cam.position.clone();
  assert.equal(rig.toggleCabLeanOut(), false);
  for (let i = 0; i < 60; i++) rig.update(1 / 60, cam, sp, basis, phys, coach, false);
  const inPos = cam.position.clone();
  assert.ok(outPos.distanceTo(inPos) > 0.6, 'Expected distinct leaning-out vs interior cab positions');

  // Re-run slip shake deterministically from identical slip reset
  const rigA = new CameraRig(route, s);
  const rigB = new CameraRig(route, s);
  const camA = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  const camB = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  rigA.update(1 / 60, camA, sp, basis, phys, coach, false);
  rigB.update(1 / 60, camB, sp, basis, phys, coach, false);
  assert.equal(camA.position.x, camB.position.x);
  assert.equal(camA.position.y, camB.position.y);
  assert.equal(camA.position.z, camB.position.z);
});
