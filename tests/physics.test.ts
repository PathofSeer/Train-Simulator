import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute, createRouteSample } from '../src/world/routeData';
import { applySpeedBonus } from '../src/world/operationsLogic';
import { SteamPhysics, isInCutoffSweetSpot, type PhysicsInput } from '../src/train/physics';
import { UPGRADE_CATALOG } from '../src/career/runs';
import { GLENMORE_STOPPER } from '../src/game/levels/glenmoreStopper';
import { LevelRunner } from '../src/game/runner';
import {
  auditRoute,
  makeLevelSample,
  measureBrakingDistance,
  runFullPowerLap,
  runPhase1Probes,
} from '../scripts/sim';
import { DT, makeEasyInput, makeInput } from './helpers';

test('SteamPhysics accelerates, holds at rest, and resets cleanly on jumpToS', () => {
  const level = makeLevelSample();
  const phys = new SteamPhysics(100);

  for (let i = 0; i < 60; i++) phys.step(DT, makeEasyInput(-1), level, 20_000, 0, 0);
  assert.equal(phys.state.speedMs, 0);

  for (let i = 0; i < 600; i++) phys.step(DT, makeEasyInput(1), level, 20_000, 0, 0);
  assert.ok(phys.state.speedMs > 4, `expected forward motion, got ${phys.state.speedMs}`);
  assert.ok(Number.isFinite(phys.state.boilerPSI));
  assert.ok(Number.isFinite(phys.state.s));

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
  assert.equal(audit.stations.length, 5);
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

test('heavy draw drops boiler from 185 to below 150 psi in 60–90 s', () => {
  const probes = runPhase1Probes(buildRoute());
  assert.ok(probes.heavyDrawPsiAt90s < 150, `expected <150 PSI at 90s, got ${probes.heavyDrawPsiAt90s.toFixed(1)} PSI`);
  assert.ok(probes.heavyDrawPsiAt60s < 185, `expected boiler pressure dropping by 60s, got ${probes.heavyDrawPsiAt60s.toFixed(1)} PSI`);
});

test('cruise at cutoff 0.40 and 40 mph holds >= 180 psi for 120 s', () => {
  const probes = runPhase1Probes(buildRoute());
  assert.ok(probes.cruise40MphMinPsi120s >= 180, `expected >=180 PSI min during cruise, got ${probes.cruise40MphMinPsi120s.toFixed(1)} PSI`);
});

test('boiler recovers at rest from 145 to 190 psi within 60 s', () => {
  const probes = runPhase1Probes(buildRoute());
  assert.ok(probes.restRecovery145To190Sec !== null && probes.restRecovery145To190Sec <= 60, `expected recovery <=60s, got ${probes.restRecovery145To190Sec}`);
});

test('full-power Easy headless sim lap spends under 15% at blow-off and never stalls', () => {
  const lap = runFullPowerLap(buildRoute());
  assert.equal(lap.completed, true);
  assert.equal(lap.stalled, false);
  assert.ok(lap.blowOffSharePct < 15, `expected blow-off <15%, got ${lap.blowOffSharePct.toFixed(1)}%`);
});

test('360 t train takes >= 15% longer than 280 t to reach 30 mph and stop from 40 mph', () => {
  const probes = runPhase1Probes(buildRoute());
  assert.ok(probes.accel30RatioPct >= 15, `expected >=15% slower 0->30mph, got ${probes.accel30RatioPct.toFixed(1)}%`);
  assert.ok(probes.stop40TimeRatioPct >= 15, `expected >=15% longer stop time from 40mph, got ${probes.stop40TimeRatioPct.toFixed(1)}%`);
  assert.ok(probes.stop40RatioPct >= 15, `expected >=15% longer stop distance from 40mph, got ${probes.stop40RatioPct.toFixed(1)}%`);
});

test('headless Easy sim preset gentle start has zero slip in clear/mist while Driver mode can slip', () => {
  const route = buildRoute();
  const probes = runPhase1Probes(route);
  assert.equal(probes.easyStartClearSlipSec, 0, `expected 0s clear slip, got ${probes.easyStartClearSlipSec}`);
  assert.equal(probes.easyStartMistSlipSec, 0, `expected 0s mist slip, got ${probes.easyStartMistSlipSec}`);

  const pDrv = new SteamPhysics(route.stations[0].s);
  pDrv.state.boilerPSI = 185;
  let drvSlip = 0;
  for (let i = 0; i < 6 * 60; i++) {
    pDrv.step(DT, makeInput({ mode: 'driver', regulator: 1.0, reverser: 0.75 }), route.sampleAtS(pDrv.state.s), route.totalLength, 0.204, 0);
    if (pDrv.state.slipActive) drvSlip += DT;
  }
  assert.ok(drvSlip > 0, 'expected Driver mode aggressive start on mist rail to slip');
});

test('gradeResistMul keeps gravity honest and boosts climb traction/adhesion only uphill', () => {
  const up = { ...makeLevelSample(), grade: 0.02 };
  const down = { ...makeLevelSample(), grade: -0.02 };

  const pBaseUp = new SteamPhysics(0);
  pBaseUp.mods.locoGradeResistMul = 1.0;
  pBaseUp.step(DT, makeInput({ regulator: 0.5, reverser: 0.6 }), up, 100_000, 0, 0);
  const pMogulUp = new SteamPhysics(0);
  pMogulUp.mods.locoGradeResistMul = 1.35;
  pMogulUp.step(DT, makeInput({ regulator: 0.5, reverser: 0.6 }), up, 100_000, 0, 0);
  assert.equal(pBaseUp.state.gradeForceKN, pMogulUp.state.gradeForceKN);
  assert.ok(pMogulUp.state.adhesionLimitKN > pBaseUp.state.adhesionLimitKN);
  assert.ok(pMogulUp.state.tractiveForceKN > pBaseUp.state.tractiveForceKN);

  const pBaseDown = new SteamPhysics(0);
  pBaseDown.mods.locoGradeResistMul = 1.0;
  pBaseDown.step(DT, makeInput({ regulator: 0, reverser: 0.6 }), down, 100_000, 0, 0);
  const pMogulDown = new SteamPhysics(0);
  pMogulDown.mods.locoGradeResistMul = 1.35;
  pMogulDown.step(DT, makeInput({ regulator: 0, reverser: 0.6 }), down, 100_000, 0, 0);
  assert.equal(pBaseDown.state.gradeForceKN, pMogulDown.state.gradeForceKN);
  assert.equal(pBaseDown.state.adhesionLimitKN, pMogulDown.state.adhesionLimitKN);
});

test('fixed 1/60s accumulator gives identical physics regardless of render frame rate', () => {
  const level = makeLevelSample();
  const input = makeEasyInput(0.85);
  const ref = new SteamPhysics(0);
  for (let i = 0; i < 600; i++) ref.step(DT, input, level, 100_000, 0, 0);

  const MAX_SUBSTEPS = 6;
  const accPhys = new SteamPhysics(0);
  let accum = 0;
  for (let f = 0; f < 200; f++) {
    accum = Math.min(accum + 1 / 20, DT * MAX_SUBSTEPS);
    let sub = 0;
    while (accum >= DT - 1e-9 && sub < MAX_SUBSTEPS) {
      accPhys.step(DT, input, level, 100_000, 0, 0);
      accum -= DT;
      sub++;
    }
  }
  assert.ok(Math.abs(accPhys.state.s - ref.state.s) < 1e-6);
  assert.ok(Math.abs(accPhys.state.speedMs - ref.state.speedMs) < 1e-6);
  assert.ok(Math.abs(accPhys.state.boilerPSI - ref.state.boilerPSI) < 1e-6);
});

test('Modern Core Set Back reverses and caps reverse speed at 10 MPH', () => {
  const level = makeLevelSample();
  const p = new SteamPhysics(1000);
  p.state.boilerPSI = 185;
  for (let i = 0; i < 60 * 35; i++) {
    p.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 1.0, setBack: true }), level, 20_000, 0, 0);
  }
  assert.ok(p.state.speedMs < -2, `expected reverse motion, got ${p.state.speedMs}`);
  assert.ok(p.state.absSpeedMPH <= 10.01, `expected <= 10 MPH reverse cap, got ${p.state.absSpeedMPH}`);
});

