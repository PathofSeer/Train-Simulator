import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute, ROUTE_LANDMARKS } from '../src/world/routeData';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { LevelRunner } from '../src/game/runner';
import { resolveLevelSignals, resolveLevelSpeedZones } from '../src/game/scoring';
import { HARBOUR_LOOP } from '../src/game/levels/harbourLoop';
import { GLENMORE_STOPPER } from '../src/game/levels/glenmoreStopper';
import { makeLevelSample } from '../scripts/sim';

const DT = 1 / 60;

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

test('Westinghouse main reservoir survives normal stop, depletes on rapid fanning, caps pipe, and recharges', () => {
  const level = makeLevelSample();

  // 1. Single normal service stop keeps mainReservoirPSI healthy (> 75, no warning)
  const pSingle = new SteamPhysics(1000);
  pSingle.resetForLevelStart(1000);
  pSingle.state.speedMs = 18;
  for (let i = 0; i < 60 * 10; i++) {
    pSingle.step(DT, makeInput({ brakeCmd: 0.65 }), level, 20_000);
  }
  for (let i = 0; i < 60 * 4; i++) {
    pSingle.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000);
  }
  assert.ok(
    pSingle.state.mainReservoirPSI > 75,
    `Expected single stop reservoir > 75 PSI, got ${pSingle.state.mainReservoirPSI.toFixed(1)}`,
  );
  assert.equal(pSingle.state.lowAirWarn, false);

  // 2. Repeated rapid brake fanning depletes mainReservoirPSI below 75 and degrades braking
  const pFan = new SteamPhysics(1000);
  pFan.resetForLevelStart(1000);
  pFan.state.boilerPSI = 65; // stall compressor slightly so fanning unmistakably drains reservoir
  for (let cycle = 0; cycle < 9; cycle++) {
    for (let i = 0; i < 60 * 1.5; i++) {
      pFan.step(DT, makeInput({ brakeCmd: 1.0 }), level, 20_000);
    }
    for (let i = 0; i < 60 * 2.2; i++) {
      pFan.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000);
    }
  }
  assert.ok(
    pFan.state.mainReservoirPSI < 75,
    `Expected rapid brake fanning to drop reservoir < 75 PSI, got ${pFan.state.mainReservoirPSI.toFixed(1)}`,
  );
  assert.equal(pFan.state.lowAirWarn, true);

  // Pipe pressure ceiling: depleted reservoir cannot inflate brakePipePSI above itself
  for (let i = 0; i < 60 * 8; i++) {
    pFan.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000);
  }
  assert.ok(
    pFan.state.brakePipePSI <= pFan.state.mainReservoirPSI + 0.01,
    `Expected brakePipePSI (${pFan.state.brakePipePSI.toFixed(1)}) <= mainReservoirPSI (${pFan.state.mainReservoirPSI.toFixed(1)})`,
  );

  // Full application with depleted reservoir yields reduced brake cylinder pressure
  pFan.state.mainReservoirPSI = 56;
  pFan.state.brakePipePSI = 90;
  for (let i = 0; i < 60 * 4; i++) {
    pFan.step(DT, makeInput({ brakeCmd: 1.0 }), level, 20_000);
  }
  assert.ok(
    pFan.state.brakeCylinderPSI < 60,
    `Expected degraded brake cylinder pressure (<60 PSI) with 56 PSI reservoir, got ${pFan.state.brakeCylinderPSI.toFixed(1)}`,
  );

  // Compressor recharges when boilerPSI > 70 and brakes stay released
  const beforeRecharge = pFan.state.mainReservoirPSI;
  pFan.state.boilerPSI = 160;
  pFan.state.brakePipePSI = 56;
  for (let i = 0; i < 60 * 12; i++) {
    pFan.step(DT, makeInput({ brakeCmd: 0 }), level, 20_000);
  }
  assert.ok(
    pFan.state.mainReservoirPSI > beforeRecharge + 10,
    `Expected compressor recharge > +10 PSI, got ${(pFan.state.mainReservoirPSI - beforeRecharge).toFixed(1)}`,
  );
});

