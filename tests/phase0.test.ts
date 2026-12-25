import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import {
  auditRoute,
  makeLevelSample,
  measureBrakingDistance,
  runFullPowerLap,
} from '../scripts/sim';

function easyInput(easyLever: number): PhysicsInput {
  return {
    mode: 'easy',
    easyLever,
    regulator: 0,
    reverser: 0.55,
    brakeCmd: 0,
    sanders: false,
    damper: 0.55,
    injector: false,
    whistle: false,
    emergencyBrake: false,
  };
}

test('route builds a valid finite closed ~20.4 km loop', () => {
  const route = buildRoute();
  assert.ok(route.totalLength > 20_000 && route.totalLength < 21_000, `unexpected length ${route.totalLength}`);
  assert.equal(route.stations.length, 4);
  assert.equal(route.viaducts.length, 2);
  assert.ok(route.samples.length > 4000);

  for (const smp of route.samples) {
    assert.ok(Number.isFinite(smp.pos.x) && Number.isFinite(smp.pos.y) && Number.isFinite(smp.pos.z));
    assert.ok(Number.isFinite(smp.tan.x) && Number.isFinite(smp.tan.y) && Number.isFinite(smp.tan.z));
    assert.ok(Number.isFinite(smp.grade));
    assert.ok(Number.isFinite(smp.curvature));
  }

  // Wraparound continuity near s=0 / totalLength
  const a = route.sampleAtS(0);
  const b = route.sampleAtS(route.totalLength);
  assert.ok(a.pos.distanceTo(b.pos) < 0.01);
});

test('SteamPhysics accelerates, holds at rest, and resets cleanly on jumpToS', () => {
  const level = makeLevelSample();
  const phys = new SteamPhysics(100);

  // Hold at rest with full brake
  for (let i = 0; i < 60; i++) {
    phys.step(1 / 60, easyInput(-1), level, 20_000, 0, 0);
  }
  assert.equal(phys.state.speedMs, 0);

  // Accelerate forward with Easy lever +1.0
  for (let i = 0; i < 600; i++) {
    phys.step(1 / 60, easyInput(1), level, 20_000, 0, 0);
  }
  assert.ok(phys.state.speedMs > 4, `expected forward motion, got ${phys.state.speedMs}`);
  assert.ok(Number.isFinite(phys.state.boilerPSI));
  assert.ok(Number.isFinite(phys.state.s));

  // jumpToS(..., true) zeros speed, slip, and brake cylinder
  phys.jumpToS(500, true);
  assert.equal(phys.state.s, 500);
  assert.equal(phys.state.speedMs, 0);
  assert.equal(phys.state.brakePipePSI, 90);
  assert.equal(phys.state.brakeCylinderPSI, 0);
  assert.equal(phys.state.slipActive, false);
});

test('sim harness reports finite deterministic baseline metrics', () => {
  const route = buildRoute();
  const audit = auditRoute(route);
  assert.equal(audit.stations.length, 4);
  assert.ok(audit.maxAbsGradePct > 0);

  const b1 = measureBrakingDistance(40, 'service', 300);
  const b2 = measureBrakingDistance(40, 'service', 300);
  assert.ok(b1.distanceM > 0 && Number.isFinite(b1.distanceM));
  assert.equal(b1.distanceM, b2.distanceM);
  assert.equal(b1.timeSec, b2.timeSec);

  const lap1 = runFullPowerLap(route);
  const lap2 = runFullPowerLap(route);
  assert.equal(lap1.completed, true);
  assert.equal(lap1.stalled, false);
  assert.equal(lap1.elapsedSec, lap2.elapsedSec);
  assert.equal(lap1.blowOffSharePct, lap2.blowOffSharePct);
  assert.ok(lap1.wheelslipSec >= 0 && Number.isFinite(lap1.wheelslipSec));
});