test('Depot upgrades and locomotive speedBonusMPH apply advertised effects', () => {
  const level = makeLevelSample();
  const b0 = new SteamPhysics(0);
  b0.mods.brakesLvl = 0; b0.state.brakePipePSI = 25;
  const b3 = new SteamPhysics(0);
  b3.mods.brakesLvl = 3; b3.state.brakePipePSI = 25;
  for (let i = 0; i < 60; i++) {
    b0.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000, 0, 0);
    b3.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000, 0, 0);
  }
  assert.ok(b3.state.brakePipePSI > b0.state.brakePipePSI + 10);

  const s0 = new SteamPhysics(0); s0.mods.superheaterLvl = 0; s0.state.speedMs = 20;
  const s3 = new SteamPhysics(0); s3.mods.superheaterLvl = 3; s3.state.speedMs = 20;
  s0.step(DT, makeInput({ regulator: 1, reverser: 0.4 }), level, 20_000, 0, 0);
  s3.step(DT, makeInput({ regulator: 1, reverser: 0.4 }), level, 20_000, 0, 0);
  assert.ok(s3.state.steamFlow < s0.state.steamFlow);

  const bl0 = new SteamPhysics(0); bl0.mods.boilerLvl = 0; bl0.state.boilerPSI = 192;
  const bl2 = new SteamPhysics(0); bl2.mods.boilerLvl = 2; bl2.state.boilerPSI = 192;
  bl0.step(DT, makeEasyInput(0), level, 20_000, 0, 0);
  bl2.step(DT, makeEasyInput(0), level, 20_000, 0, 0);
  assert.ok(bl2.state.effDamper > bl0.state.effDamper, 'expected larger boiler to keep damper open past 190 PSI');

  assert.equal(applySpeedBonus(20, 15), 20);
  assert.equal(applySpeedBonus(35, 10), 35);
  assert.equal(applySpeedBonus(40, 10), 40);
  assert.equal(applySpeedBonus(55, 10), 65);
  assert.equal(applySpeedBonus(55, 15), 70);

  const f0 = new SteamPhysics(0); f0.state.speedMs = 30;
  const f15 = new SteamPhysics(0); f15.mods.locoSpeedBonusMPH = 15; f15.state.speedMs = 30; f15.state.boilerPSI = 185;
  for (let i = 0; i < 180; i++) {
    f0.step(DT, makeInput({ regulator: 1, reverser: 0.4 }), level, 20_000, 0, 0);
    f15.step(DT, makeInput({ regulator: 1, reverser: 0.4 }), level, 20_000, 0, 0);
  }
  assert.ok(f0.state.speedMs <= 30.0, `expected baseline capped at 30 m/s, got ${f0.state.speedMs}`);
  assert.ok(f15.state.speedMs > 30.1, `expected >30.1 m/s with +15 MPH loco bonus, got ${f15.state.speedMs}`);
});

