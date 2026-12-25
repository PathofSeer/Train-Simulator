import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { HighlandMoments, type MomentId } from '../src/career/moments';
import { UPGRADE_CATALOG } from '../src/career/runs';
import {
  applySpeedBonus,
  computeSignedStationOffset,
  formatSignedStationDistance,
  isLegPayEligible,
  isMissedStation,
} from '../src/world/operationsLogic';
import { makeLevelSample } from '../scripts/sim';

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

test('station pay eligibility rejects teleported and under-driven legs', () => {
  assert.equal(isLegPayEligible(true, 4000, 4000), false);
  assert.equal(isLegPayEligible(false, 2000, 4000), false); // 50% < 60%
  assert.equal(isLegPayEligible(false, 2400, 4000), true);  // 60%
  assert.equal(isLegPayEligible(false, 4100, 4000), true);
  assert.equal(isLegPayEligible(false, 50, 80), false);     // < 100 m minimum
});

test('signed overshoot distance formats past marks and detects missed stations (>400 m)', () => {
  const total = 20_000;
  assert.equal(computeSignedStationOffset(1000, 1200, total), 200);
  assert.equal(computeSignedStationOffset(1212, 1200, total), -12);
  assert.equal(formatSignedStationDistance(4140), '4.14 km');
  assert.equal(formatSignedStationDistance(120), '120 m');
  assert.equal(formatSignedStationDistance(-12), '12 m past');

  assert.equal(isMissedStation(-399, 4000), false);
  assert.equal(isMissedStation(-401, 4000), true);
  assert.equal(isMissedStation(-500, 300), false); // leg shorter than 400 m guard
});

test('Easy mode Set Back reverses and caps reverse speed at 10 MPH', () => {
  const level = makeLevelSample();
  const p = new SteamPhysics(1000);
  p.state.boilerPSI = 185;
  for (let i = 0; i < 60 * 35; i++) {
    p.step(1 / 60, makeInput({ mode: 'easy', easyLever: 1.0, easySetBack: true }), level, 20_000, 0, 0);
  }
  assert.ok(p.state.speedMs < -2, `expected reverse motion, got ${p.state.speedMs}`);
  assert.ok(p.state.absSpeedMPH <= 10.01, `expected <= 10 MPH reverse cap, got ${p.state.absSpeedMPH}`);
});

test('Depot upgrades and locomotive speedBonusMPH apply advertised effects', () => {
  const level = makeLevelSample();

  // 1. Westinghouse brakes faster pipe release
  const b0 = new SteamPhysics(0);
  b0.mods.brakesLvl = 0;
  b0.state.brakePipePSI = 25;
  const b3 = new SteamPhysics(0);
  b3.mods.brakesLvl = 3;
  b3.state.brakePipePSI = 25;
  for (let i = 0; i < 60; i++) {
    b0.step(1 / 60, makeInput({ brakeCmd: 0 }), level, 20_000, 0, 0);
    b3.step(1 / 60, makeInput({ brakeCmd: 0 }), level, 20_000, 0, 0);
  }
  assert.ok(b3.state.brakePipePSI > b0.state.brakePipePSI + 10, `expected faster release: Lv3=${b3.state.brakePipePSI}, Lv0=${b0.state.brakePipePSI}`);

  // 2. Superheater high-speed steam efficiency
  const s0 = new SteamPhysics(0);
  s0.mods.superheaterLvl = 0;
  s0.state.speedMs = 20;
  const s3 = new SteamPhysics(0);
  s3.mods.superheaterLvl = 3;
  s3.state.speedMs = 20;
  s0.step(1 / 60, makeInput({ regulator: 1, reverser: 0.4 }), level, 20_000, 0, 0);
  s3.step(1 / 60, makeInput({ regulator: 1, reverser: 0.4 }), level, 20_000, 0, 0);
  assert.ok(s3.state.steamFlow < s0.state.steamFlow, `expected lower steamDraw at speed with superheater: Lv3=${s3.state.steamFlow}, Lv0=${s0.state.steamFlow}`);

  // 3. Larger boiler headroom in Easy mode
  const bl0 = new SteamPhysics(0);
  bl0.mods.boilerLvl = 0;
  bl0.state.boilerPSI = 192;
  const bl2 = new SteamPhysics(0);
  bl2.mods.boilerLvl = 2;
  bl2.state.boilerPSI = 192;
  bl0.step(1 / 60, makeInput({ mode: 'easy', easyLever: 0 }), level, 20_000, 0, 0);
  bl2.step(1 / 60, makeInput({ mode: 'easy', easyLever: 0 }), level, 20_000, 0, 0);
  assert.ok(bl2.state.effDamper > bl0.state.effDamper, 'expected larger boiler to keep damper open past 190 PSI');

  // 4. Express speed bonus applies only to open-line limits (>= 45 MPH) and raises max speed
  assert.equal(applySpeedBonus(20, 15), 20);
  assert.equal(applySpeedBonus(35, 10), 35);
  assert.equal(applySpeedBonus(40, 10), 40);
  assert.equal(applySpeedBonus(55, 10), 65);
  assert.equal(applySpeedBonus(55, 15), 70);

  const f0 = new SteamPhysics(0);
  f0.state.speedMs = 30;
  const f15 = new SteamPhysics(0);
  f15.mods.locoSpeedBonusMPH = 15;
  f15.state.speedMs = 30;
  f15.state.boilerPSI = 185;
  for (let i = 0; i < 180; i++) {
    f0.step(1 / 60, makeInput({ regulator: 1, reverser: 0.4 }), level, 20_000, 0, 0);
    f15.step(1 / 60, makeInput({ regulator: 1, reverser: 0.4 }), level, 20_000, 0, 0);
  }
  assert.ok(f0.state.speedMs <= 30.0, `expected baseline capped at 30 m/s, got ${f0.state.speedMs}`);
  assert.ok(f15.state.speedMs > 30.1, `expected >30.1 m/s with +15 MPH loco bonus, got ${f15.state.speedMs}`);

  // 5. Firebox description clarifies Easy mode auto-fire
  const firebox = UPGRADE_CATALOG.find((u) => u.id === 'firebox');
  assert.ok(firebox && /easy/i.test(firebox.desc) && /driver/i.test(firebox.desc));
});

