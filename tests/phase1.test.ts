import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { makeLevelSample, runFullPowerLap, runPhase1Probes } from '../scripts/sim';

function makeInput(overrides: Partial<PhysicsInput> = {}): PhysicsInput {
  return {
    mode: 'driver',
    easyLever: 0,
    regulator: 0,
    reverser: 0.55,
    brakeCmd: 0,
    sanders: false,
    damper: 0.55,
    injector: false,
    whistle: false,
    emergencyBrake: false,
    ...overrides,
  };
}

test('heavy draw drops boiler from 185 to below 150 psi in 60–90 s', () => {
  const route = buildRoute();
  const probes = runPhase1Probes(route);
  assert.ok(
    probes.heavyDrawPsiAt90s < 150,
    `expected <150 PSI at 90s, got ${probes.heavyDrawPsiAt90s.toFixed(1)} PSI`,
  );
  assert.ok(
    probes.heavyDrawPsiAt60s < 185,
    `expected boiler pressure dropping by 60s, got ${probes.heavyDrawPsiAt60s.toFixed(1)} PSI`,
  );
});

test('cruise at cutoff 0.40 and 40 mph holds >= 180 psi for 120 s', () => {
  const route = buildRoute();
  const probes = runPhase1Probes(route);
  assert.ok(
    probes.cruise40MphMinPsi120s >= 180,
    `expected >=180 PSI min during cruise, got ${probes.cruise40MphMinPsi120s.toFixed(1)} PSI`,
  );
});

test('boiler recovers at rest from 145 to 190 psi within 60 s', () => {
  const route = buildRoute();
  const probes = runPhase1Probes(route);
  assert.ok(
    probes.restRecovery145To190Sec !== null && probes.restRecovery145To190Sec <= 60,
    `expected recovery <=60s, got ${probes.restRecovery145To190Sec}`,
  );
});

test('full-power Easy lap spends under 15% at blow-off and never stalls', () => {
  const route = buildRoute();
  const lap = runFullPowerLap(route);
  assert.equal(lap.completed, true);
  assert.equal(lap.stalled, false);
  assert.ok(
    lap.blowOffSharePct < 15,
    `expected blow-off <15%, got ${lap.blowOffSharePct.toFixed(1)}%`,
  );
});

test('360 t train takes >= 15% longer than 280 t to reach 30 mph and stop from 40 mph', () => {
  const route = buildRoute();
  const probes = runPhase1Probes(route);
  assert.ok(
    probes.accel30RatioPct >= 15,
    `expected >=15% slower 0->30mph, got ${probes.accel30RatioPct.toFixed(1)}%`,
  );
  assert.ok(
    probes.stop40TimeRatioPct >= 15,
    `expected >=15% longer stop time from 40mph, got ${probes.stop40TimeRatioPct.toFixed(1)}%`,
  );
  assert.ok(
    probes.stop40RatioPct >= 15,
    `expected >=15% longer stop distance from 40mph, got ${probes.stop40RatioPct.toFixed(1)}%`,
  );
});

test('Easy mode gentle start has zero slip in clear/mist while Driver mode can slip', () => {
  const route = buildRoute();
  const probes = runPhase1Probes(route);
  assert.equal(probes.easyStartClearSlipSec, 0, `expected 0s clear slip, got ${probes.easyStartClearSlipSec}`);
  assert.equal(probes.easyStartMistSlipSec, 0, `expected 0s mist slip, got ${probes.easyStartMistSlipSec}`);

  // Confirm Driver mode still experiences wheelslip under aggressive start on mist rail
  const pDrv = new SteamPhysics(route.stations[0].s);
  pDrv.state.boilerPSI = 185;
  let drvSlip = 0;
  for (let i = 0; i < 6 * 60; i++) {
    pDrv.step(
      1 / 60,
      makeInput({ mode: 'driver', regulator: 1.0, reverser: 0.75 }),
      route.sampleAtS(pDrv.state.s),
      route.totalLength,
      0.204,
      0,
    );
    if (pDrv.state.slipActive) drvSlip += 1 / 60;
  }
  assert.ok(drvSlip > 0, 'expected Driver mode aggressive start on mist rail to slip');
});

test('gradeResistMul keeps gravity honest and boosts climb traction/adhesion only uphill', () => {
  const up = makeLevelSample();
  up.grade = 0.02;
  const down = makeLevelSample();
  down.grade = -0.02;

  const pBaseUp = new SteamPhysics(0);
  pBaseUp.mods.locoGradeResistMul = 1.0;
  pBaseUp.step(1 / 60, makeInput({ regulator: 0.5, reverser: 0.6 }), up, 100_000, 0, 0);

  const pMogulUp = new SteamPhysics(0);
  pMogulUp.mods.locoGradeResistMul = 1.35;
  pMogulUp.step(1 / 60, makeInput({ regulator: 0.5, reverser: 0.6 }), up, 100_000, 0, 0);

  assert.equal(pBaseUp.state.gradeForceKN, pMogulUp.state.gradeForceKN);
  assert.ok(pMogulUp.state.adhesionLimitKN > pBaseUp.state.adhesionLimitKN);
  assert.ok(pMogulUp.state.tractiveForceKN > pBaseUp.state.tractiveForceKN);

  const pBaseDown = new SteamPhysics(0);
  pBaseDown.mods.locoGradeResistMul = 1.0;
  pBaseDown.step(1 / 60, makeInput({ regulator: 0, reverser: 0.6 }), down, 100_000, 0, 0);

  const pMogulDown = new SteamPhysics(0);
  pMogulDown.mods.locoGradeResistMul = 1.35;
  pMogulDown.step(1 / 60, makeInput({ regulator: 0, reverser: 0.6 }), down, 100_000, 0, 0);

  assert.equal(pBaseDown.state.gradeForceKN, pMogulDown.state.gradeForceKN);
  assert.equal(pBaseDown.state.adhesionLimitKN, pMogulDown.state.adhesionLimitKN);
});

test('fixed 1/60s accumulator gives identical physics regardless of render frame rate', () => {
  const level = makeLevelSample();
  const input = makeInput({ mode: 'easy', easyLever: 0.85 });

  // Reference: 600 steps at 1/60s (10s)
  const ref = new SteamPhysics(0);
  for (let i = 0; i < 600; i++) {
    ref.step(1 / 60, input, level, 100_000, 0, 0);
  }

  // Accumulated from 20 FPS frames (dt = 1/20s -> 3 substeps per frame)
  const FIXED_DT = 1 / 60;
  const MAX_SUBSTEPS = 6;
  const accPhys = new SteamPhysics(0);
  let accum = 0;
  for (let f = 0; f < 200; f++) {
    accum = Math.min(accum + 1 / 20, FIXED_DT * MAX_SUBSTEPS);
    let sub = 0;
    while (accum >= FIXED_DT - 1e-9 && sub < MAX_SUBSTEPS) {
      accPhys.step(FIXED_DT, input, level, 100_000, 0, 0);
      accum -= FIXED_DT;
      sub++;
    }
  }

  assert.ok(Math.abs(accPhys.state.s - ref.state.s) < 1e-6);
  assert.ok(Math.abs(accPhys.state.speedMs - ref.state.speedMs) < 1e-6);
  assert.ok(Math.abs(accPhys.state.boilerPSI - ref.state.boilerPSI) < 1e-6);
});