test('Overfiring cools the bright fire more than well-timed firing and increments overfireCount', () => {
  const route = buildRoute();
  const timed = new SteamPhysics(1640, { massTons: 300 });
  const over = new SteamPhysics(1640, { massTons: 300 });
  timed.resetForLevelStart(1640);
  over.resetForLevelStart(1640);

  timed.state.coalBed = 68; timed.state.timeSinceShovelSec = 10;
  const timedStartTemp = timed.state.fireboxTempF;
  const timedFlag = timed.shovelCoal(18);

  over.state.coalBed = 88; over.state.timeSinceShovelSec = 10;
  const overStartTemp = over.state.fireboxTempF;
  const overFlag = over.shovelCoal(18);

  assert.equal(timedFlag, false);
  assert.equal(overFlag, true);
  assert.equal(timed.state.overfireCount, 0);
  assert.equal(over.state.overfireCount, 1);
  assert.ok(overStartTemp - over.state.fireboxTempF > timedStartTemp - timed.state.fireboxTempF + 25);

  over.state.coalBed = 60; over.state.timeSinceShovelSec = 2;
  assert.equal(over.shovelCoal(18), true);
  assert.equal(over.state.overfireCount, 2);

  over.step(DT, makeInput({ reverser: 0.5, damper: 0.5 }), route.sampleAtS(1640), route.totalLength, 0, 0);
  assert.ok(over.state.overfirePenaltySec < 8.0);
});