test('moments only reward player actions and hitting deer costs reputation', () => {
  const route = buildRoute();
  const moments = new HighlandMoments(route);
  const discovered: MomentId[] = [];
  const penalties: Array<{ id: string; rep: number }> = [];
  let jumpedS: number | null = null;

  const cb = {
    onSpeak: () => {},
    onDiscover: (id: MomentId) => { discovered.push(id); },
    onPenalty: (id: string, rep: number) => { penalties.push({ id, rep }); },
    onTriggerBagpipes: () => {},
    onCaption: () => {},
  };

  // Triggering any of the 5 moments must NOT immediately award discovery
  const ids: MomentId[] = ['deer', 'snowdrift', 'aurora', 'ghost', 'piper'];
  for (const id of ids) {
    moments.triggerMoment(id, (s) => { jumpedS = s; }, () => {}, cb);
  }
  assert.equal(discovered.length, 0, `expected 0 immediate discoveries, got ${discovered.join(',')}`);

  // enableAurora must not teleport or immediately discover
  jumpedS = null;
  moments.enableAurora();
  assert.equal(jumpedS, null);
  assert.equal(discovered.length, 0);

  // Dummy physics state helper
  const phys = new SteamPhysics(0).state;

  // Hitting the deer unscattered triggers penalty and NO discovery
  phys.s = 2480;
  phys.absSpeedMPH = 15;
  moments.update(0.1, phys, false, 'dusk', 0.5, cb);
  assert.equal(penalties.length, 1);
  assert.equal(penalties[0].id, 'deer_hit');
  assert.equal(penalties[0].rep, 25);
  assert.equal(discovered.includes('deer'), false);

  // Re-trigger deer and whistle clear -> discovers deer with no extra penalty
  moments.triggerMoment('deer', () => {}, () => {}, cb);
  phys.s = 2440;
  phys.absSpeedMPH = 10;
  moments.update(0.1, phys, true, 'dusk', 0.5, cb);
  assert.equal(discovered.includes('deer'), true);
  assert.equal(penalties.length, 1);

  // Clear snowdrift -> discovers snowdrift
  phys.s = 16262;
  moments.update(0.1, phys, false, 'dawn', 0.2, cb);
  assert.equal(discovered.includes('snowdrift'), true);

  // Wait >= 2.2s at ghost signal -> discovers ghost
  phys.s = 9620;
  phys.absSpeedMPH = 0;
  for (let i = 0; i < 30; i++) {
    moments.update(0.1, phys, false, 'night', 0.5, cb);
  }
  assert.equal(discovered.includes('ghost'), true);

  // Aurora level builds up at night -> discovers aurora
  moments.enableAurora();
  for (let i = 0; i < 20; i++) {
    moments.update(0.1, phys, false, 'night', 0.5, cb);
  }
  assert.equal(discovered.includes('aurora'), true);

  // Passing piper in dawn mist -> discovers piper
  phys.s = 4080;
  moments.update(0.1, phys, false, 'dawn', 0.5, cb);
  assert.equal(discovered.includes('piper'), true);
});