test('Grade-affected sight glass sloshes downhill and sustained <5% glass blows fusible plug & fails runner', () => {
  const route = buildRoute();
  const downhill = { ...makeLevelSample(), grade: -0.034 };
  const p = new SteamPhysics(route.stations[0].s);
  p.resetForLevelStart(route.stations[0].s);
  p.state.waterLevel = 12; // above 5% raw, but downhill slosh (-8.8%) pushes glass < 5%!
  p.state.fireboxTempF = 920;

  p.step(DT, makeInput(), downhill, route.totalLength);
  assert.ok(
    p.state.waterGlassPct < p.state.waterLevel,
    `Expected downhill waterGlassPct (${p.state.waterGlassPct.toFixed(1)}) < waterLevel (${p.state.waterLevel.toFixed(1)})`,
  );
  assert.ok(p.state.waterGlassPct < 5, `Expected downhill slosh glass < 5%, got ${p.state.waterGlassPct.toFixed(1)}`);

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

  assert.equal(p.state.fusiblePlugBlown, true, 'Expected fusible plug to melt after >=8s dry crown sheet');
  assert.equal(runner.finished, true);
  assert.equal(finishedReason, 'Fusible plug melted — boiler crown sheet ran dry!');
  assert.ok(
    callumLines.some((l) => /fusible plug/i.test(l)),
    `Expected Callum fusible plug tip, got: ${callumLines.join(' | ')}`,
  );

  // refillSupplies() must NOT repair a blown fusible plug
  p.refillSupplies();
  assert.equal(p.state.fusiblePlugBlown, true);

  // Continue a few seconds and confirm fire douses and boiler vents
  for (let i = 0; i < 60 * 4; i++) {
    p.step(DT, makeInput({ damper: 1.0 }), downhill, route.totalLength);
  }
  assert.ok(p.state.fireboxTempF < 360, `Expected doused firebox < 360°F, got ${p.state.fireboxTempF.toFixed(0)}`);
  assert.ok(p.state.boilerPSI < 140, `Expected rapid boiler vent < 140 PSI, got ${p.state.boilerPSI.toFixed(1)}`);

  // resetForLevelStart() cleanly resets fusible plug & reservoir
  p.resetForLevelStart(route.stations[0].s);
  assert.equal(p.state.fusiblePlugBlown, false);
  assert.equal(p.state.dryCrownSec, 0);
  assert.equal(p.state.mainReservoirPSI, 110);
});

test('Unbraked -3.4% downhill coast runs away past 30.5 m/s while level stock loco caps <= 30.0 m/s', () => {
  const level = makeLevelSample();
  const downhill = { ...makeLevelSample(), grade: -0.034 };

  const pLevel = new SteamPhysics(0);
  pLevel.resetForLevelStart(0);
  pLevel.state.speedMs = 28;
  for (let i = 0; i < 60 * 30; i++) {
    pLevel.step(DT, makeInput({ regulator: 1.0, reverser: 0.4 }), level, 20_000);
  }
  assert.ok(pLevel.state.speedMs <= 30.0, `Expected level stock loco <= 30.0 m/s, got ${pLevel.state.speedMs.toFixed(2)}`);

  const pRunaway = new SteamPhysics(0);
  pRunaway.resetForLevelStart(0);
  pRunaway.state.speedMs = 20;
  for (let i = 0; i < 60 * 75; i++) {
    pRunaway.step(DT, makeInput({ regulator: 0, brakeCmd: 0 }), downhill, 20_000);
  }
  assert.ok(
    pRunaway.state.speedMs > 30.5,
    `Expected unbraked -3.4% downhill runaway > 30.5 m/s, got ${pRunaway.state.speedMs.toFixed(2)}`,
  );
  assert.ok(pRunaway.state.speedMs <= 42.0, `Expected runaway <= 42.0 m/s safety cap, got ${pRunaway.state.speedMs.toFixed(2)}`);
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