test('All 4 Depot upgrades impose documented mechanical driving trade-offs', () => {
  const route = buildRoute();
  const level = route.sampleAtS(1640);
  const baseIn = makeInput({ reverser: 0.6, damper: 0.8 });

  for (const u of UPGRADE_CATALOG) {
    assert.ok(u.tradeOff && u.tradeOff.length > 8, `Upgrade ${u.id} missing tradeOff copy`);
  }

  const bl0 = new SteamPhysics(1640, { boilerLvl: 0, massTons: 300 });
  const bl3 = new SteamPhysics(1640, { boilerLvl: 3, massTons: 300 });
  bl0.state.fireboxTempF = 600; bl3.state.fireboxTempF = 600;
  bl0.state.coalBed = 95; bl3.state.coalBed = 95;
  for (let i = 0; i < 60 * 3; i++) {
    bl0.step(DT, baseIn, level, route.totalLength, 0, 0);
    bl3.step(DT, baseIn, level, route.totalLength, 0, 0);
  }
  assert.ok(bl3.state.fireboxTempF < bl0.state.fireboxTempF, 'Expected Larger Boiler to warm firebox more slowly');

  const br0 = new SteamPhysics(1640, { brakesLvl: 0 });
  const br3 = new SteamPhysics(1640, { brakesLvl: 3 });
  for (let i = 0; i < 30; i++) {
    br0.step(DT, { ...baseIn, brakeCmd: 1 }, level, route.totalLength, 0, 0);
    br3.step(DT, { ...baseIn, brakeCmd: 1 }, level, route.totalLength, 0, 0);
  }
  assert.ok(br3.state.brakePipePSI < br0.state.brakePipePSI - 5, 'Expected sharper apply bite with upgraded brakes');

  const fb0 = new SteamPhysics(1640, { fireboxLvl: 0 });
  const fb3 = new SteamPhysics(1640, { fireboxLvl: 3 });
  fb0.state.coalBed = 76; fb0.state.timeSinceShovelSec = 10;
  fb3.state.coalBed = 76; fb3.state.timeSinceShovelSec = 10;
  assert.equal(fb0.shovelCoal(18), false);
  assert.equal(fb3.shovelCoal(18), true);
  assert.ok(fb3.state.fireboxTempF < fb0.state.fireboxTempF - 30, 'Expected deeper overfire chill at Lv3 firebox');

  const sh0 = new SteamPhysics(1640, { superheaterLvl: 0 });
  const sh3 = new SteamPhysics(1640, { superheaterLvl: 3 });
  sh0.state.boilerPSI = 185; sh3.state.boilerPSI = 185;
  sh0.state.speedMs = 0.2; sh3.state.speedMs = 0.2;
  sh0.step(DT, { ...baseIn, regulator: 0.45 }, level, route.totalLength, 0, 0);
  sh3.step(DT, { ...baseIn, regulator: 0.45 }, level, route.totalLength, 0, 0);
  const ratioStart = sh3.state.tractiveForceKN / sh0.state.tractiveForceKN;

  sh0.state.speedMs = 18; sh3.state.speedMs = 18;
  sh0.step(DT, { ...baseIn, regulator: 0.45 }, level, route.totalLength, 0, 0);
  sh3.step(DT, { ...baseIn, regulator: 0.45 }, level, route.totalLength, 0, 0);
  const ratioCruise = sh3.state.tractiveForceKN / sh0.state.tractiveForceKN;
  assert.ok(ratioCruise > ratioStart + 0.12, `Expected Superheater to favour cruise (${ratioCruise.toFixed(3)}) over start (${ratioStart.toFixed(3)})`);
});

test('wheelslip check scales by teScale on high-tractive locos and superheaters', () => {
  const sample = makeLevelSample();
  const input = makeInput({ regulator: 0.90, reverser: 0.75 });
  const base = new SteamPhysics(0, { locoTractiveMul: 1.0, superheaterLvl: 0 });
  const flagship = new SteamPhysics(0, { locoTractiveMul: 1.34, superheaterLvl: 3 });
  base.state.boilerPSI = 185; flagship.state.boilerPSI = 185;
  base.state.speedMs = 4.6; flagship.state.speedMs = 4.6;

  base.step(DT, input, sample, 20_000, 0, 0);
  flagship.step(DT, input, sample, 20_000, 0, 0);
  assert.equal(base.state.slipActive, false, `Base loco should hold grip, got slip=${base.state.wheelSlip}`);
  assert.equal(flagship.state.slipActive, true, 'High-tractive superheated loco must trigger honest wheelslip');
  assert.ok(flagship.state.wheelSlip > base.state.wheelSlip);
});

test('Ross Pop safety valve latches open at safetyPsi and reseats at safetyPsi - 2.5', () => {
  const sample = makeLevelSample();
  const p = new SteamPhysics(0, { boilerLvl: 0 });
  p.state.boilerPSI = 190; p.state.coalBed = 100; p.state.fireboxTempF = 1100; p.state.waterLevel = 90;

  let checkedRising1935 = false;
  for (let i = 0; i < 600; i++) {
    p.step(DT, makeInput({ damper: 0.9, reverser: 0.75 }), sample, 20_000, 0, 0);
    if (p.state.boilerPSI >= 193.5 && p.state.boilerPSI < 194.8) {
      assert.equal(p.state.safetyValveActive, false, `Valve popped prematurely while rising at ${p.state.boilerPSI.toFixed(2)} PSI`);
      checkedRising1935 = true;
      break;
    }
  }
  assert.ok(checkedRising1935, 'Expected boiler to rise through 193.5 PSI');

  p.state.boilerPSI = 195.2;
  p.step(DT, makeInput({ damper: 0.0, injector: true, reverser: 0.75 }), sample, 20_000, 0, 0);
  assert.equal(p.state.safetyValveActive, true);
  p.state.boilerPSI = 193.5;
  p.step(DT, makeInput({ damper: 0.0, injector: true, regulator: 0.5, reverser: 0.75 }), sample, 20_000, 0, 0);
  assert.equal(p.state.safetyValveActive, true);
  p.state.boilerPSI = 192.2;
  p.step(DT, makeInput({ damper: 0.0, injector: true, regulator: 0.5, reverser: 0.75 }), sample, 20_000, 0, 0);
  assert.equal(p.state.safetyValveActive, false);

  const b1 = new SteamPhysics(0, { boilerLvl: 1 });
  b1.state.boilerPSI = 203.8; b1.state.fireboxTempF = 400;
  b1.step(DT, makeInput({ damper: 0.0, reverser: 0.75 }), sample, 20_000, 0, 0);
  assert.equal(b1.state.safetyValveActive, false);
  b1.state.boilerPSI = 205.2;
  b1.step(DT, makeInput({ damper: 0.0, injector: true, reverser: 0.75 }), sample, 20_000, 0, 0);
  assert.equal(b1.state.safetyValveActive, true);
  b1.state.boilerPSI = 203.5;
  b1.step(DT, makeInput({ damper: 0.0, injector: true, reverser: 0.75 }), sample, 20_000, 0, 0);
  assert.equal(b1.state.safetyValveActive, true);
  b1.state.boilerPSI = 202.1;
  b1.step(DT, makeInput({ damper: 0.0, injector: true, reverser: 0.75 }), sample, 20_000, 0, 0);
  assert.equal(b1.state.safetyValveActive, false);
});

test('Westinghouse main reservoir survives normal stop, depletes on rapid fanning, caps pipe, and recharges', () => {
  const level = makeLevelSample();
  const pSingle = new SteamPhysics(1000);
  pSingle.resetForLevelStart(1000);
  pSingle.state.speedMs = 18;
  for (let i = 0; i < 60 * 10; i++) pSingle.step(DT, makeInput({ brakeCmd: 0.65 }), level, 20_000);
  for (let i = 0; i < 60 * 4; i++) pSingle.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000);
  assert.ok(pSingle.state.mainReservoirPSI > 75);
  assert.equal(pSingle.state.lowAirWarn, false);

  const pFan = new SteamPhysics(1000);
  pFan.resetForLevelStart(1000);
  pFan.state.boilerPSI = 65;
  for (let cycle = 0; cycle < 9; cycle++) {
    for (let i = 0; i < 60 * 1.5; i++) pFan.step(DT, makeInput({ brakeCmd: 1.0 }), level, 20_000);
    for (let i = 0; i < 60 * 2.2; i++) pFan.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000);
  }
  assert.ok(pFan.state.mainReservoirPSI < 75);
  assert.equal(pFan.state.lowAirWarn, true);

  for (let i = 0; i < 60 * 8; i++) pFan.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000);
  assert.ok(pFan.state.brakePipePSI <= pFan.state.mainReservoirPSI + 0.01);

  pFan.state.mainReservoirPSI = 56; pFan.state.brakePipePSI = 90;
  for (let i = 0; i < 60 * 4; i++) pFan.step(DT, makeInput({ brakeCmd: 1.0 }), level, 20_000);
  assert.ok(pFan.state.brakeCylinderPSI < 60);

  const beforeRecharge = pFan.state.mainReservoirPSI;
  pFan.state.boilerPSI = 160; pFan.state.brakePipePSI = 56;
  for (let i = 0; i < 60 * 12; i++) pFan.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000);
  assert.ok(pFan.state.mainReservoirPSI > beforeRecharge + 10);
});

test('Grade-affected sight glass sloshes downhill and sustained <5% glass blows fusible plug & fails runner', () => {
  const route = buildRoute();
  const downhill = { ...makeLevelSample(), grade: -0.034 };
  const p = new SteamPhysics(route.stations[0].s);
  p.resetForLevelStart(route.stations[0].s);
  p.state.waterLevel = 12; p.state.fireboxTempF = 920;

  p.step(DT, makeInput(), downhill, route.totalLength);
  assert.ok(p.state.waterGlassPct < p.state.waterLevel);
  assert.ok(p.state.waterGlassPct < 5);

  const runner = new LevelRunner(GLENMORE_STOPPER, route, []);
  const callumLines: string[] = [];
  let finishedReason: string | undefined;
  const cb = {
    onCallumSay: (line: string) => callumLines.push(line),
    onPromptSeen: () => {},
    onFinish: (res: { failReason?: string }) => { finishedReason = res.failReason; },
  };
  for (let i = 0; i < 60 * 9.5; i++) {
    p.state.waterLevel = Math.min(p.state.waterLevel, 12);
    p.state.fireboxTempF = Math.max(p.state.fireboxTempF, 820);
    p.step(DT, makeInput(), downhill, route.totalLength);
    runner.step(DT, p.state, cb);
    if (runner.finished) break;
  }

  assert.equal(p.state.fusiblePlugBlown, true);
  assert.equal(runner.finished, true);
  assert.equal(finishedReason, 'Fusible plug melted — boiler crown sheet ran dry!');
  assert.ok(callumLines.some((l) => /fusible plug/i.test(l)));

  p.refillSupplies();
  assert.equal(p.state.fusiblePlugBlown, true);

  for (let i = 0; i < 60 * 4; i++) p.step(DT, makeInput({ damper: 1.0 }), downhill, route.totalLength);
  assert.ok(p.state.fireboxTempF < 360);
  assert.ok(p.state.boilerPSI < 140);

  p.resetForLevelStart(route.stations[0].s);
  assert.equal(p.state.fusiblePlugBlown, false);
  assert.equal(p.state.dryCrownSec, 0);
  assert.equal(p.state.mainReservoirPSI, 110);
});

test('Unbraked -3.4% downhill coast runs away past 30.5 m/s while level stock loco caps <= 30.0 m/s', () => {
  const level = makeLevelSample();
  const downhill = { ...makeLevelSample(), grade: -0.034 };

  const pLevel = new SteamPhysics(0);
  pLevel.resetForLevelStart(0); pLevel.state.speedMs = 28;
  for (let i = 0; i < 60 * 30; i++) pLevel.step(DT, makeInput({ regulator: 1.0, reverser: 0.4 }), level, 20_000);
  assert.ok(pLevel.state.speedMs <= 30.0);

  const pRunaway = new SteamPhysics(0);
  pRunaway.resetForLevelStart(0); pRunaway.state.speedMs = 20;
  for (let i = 0; i < 60 * 75; i++) pRunaway.step(DT, makeInput({ regulator: 0, brakeCmd: 0 }), downhill, 20_000);
  assert.ok(pRunaway.state.speedMs > 30.5);
  assert.ok(pRunaway.state.speedMs <= 42.0);
});

test('SteamPhysics.repairFusiblePlug recovers a blown boiler while refillSupplies does not', () => {
  const p = new SteamPhysics(1640);
  p.resetForLevelStart(1640);
  p.state.fusiblePlugBlown = true; p.state.dryCrownSec = 9; p.state.coalBed = 0;
  p.state.waterLevel = 4; p.state.waterGlassPct = 0; p.state.boilerPSI = 55;
  p.state.fireboxTempF = 260; p.state.speedMs = 6; p.state.absSpeedMPH = 13.4;

  p.refillSupplies();
  assert.equal(p.state.fusiblePlugBlown, true);

  p.repairFusiblePlug();
  assert.equal(p.state.fusiblePlugBlown, false);
  assert.equal(p.state.dryCrownSec, 0);
  assert.equal(p.state.speedMs, 0);
  assert.ok(p.state.waterLevel >= 78);
  assert.equal(p.state.waterGlassPct, p.state.waterLevel);
  assert.ok(p.state.coalBed >= 76);
  assert.ok(p.state.boilerPSI >= 165);
  assert.ok(p.state.fireboxTempF >= 820);
  assert.equal(p.state.mainReservoirPSI, 110);
});

test('Mild-grade static hold prevents chatter, steeper grade/throttle breaks away, and ctor matches resetForLevelStart', () => {
  const route = buildRoute();
  const startS = route.stations[0].s;
  const constructed = new SteamPhysics(startS);
  const reset = new SteamPhysics(0);
  reset.resetForLevelStart(startS);
  assert.deepEqual(constructed.state, reset.state);

  const mildSample = createRouteSample();
  mildSample.s = startS;
  mildSample.grade = 0.001;

  for (const input of [makeEasyInput(0), makeInput()]) {
    const p = new SteamPhysics(startS);
    for (let i = 0; i < 600; i++) {
      p.step(DT, input, mildSample, route.totalLength);
      assert.equal(p.state.speedMs, 0);
      assert.equal(p.state.accelMs2, 0);
      assert.equal(p.state.distanceDrivenM, 0);
      assert.ok(Math.abs(p.state.s - startS) < 1e-11);
    }
  }

  const steepSample = createRouteSample();
  steepSample.s = startS;
  steepSample.grade = 0.015;
  const steepPhys = new SteamPhysics(startS);
  for (let i = 0; i < 60; i++) steepPhys.step(DT, makeInput(), steepSample, route.totalLength);
  assert.ok(Math.abs(steepPhys.state.speedMs) > 0.1);

  const throttlePhys = new SteamPhysics(startS);
  const throttleInput: PhysicsInput = makeInput({ regulator: 0.4, reverser: 0.55 });
  for (let i = 0; i < 60; i++) throttlePhys.step(DT, throttleInput, mildSample, route.totalLength);
  assert.ok(throttlePhys.state.speedMs > 0.1);
});

test('Superheater Lv 3 imposes genuine < 0.90x low-speed lag while keeping >= 4.5 m/s boost', () => {
  const route = buildRoute();
  const sample = { ...route.sampleAtS(route.stations[0].s), grade: 0 };
  const runProbe = (superheaterLvl: number, speedMs: number): number => {
    const phys = new SteamPhysics(route.stations[0].s, { superheaterLvl });
    phys.state.speedMs = speedMs;
    phys.state.absSpeedMPH = speedMs * 2.23693629;
    phys.state.boilerPSI = 185;
    phys.state.waterLevel = 80;
    phys.step(DT, makeInput({ regulator: 0.45, reverser: 0.65, sanders: true }), sample, route.totalLength, 0, 0);
    return phys.state.tractiveForceKN;
  };
  assert.ok(runProbe(3, 0.2) / runProbe(0, 0.2) < 0.90);
  assert.ok(runProbe(3, 18) / runProbe(0, 18) > 1.20);
});

test('SteamPhysics Prime Fire sweet spot vs overfire and isInCutoffSweetSpot curve', () => {
  const route = buildRoute();
  const sp = route.sampleAtS(1640);
  const primeSim = new SteamPhysics(1640);
  primeSim.state.coalBed = 60; primeSim.state.timeSinceShovelSec = 10; primeSim.state.boilerPSI = 160;
  assert.equal(primeSim.shovelCoal(18), false);
  assert.equal(primeSim.state.primeFireSec, 8.0);
  assert.equal(primeSim.state.primeFireCount, 1);

  const ctrlSim = new SteamPhysics(1640);
  ctrlSim.state.coalBed = 78; ctrlSim.state.timeSinceShovelSec = 10; ctrlSim.state.boilerPSI = 160;
  ctrlSim.state.fireboxTempF = primeSim.state.fireboxTempF;
  const stepInput = makeInput({ regulator: 0.4, reverser: 0.45, damper: 0.65 });
  for (let i = 0; i < 240; i++) {
    primeSim.step(DT, stepInput, sp, route.totalLength);
    ctrlSim.step(DT, stepInput, sp, route.totalLength);
  }
  assert.ok(primeSim.state.boilerPSI > ctrlSim.state.boilerPSI);

  const hiCoal = new SteamPhysics(1640);
  hiCoal.state.coalBed = 85; hiCoal.state.timeSinceShovelSec = 10;
  assert.equal(hiCoal.shovelCoal(18), true);
  assert.equal(hiCoal.state.primeFireSec, 0);

  const tooSoon = new SteamPhysics(1640);
  tooSoon.state.coalBed = 60; tooSoon.state.timeSinceShovelSec = 3;
  assert.equal(tooSoon.shovelCoal(18), true);
  assert.equal(tooSoon.state.primeFireSec, 0);

  assert.equal(isInCutoffSweetSpot(10, 0.5, 0.58), false);
  assert.equal(isInCutoffSweetSpot(20, 0.0, 0.52), false);
  assert.equal(isInCutoffSweetSpot(20, 0.5, 0.52), true);
  assert.equal(isInCutoffSweetSpot(45, 0.5, 0.32), true);
  assert.equal(isInCutoffSweetSpot(45, 0.5, 0.70), false);
});

test('PhysicsInput.overdrive raises tractive push, exceeds 32 m/s on level track, burns 1.65x resources, and gates on >135 PSI', () => {
  const level = makeLevelSample();
  const stock = new SteamPhysics(0);
  stock.resetForLevelStart(0); stock.state.speedMs = 28;
  for (let i = 0; i < 60 * 75; i++) {
    stock.state.boilerPSI = 185; stock.state.fireboxTempF = 920;
    stock.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: false }), level, 20_000);
  }
  assert.ok(stock.state.speedMs <= 30.0);
  assert.equal(stock.state.overdriveActive, false);

  const red = new SteamPhysics(0);
  red.resetForLevelStart(0); red.state.speedMs = 28;
  for (let i = 0; i < 60 * 75; i++) {
    red.state.boilerPSI = 185; red.state.fireboxTempF = 920;
    red.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: true }), level, 20_000);
  }
  assert.equal(red.state.overdriveActive, true);
  assert.ok(red.state.speedMs > 32.0);

  const pBase = new SteamPhysics(0);
  const pRed = new SteamPhysics(0);
  pBase.state.speedMs = 20; pRed.state.speedMs = 20;
  pBase.state.coalBed = 80; pRed.state.coalBed = 80;
  pBase.state.waterLevel = 80; pRed.state.waterLevel = 80;
  pBase.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: false }), level, 20_000);
  pRed.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: true }), level, 20_000);
  assert.ok(pRed.state.tractiveForceKN > pBase.state.tractiveForceKN * 1.15);
  assert.ok(80 - pRed.state.coalBed > (80 - pBase.state.coalBed) * 1.5);
  assert.ok(80 - pRed.state.waterLevel > (80 - pBase.state.waterLevel) * 1.5);

  const lowPsi = new SteamPhysics(0);
  lowPsi.state.boilerPSI = 132; lowPsi.state.speedMs = 20;
  lowPsi.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: true }), level, 20_000);
  assert.equal(lowPsi.state.overdriveActive, false);
});
