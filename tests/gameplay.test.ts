import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import {
  buildScriptedSpeedBoardSpecs,
  computeSignedStationOffset,
  detectSignalCrossing,
  formatSignedStationDistance,
  isLegPayEligible,
  isMissedStation,
  resolveSpeedLimitAtS,
} from '../src/world/operationsLogic';
import { expLerpFactor, lerpWrapped } from '../src/world/noise';
import { SteamPhysics } from '../src/train/physics';
import { TrainControls } from '../src/train/controls';
import { EventBus, type GameEvents } from '../src/core/events';
import { GameSession } from '../src/app/session';
import { InputBinder } from '../src/app/inputBinder';
import { PauseMenu } from '../src/ui/pauseMenu';
import { GLENMORE_STOPPER } from '../src/game/levels/glenmoreStopper';
import { FULL_LEVEL_CATALOG, SPIRAL_ASCENT, SUMMIT_DESCENT, getNextFullLevel } from '../src/game/levels/index';
import { LevelRunner, PB_TRACE_STEP_SEC, evaluatePbGhostPace } from '../src/game/runner';
import { ComfortTracker, computeLevelRewards, resolveMedal, scoreLevelRun } from '../src/game/scoring';
import {
  CAREER_RUNS,
  CAREER_V2_KEY,
  LEGACY_CAREER_KEY,
  LEGACY_OPS_KEY,
  LEGACY_PROMPTS_KEY,
  MAX_LOG_ENTRIES,
  defaultCareerSave,
  getDiscountedCost,
  getDriverRank,
  loadCareerSave,
  sanitizeCareerSave,
} from '../src/career/runs';
import { HighlandMoments, type MomentId } from '../src/career/moments';
import { CallumFireman, shouldShowCutoffTip } from '../src/career/fireman';
import { makeLevelSample } from '../scripts/sim';
import { DT, makeEasyInput, makeGamepad, makeInput, makeMockStorage, runLevelAutopilot, withFakeWindow, withMockStorage } from './helpers';

const noopCb = { onCallumSay: () => {}, onPromptSeen: () => {}, onFinish: () => {} };

test('station pay eligibility rejects teleported and under-driven legs', () => {
  assert.equal(isLegPayEligible(true, 4000, 4000), false);
  assert.equal(isLegPayEligible(false, 2000, 4000), false);
  assert.equal(isLegPayEligible(false, 2400, 4000), true);
  assert.equal(isLegPayEligible(false, 4100, 4000), true);
  assert.equal(isLegPayEligible(false, 50, 80), false);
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
  assert.equal(isMissedStation(-500, 300), false);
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

  for (const id of ['deer', 'snowdrift', 'aurora', 'ghost', 'piper'] as MomentId[]) {
    moments.triggerMoment(id, (s) => { jumpedS = s; }, () => {}, cb);
  }
  assert.equal(discovered.length, 0);

  jumpedS = null;
  moments.enableAurora();
  assert.equal(jumpedS, null);
  assert.equal(discovered.length, 0);

  const phys = new SteamPhysics(0).state;
  phys.s = 2480; phys.absSpeedMPH = 15;
  moments.update(0.1, phys, false, 'dusk', 0.5, cb);
  assert.equal(penalties.length, 1);
  assert.equal(penalties[0].id, 'deer_hit');
  assert.equal(penalties[0].rep, 25);
  assert.equal(discovered.includes('deer'), false);

  moments.triggerMoment('deer', () => {}, () => {}, cb);
  phys.s = 2440; phys.absSpeedMPH = 10;
  moments.update(0.1, phys, true, 'dusk', 0.5, cb);
  assert.equal(discovered.includes('deer'), true);
  assert.equal(penalties.length, 1);

  phys.s = 16262;
  moments.update(0.1, phys, false, 'dawn', 0.2, cb);
  assert.equal(discovered.includes('snowdrift'), true);

  phys.s = 9620; phys.absSpeedMPH = 0;
  for (let i = 0; i < 30; i++) moments.update(0.1, phys, false, 'night', 0.5, cb);
  assert.equal(discovered.includes('ghost'), true);

  moments.enableAurora();
  for (let i = 0; i < 20; i++) moments.update(0.1, phys, false, 'night', 0.5, cb);
  assert.equal(discovered.includes('aurora'), true);

  phys.s = 4080;
  moments.update(0.1, phys, false, 'dawn', 0.5, cb);
  assert.equal(discovered.includes('piper'), true);
});

test('Driver-mode autopilot completes The Glenmore Stopper with Silver or better and <=14 shovels', () => {
  const res = runLevelAutopilot(GLENMORE_STOPPER);
  console.log('[autopilot glenmore_stopper]', JSON.stringify({ total: res.total, medal: res.medal, elapsedSec: res.elapsedSec, stopOffsetM: res.stopOffsetM, comfortPct: res.comfortPct, discipline: res.discipline, shovelsUsed: res.shovelsUsed, overfireCount: res.overfireCount }));
  assert.equal(res.failed, false);
  assert.ok(res.total >= 75);
  assert.ok(res.medal === 'silver' || res.medal === 'gold');
  assert.ok(res.shovelsUsed <= 14);
  assert.equal(res.overfireCount, 0);
  assert.ok(res.elapsedSec >= 250 && res.elapsedSec <= 330);
});

test('Full-power overshoot run fails The Glenmore Stopper', () => {
  const route = buildRoute();
  const runner = new LevelRunner(GLENMORE_STOPPER, route, []);
  const physics = new SteamPhysics(runner.startS, { massTons: GLENMORE_STOPPER.massTons });
  physics.resetForLevelStart(runner.startS);
  const input = makeEasyInput(1.0);
  for (let i = 0; i < 360 * 60 && !runner.finished; i++) {
    physics.step(DT, input, route.sampleAtS(physics.state.s), route.totalLength, 0.2, 0);
    runner.step(DT, physics.state, noopCb);
  }
  assert.ok(runner.finished && runner.result);
  assert.equal(runner.result.failed, true);
  assert.equal(runner.result.total, 0);
  assert.equal(runner.result.medal, 'none');
});

test('Repeatable Retry restores clean deterministic state and identical replay score', () => {
  const route = buildRoute();
  const runner = new LevelRunner(GLENMORE_STOPPER, route, []);
  const physics = new SteamPhysics(runner.startS, { massTons: GLENMORE_STOPPER.massTons });
  for (let attempt = 0; attempt < 3; attempt++) {
    runner.reset();
    physics.resetForLevelStart(runner.startS);
    assert.equal(runner.elapsedSec, 0);
    assert.equal(runner.comfort.scorePct, 100);
    assert.equal(physics.state.shovelCount, 0);
    assert.equal(physics.state.overfireCount, 0);
    assert.equal(physics.state.boilerPSI, 185);
    assert.equal(physics.state.s, runner.startS);
    for (let i = 0; i < 60 * 20; i++) {
      physics.step(DT, makeEasyInput(0.8), route.sampleAtS(physics.state.s), route.totalLength, 0.2, 0);
      runner.step(DT, physics.state, noopCb);
    }
    physics.shovelCoal(18);
    assert.ok(runner.elapsedSec > 10 && physics.state.shovelCount >= 1);
  }
  const first = runLevelAutopilot(GLENMORE_STOPPER);
  const second = runLevelAutopilot(GLENMORE_STOPPER);
  assert.equal(first.total, second.total);
  assert.equal(first.medal, second.medal);
  assert.equal(first.shovelsUsed, second.shovelsUsed);
});

test('Scoring rubric matches stop accuracy, punctuality, medals, and weakest-category tip', () => {
  const base = { level: GLENMORE_STOPPER, failed: false, stopOffsetM: 1.5, elapsedSec: 300, comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false, shovelsUsed: 10, overfireCount: 0 };
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: 2 }).stopAccuracy, 40);
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: -2 }).stopAccuracy, 40);
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: 25 }).stopAccuracy, 0);
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: -25 }).stopAccuracy, 0);
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: 13.5 }).stopAccuracy, 20);
  assert.equal(scoreLevelRun({ ...base, elapsedSec: 285 }).punctuality, 20);
  assert.equal(scoreLevelRun({ ...base, elapsedSec: 315 }).punctuality, 20);
  assert.equal(scoreLevelRun({ ...base, elapsedSec: 210 }).punctuality, 0);
  assert.equal(scoreLevelRun({ ...base, elapsedSec: 390 }).punctuality, 0);
  assert.equal(resolveMedal(59, GLENMORE_STOPPER.medals, false), 'none');
  assert.equal(resolveMedal(60, GLENMORE_STOPPER.medals, false), 'bronze');
  assert.equal(resolveMedal(75, GLENMORE_STOPPER.medals, false), 'silver');
  assert.equal(resolveMedal(90, GLENMORE_STOPPER.medals, false), 'gold');
  assert.equal(resolveMedal(95, GLENMORE_STOPPER.medals, true), 'none');
  assert.match(scoreLevelRun({ ...base, comfortPct: 20 }).callumTip, /brake|teacup|feather/i);
  assert.match(scoreLevelRun({ ...base, elapsedSec: 390 }).callumTip, /behind/i);
  assert.match(scoreLevelRun({ ...base, stopOffsetM: 24 }).callumTip, /short/i);
  assert.match(scoreLevelRun({ ...base, spadCount: 1, deerHit: true }).callumTip, /danger board/i);
});

test('ComfortTracker rewards easing brake off before stopping over slamming full brake', () => {
  const smooth = new ComfortTracker();
  const slam = new ComfortTracker();
  let vSmooth = 8.0;
  for (let i = 0; i < 60 * 14 && vSmooth > 0; i++) {
    const accel = vSmooth > 3.5 ? -0.38 : -0.12 - (vSmooth / 3.5) * 0.22;
    vSmooth = Math.max(0, vSmooth + accel * DT);
    smooth.step(DT, accel, vSmooth * 2.23694);
  }
  let vSlam = 8.0;
  for (let i = 0; i < 60 * 14 && vSlam > 0; i++) {
    vSlam = Math.max(0, vSlam - 1.15 * DT);
    slam.step(DT, -1.15, vSlam * 2.23694);
  }
  assert.ok(smooth.scorePct > slam.scorePct + 10);
});

test('All 5 full-loop levels complete via Driver-mode autopilot scoring Silver or better with 0 SPADs', () => {
  assert.equal(FULL_LEVEL_CATALOG.length, 5);
  for (const lvl of FULL_LEVEL_CATALOG) {
    const res = runLevelAutopilot(lvl);
    console.log(`[autopilot ${lvl.id}]`, JSON.stringify({ total: res.total, medal: res.medal, elapsed: Math.round(res.elapsedSec), booked: lvl.bookedTimeSec, offM: Math.round(res.stopOffsetM * 10) / 10, comfortPct: res.comfortPct, disc: res.discipline, spads: res.spadCount, shovels: res.shovelsUsed }));
    assert.equal(res.failed, false, `${lvl.id} failed: ${res.failReason}`);
    assert.equal(res.spadCount, 0, `${lvl.id} SPADs=${res.spadCount}`);
    assert.ok(res.total >= 75, `${lvl.id} scored ${res.total}`);
  }
});

test('Career runs link to scored levels and award medal reputation and £ bonuses', () => {
  const nonFree = CAREER_RUNS.filter((r) => r.id !== 'free');
  assert.equal(nonFree.length, 4);
  const route = buildRoute();
  for (const r of nonFree) {
    const base = FULL_LEVEL_CATALOG.find((l) => l.id === r.levelId)!;
    assert.ok(base);
    assert.ok(route.stations.some((s) => s.id === r.startStationId));
    const lvl = { ...base, rewardBonus: r.rewardBonus, smoothWeight: r.smoothWeight, punctualityWeight: r.punctualityWeight };
    const goldR = computeLevelRewards(lvl, 'gold', false);
    const silverR = computeLevelRewards(lvl, 'silver', false);
    const bronzeR = computeLevelRewards(lvl, 'bronze', false);
    const failR = computeLevelRewards(lvl, 'none', true);
    assert.equal(goldR.poundsAwarded, r.rewardBonus);
    assert.ok(silverR.poundsAwarded > bronzeR.poundsAwarded && bronzeR.poundsAwarded > 0);
    assert.equal(failR.poundsAwarded, 0);
    assert.ok(goldR.repDelta > silverR.repDelta && silverR.repDelta > bronzeR.repDelta);
    assert.ok(failR.repDelta < 0);
  }
  const schoolBase = FULL_LEVEL_CATALOG.find((l) => l.id === 'glenmore_stopper')!;
  const perfect = scoreLevelRun({ level: { ...schoolBase, smoothWeight: 1.5 }, failed: false, stopOffsetM: 0, elapsedSec: schoolBase.bookedTimeSec, comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false, shovelsUsed: 10, overfireCount: 0 });
  assert.ok(perfect.comfort > 28 && perfect.total >= 99 && perfect.total <= 100);
});

test('All 5 special Highland moments are discoverable in normal play without triggerMoment()', () => {
  const route = buildRoute();
  const moments = new HighlandMoments(route);
  const found = new Set<MomentId>();
  const cb = { onSpeak: () => {}, onDiscover: (id: MomentId) => { found.add(id); }, onTriggerBagpipes: () => {}, onCaption: () => {} };
  moments.configureForNormalPlay('winter', 'mist', 'dawn');
  const p = new SteamPhysics(0).state;

  p.s = 2420; p.absSpeedMPH = 15; moments.update(DT, p, true, 'dawn', 0.5, cb, 'winter', 0);
  p.s = 4080; p.absSpeedMPH = 25; moments.update(DT, p, false, 'dawn', 0.5, cb, 'winter', 0);
  p.s = 9630; p.absSpeedMPH = 0; for (let i = 0; i < 60 * 3; i++) moments.update(DT, p, false, 'dusk', 0.5, cb, 'winter', 0);
  p.s = 16250; p.absSpeedMPH = 20; moments.update(DT, p, false, 'night', 0.1, cb, 'winter', 0.6);
  p.s = 16265; moments.update(DT, p, false, 'night', 0.1, cb, 'winter', 0.6);
  p.s = 16400; for (let i = 0; i < 60 * 3; i++) moments.update(DT, p, false, 'night', 0.1, cb, 'winter', 0.6);
  assert.deepEqual([...found].sort(), ['aurora', 'deer', 'ghost', 'piper', 'snowdrift']);
});

test('TrainControls isolates Drone lock, clears RB/A on lock, and handles Pro/Modern gamepad bindings', () => {
  const gp = makeGamepad();
  let coals = 0;
  withFakeWindow(() => {
    const controls = new TrainControls({ onShovelCoal: () => { coals++; } });
    try {
      controls.setControlScheme('pro');
      gp.buttons[5].pressed = true;
      gp.buttons[0].pressed = true;
      let snap = controls.update(0.1, 0);
      assert.equal(snap.sanders, true);
      assert.equal(snap.whistle, true);

      controls.setDroneInputLocked(true);
      assert.equal(controls.sanders, false);
      assert.equal(controls.whistle, false);

      const regBefore = controls.regulator;
      const revBefore = controls.reverser;
      const dmpBefore = controls.damper;
      const injBefore = controls.injector;
      gp.axes[1] = -1; gp.buttons[7].value = 1; gp.buttons[12].pressed = true; gp.buttons[15].pressed = true;
      gp.buttons[1].pressed = true; gp.buttons[2].pressed = true;
      snap = controls.update(0.2, 0);
      assert.equal(snap.regulator, regBefore);
      assert.equal(snap.reverser, revBefore);
      assert.equal(snap.damper, dmpBefore);
      assert.equal(snap.injector, injBefore);
      assert.equal(coals, 0);
      assert.equal(snap.sanders, false);
      assert.equal(snap.whistle, false);

      gp.axes[1] = 0; gp.buttons[7].value = 0; gp.buttons[12].pressed = false; gp.buttons[15].pressed = false;
      gp.buttons[5].pressed = false; gp.buttons[0].pressed = false;
      controls.setDroneInputLocked(false);
      snap = controls.update(0.1, 0);
      assert.equal(snap.injector, injBefore);
      assert.equal(coals, 0);

      gp.buttons[1].pressed = false; controls.update(0.05, 0);
      gp.buttons[1].pressed = true; snap = controls.update(0.05, 0);
      assert.equal(snap.injector, true);

      gp.buttons[1].pressed = false; controls.update(0.05, 0);
      controls.setControlScheme('modern');
      gp.buttons[1].pressed = true;
      assert.equal(controls.update(0.05, 0).injector, false);
      controls.setControlScheme('pro');
      assert.equal(controls.update(0.05, 0).injector, false);

      gp.buttons[1].pressed = false; gp.buttons[7].value = 1.0; gp.buttons[12].pressed = true; gp.buttons[15].pressed = true; gp.buttons[5].pressed = true;
      snap = controls.update(0.2, 0);
      assert.ok(snap.regulator > 0.1 && snap.reverser > revBefore && snap.damper > dmpBefore && snap.sanders === true);

      gp.buttons[7].value = 0; gp.buttons[12].pressed = false; gp.buttons[13].pressed = true; gp.buttons[15].pressed = false; gp.buttons[14].pressed = true; gp.buttons[5].pressed = false;
      const revHigh = snap.reverser; const dmpHigh = snap.damper;
      snap = controls.update(0.2, 0);
      assert.ok(snap.reverser < revHigh && snap.damper < dmpHigh && snap.sanders === false);
    } finally {
      controls.dispose();
    }
  }, { navigator: { getGamepads: () => [gp] } as unknown as Navigator });
});

test('scoreLevelRun dynamic max denominators always sum to 100 and bound every category', () => {
  const baseLevel = FULL_LEVEL_CATALOG.find((l) => l.id === 'glenmore_stopper')!;
  for (const p of [{ name: 'default', sw: 1, pw: 1 }, ...CAREER_RUNS.map((r) => ({ name: r.id, sw: r.smoothWeight, pw: r.punctualityWeight }))]) {
    const level = { ...baseLevel, smoothWeight: p.sw, punctualityWeight: p.pw };
    const r = scoreLevelRun({ level, failed: false, stopOffsetM: 0, elapsedSec: level.bookedTimeSec, comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false, shovelsUsed: 8, overfireCount: 0 });
    assert.equal(r.maxStop + r.maxPunctuality + r.maxComfort + r.maxDiscipline, 100);
    assert.ok(r.stopAccuracy <= r.maxStop && r.punctuality <= r.maxPunctuality && r.comfort <= r.maxComfort && r.discipline <= r.maxDiscipline);
    assert.equal(r.total, 100);
  }
});

test('getDriverRank thresholds, getDiscountedCost rounding, and legacy save compatibility', () => {
  assert.equal(getDriverRank(0).title, 'Relief Fireman'); assert.equal(getDriverRank(0).discountPct, 0);
  assert.equal(getDriverRank(149).title, 'Relief Fireman');
  assert.equal(getDriverRank(150).title, 'Shed Driver'); assert.equal(getDriverRank(150).discountPct, 10);
  assert.equal(getDriverRank(349).title, 'Shed Driver');
  assert.equal(getDriverRank(350).title, 'Highland Express'); assert.equal(getDriverRank(350).discountPct, 15);
  assert.equal(getDriverRank(599).title, 'Highland Express');
  assert.equal(getDriverRank(600).title, 'Royal Mail Master'); assert.equal(getDriverRank(600).discountPct, 20);
  assert.equal(getDiscountedCost(0, 600), 0);
  assert.equal(getDiscountedCost(120, 0), 120);
  assert.equal(getDiscountedCost(120, 150), 108);
  assert.equal(getDiscountedCost(350, 350), 298);
  assert.equal(getDiscountedCost(1400, 600), 1120);
  const legacy = defaultCareerSave();
  assert.equal(getDriverRank(legacy.reputation).title, 'Relief Fireman');
});

test('approach-controlled red signals stay red >20 MPH, clear <20 MPH inside 420 m, and SPAD once', () => {
  const route = buildRoute();
  for (const [levelId, sigId] of [['peat_moor_run', 'sig_cairn_app'], ['spiral_ascent', 'sig_pine_app']] as const) {
    const level = FULL_LEVEL_CATALOG.find((l) => l.id === levelId)!;
    const runner = new LevelRunner(level, route, []);
    const sig = runner.signals.find((s) => s.id === sigId)!;
    assert.equal(sig.aspect, 'red');

    const phys = new SteamPhysics(sig.s + 2);
    phys.state.speedMs = 12; phys.state.absSpeedMPH = 26.8;
    runner.step(DT, phys.state, noopCb);
    assert.equal(runner.spadCount, 0);

    runner.reset();
    phys.state.s = sig.s - 200; phys.state.absSpeedMPH = 28; phys.state.speedMs = 12.5;
    runner.step(DT, phys.state, noopCb);
    assert.equal(sig.aspect, 'red');

    phys.state.s = sig.s - 10; runner.step(DT, phys.state, noopCb);
    phys.state.s = sig.s + 10; runner.step(DT, phys.state, noopCb);
    runner.recordSpad(sig.id);
    assert.equal(runner.spadCount, 1);

    runner.reset();
    const seen: string[] = [];
    phys.state.s = sig.s - 350; phys.state.absSpeedMPH = 16; phys.state.speedMs = 7.15;
    runner.step(DT, phys.state, { ...noopCb, onSignalAspect: (id, aspect) => seen.push(`${id}:${aspect}`) });
    assert.equal(sig.aspect, 'yellow');
    assert.deepEqual(seen, [`${sigId}:yellow`]);
  }
});

test('paceDeltaSec gates on 8s elapsed and Ghost Signal allowance only forgives lateness', () => {
  const route = buildRoute();
  const peat = FULL_LEVEL_CATALOG.find((l) => l.id === 'peat_moor_run')!;
  const runner = new LevelRunner(peat, route, []);
  const phys = new SteamPhysics(runner.startS);
  phys.state.distanceDrivenM = 5; phys.state.absSpeedMPH = 12;
  assert.equal(runner.step(2, phys.state, noopCb).paceDeltaSec, null);
  assert.equal(typeof runner.step(7, phys.state, noopCb).paceDeltaSec, 'number');

  const base = { level: peat, failed: false, stopOffsetM: 0, elapsedSec: peat.bookedTimeSec + 45, comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false, shovelsUsed: 8, overfireCount: 0 };
  const lateNoGhost = scoreLevelRun({ ...base, timeAllowanceSec: 0 });
  const lateWithGhost = scoreLevelRun({ ...base, timeAllowanceSec: 40 });
  assert.equal(lateNoGhost.timeDeltaSec, 45);
  assert.equal(lateWithGhost.timeDeltaSec, 5);
  assert.ok(lateWithGhost.punctuality > lateNoGhost.punctuality);
  assert.equal(scoreLevelRun({ ...base, elapsedSec: peat.bookedTimeSec - 10, timeAllowanceSec: 40 }).timeDeltaSec, -10);
});

test('resolveSpeedLimitAtS, LevelRunner speedBonusMPH, and scripted speed boards stay in parity', () => {
  const route = buildRoute();
  for (const level of FULL_LEVEL_CATALOG) {
    const runner = new LevelRunner(level, route, []);
    const probeS = runner.startS + Math.min(900, runner.legLengthM * 0.4);
    assert.equal(runner.getSpeedLimitMPH(probeS), resolveSpeedLimitAtS(probeS, runner.speedZones, level.defaultLimitMPH, route.totalLength, 0));
    runner.setSpeedBonusMPH(15);
    assert.equal(runner.getSpeedLimitMPH(probeS), resolveSpeedLimitAtS(probeS, runner.speedZones, level.defaultLimitMPH, route.totalLength, 15));
    assert.equal(runner.getSpeedLimitMPH(runner.startS), 20);
    assert.equal(resolveSpeedLimitAtS(runner.startS, runner.speedZones, level.defaultLimitMPH, route.totalLength, 15), 20);
  }
  const wrappedZones = [{ sStart: 19_800, sEnd: 200, limitMPH: 30 }];
  assert.equal(resolveSpeedLimitAtS(19_900, wrappedZones, 55, 20_000, 10), 30);
  assert.equal(resolveSpeedLimitAtS(100, wrappedZones, 55, 20_000, 10), 30);
  assert.equal(resolveSpeedLimitAtS(500, wrappedZones, 55, 20_000, 10), 65);
  for (const id of ['peat_moor_run', 'harbour_loop'] as const) {
    const level = FULL_LEVEL_CATALOG.find((l) => l.id === id)!;
    const runner = new LevelRunner(level, route, []);
    assert.ok(buildScriptedSpeedBoardSpecs(runner.speedZones, level.defaultLimitMPH, route.totalLength).some((b) => b.mph === 40));
  }
});

test('Modern Air Brake Space ramps smoothly and setPaused(true) blocks inputs', () => {
  let shovels = 0;
  withFakeWindow(({ dispatch }) => {
    const controls = new TrainControls({ onShovelCoal: () => { shovels++; } });
    try {
      controls.setControlScheme('modern');
      controls.brakeCmd = 0;
      dispatch('keydown', { code: 'Space', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
      controls.update(0.1, 25);
      assert.ok(controls.brakeCmd > 0.05 && controls.brakeCmd < 0.5);
      dispatch('keyup', { code: 'Space' });

      const regBefore = controls.regulator; const brakeBefore = controls.brakeCmd; const injBefore = controls.injector;
      controls.setPaused(true);
      dispatch('keydown', { code: 'KeyF', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
      dispatch('keydown', { code: 'KeyI', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
      dispatch('keydown', { code: 'KeyW', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
      dispatch('keydown', { code: 'Space', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
      const snap = controls.update(0.25, 25);
      assert.equal(shovels, 0);
      assert.equal(snap.injector, injBefore);
      assert.equal(snap.regulator, regBefore);
      assert.equal(snap.brakeCmd, brakeBefore);
    } finally {
      controls.dispose();
    }
  });
});

test('CallumFireman assisting mode respects 6.5 s shovel cooldown to prevent double-shovel overfire', () => {
  const phys = new SteamPhysics(1640);
  phys.resetForLevelStart(1640);
  phys.state.coalBed = 20; phys.state.timeSinceShovelSec = 10;
  withFakeWindow(() => {
    const controls = new TrainControls({ onShovelCoal: () => {} });
    try {
      controls.setControlScheme('pro');
      const callum = new CallumFireman();
      callum.mode = 'assisting';
      let shovelCalls = 0;
      const cb = { onSpeak: () => {}, onShovel: () => { shovelCalls += 1; phys.shovelCoal(18); } };
      for (let i = 0; i < 10; i++) {
        callum.update(DT, phys, controls, 0, 'green', 900, cb);
        phys.state.timeSinceShovelSec += DT;
      }
      assert.equal(shovelCalls, 1);
      assert.equal(phys.state.overfireCount, 0);
      phys.state.timeSinceShovelSec = 6.6;
      callum.update(DT, phys, controls, 0, 'green', 900, cb);
      assert.equal(shovelCalls, 2);
      assert.equal(phys.state.overfireCount, 0);
    } finally {
      controls.dispose();
    }
  });
});

test('SPIRAL_ASCENT is 465s, getNextFullLevel chains all 5 legs, and short stops >28m do not lock finish', () => {
  assert.equal(SPIRAL_ASCENT.bookedTimeSec, 465);
  const ids: string[] = [FULL_LEVEL_CATALOG[0].id];
  let cur = getNextFullLevel(ids[0]);
  while (cur) { ids.push(cur.id); cur = getNextFullLevel(cur.id); }
  assert.deepEqual(ids, ['glenmore_stopper', 'peat_moor_run', 'spiral_ascent', 'summit_descent', 'harbour_loop']);
  assert.equal(getNextFullLevel('harbour_loop'), null);
  assert.equal(getNextFullLevel('does_not_exist'), null);

  const route = buildRoute();
  const runner = new LevelRunner(FULL_LEVEL_CATALOG[0], route, []);
  const phys = new SteamPhysics(runner.endS - 35);
  phys.state.distanceDrivenM = 500; phys.state.absSpeedMPH = 0;
  for (let i = 0; i < 120; i++) runner.step(DT, phys.state, noopCb);
  assert.equal(runner.finished, false);
  phys.state.s = runner.endS - 5;
  for (let i = 0; i < 120; i++) runner.step(DT, phys.state, noopCb);
  assert.equal(runner.finished, true);
  assert.ok(runner.result && !runner.result.failed);
});

test('expLerpFactor and ComfortTracker are frame-rate invariant and lerpWrapped stays continuous across loop seam', () => {
  for (const rate of [3.5, 8.0]) {
    const exact = 1 - Math.exp(-rate);
    for (const hz of [30, 60, 120]) {
      let x = 0;
      for (let i = 0; i < hz; i++) x += (1 - x) * expLerpFactor(rate, 1 / hz);
      assert.ok(Math.abs(x - exact) < 1e-10);
    }
  }
  const runComfort = (hz: number) => {
    const t = new ComfortTracker();
    const dt = 1 / hz;
    t.step(dt, 0, 12);
    for (let i = 1; i <= 4 * hz; i++) t.step(dt, -0.8, 12 - 8 * (i / (4 * hz)));
    return t.scorePct;
  };
  const [c30, c60, c120] = [runComfort(30), runComfort(60), runComfort(120)];
  assert.ok(Math.abs(c30 - c60) <= 1.5 && Math.abs(c60 - c120) <= 1.5 && Math.abs(c30 - c120) <= 1.5);
  const period = 20440.0;
  assert.ok(Math.abs(lerpWrapped(20439.0, 1.0, 0.5, period)) < 1e-9 || Math.abs(lerpWrapped(20439.0, 1.0, 0.5, period) - period) < 1e-9);
  assert.ok(Math.abs(lerpWrapped(1.0, 20439.0, 0.5, period)) < 1e-9 || Math.abs(lerpWrapped(1.0, 20439.0, 0.5, period) - period) < 1e-9);
  assert.equal(lerpWrapped(100, 110, 0.25, period), 102.5);
});

test('v1 saves migrate losslessly into v2 and sanitizeCareerSave clamps invalid/corrupt payloads', () => {
  withMockStorage((storage) => {
    storage.setItem(LEGACY_CAREER_KEY, JSON.stringify({
      reputation: 245, medals: { glenmore_stopper: 'gold' }, bestScores: { glenmore_stopper: 94 },
      discoveredMoments: ['deer', 'aurora'], logEntries: ['Signed on', 'Beat Leg 1'],
      upgrades: { boiler: 2, brakes: 1, firebox: 0, superheater: 3 },
      ownedLocos: ['highland42', 'caledonian123'], activeLocoId: 'caledonian123',
    }));
    storage.setItem(LEGACY_OPS_KEY, JSON.stringify({ pounds: 640, completedStops: 7, bestSmoothScore: 98, violations: 2 }));
    storage.setItem(LEGACY_PROMPTS_KEY, JSON.stringify(['start', 'brake']));

    const migrated = loadCareerSave();
    assert.equal(migrated.version, 2);
    assert.equal(migrated.pounds, 640);
    assert.equal(migrated.completedStops, 7);
    assert.equal(migrated.bestSmoothScore, 98);
    assert.equal(migrated.violations, 2);
    assert.equal(migrated.reputation, 245);
    assert.equal(migrated.medals.glenmore_stopper, 'gold');
    assert.equal(migrated.bestScores.glenmore_stopper, 94);
    assert.deepEqual(migrated.discoveredMoments, ['deer', 'aurora']);
    assert.deepEqual(migrated.upgrades, { boiler: 2, brakes: 1, firebox: 0, superheater: 3 });
    assert.deepEqual(migrated.ownedLocos, ['highland42', 'caledonian123']);
    assert.equal(migrated.activeLocoId, 'caledonian123');
    assert.deepEqual(migrated.seenPrompts, ['start', 'brake']);
    assert.ok(storage.getItem(CAREER_V2_KEY));
  });

  const clean = sanitizeCareerSave({
    pounds: -200, completedStops: Number.NaN, bestSmoothScore: 999, violations: -5, reputation: 4500,
    medals: { good: 'silver', bad: 'platinum' }, bestScores: { good: 140, nan: Number.NaN },
    completionCounts: { good: 3, neg: -2 }, masteryBadges: { good: 'manual', invalid: 'wizard' },
    discoveredMoments: ['deer', 'deer', 'fake_moment'], logEntries: Array.from({ length: 55 }, (_, i) => `Run #${i + 1}`),
    upgrades: { boiler: 9, brakes: -1, firebox: 2, superheater: Number.POSITIVE_INFINITY },
    ownedLocos: ['ghost_loco'], activeLocoId: 'ghost_loco', seenPrompts: ['start', 'start', '   ', 42],
  });
  assert.equal(clean.pounds, 0); assert.equal(clean.completedStops, 0);
  assert.equal(clean.bestSmoothScore, 100); assert.equal(clean.violations, 0);
  assert.equal(clean.reputation, 1000); assert.deepEqual(clean.medals, { good: 'silver' });
  assert.deepEqual(clean.bestScores, { good: 100 }); assert.deepEqual(clean.completionCounts, { good: 3 });
  assert.deepEqual(clean.masteryBadges, { good: 'manual' }); assert.deepEqual(clean.discoveredMoments, ['deer']);
  assert.equal(clean.logEntries.length, MAX_LOG_ENTRIES); assert.equal(clean.logEntries[0], 'Run #16');
  assert.deepEqual(clean.upgrades, { boiler: 3, brakes: 0, firebox: 2, superheater: 0 });
  assert.deepEqual(clean.ownedLocos, ['highland42']); assert.equal(clean.activeLocoId, 'highland42');
  assert.deepEqual(clean.seenPrompts, ['start']);
});

test('Mastery bonus, diminishing repeat payouts, medal-upgrade floor, and firing/blow-off discipline work correctly', () => {
  const lvl = { ...GLENMORE_STOPPER, rewardBonus: 200 };
  assert.equal(computeLevelRewards(lvl, 'gold', false).poundsAwarded, 200);
  const drv = computeLevelRewards(lvl, 'gold', false, { masteryTier: 'driver', priorCompletions: 0 });
  const man = computeLevelRewards(lvl, 'gold', false, { masteryTier: 'manual', priorCompletions: 0 });
  assert.equal(drv.poundsAwarded, 250); assert.equal(drv.masteryBonusPounds, 50);
  assert.equal(man.poundsAwarded, 250);
  assert.equal(computeLevelRewards(lvl, 'gold', false, { priorCompletions: 1, prevMedal: 'gold' }).poundsAwarded, 100);
  assert.equal(computeLevelRewards(lvl, 'gold', false, { priorCompletions: 2, prevMedal: 'gold' }).poundsAwarded, 50);
  assert.equal(computeLevelRewards(lvl, 'gold', false, { priorCompletions: 2, prevMedal: 'bronze' }).poundsAwarded, 130);

  const cleanRun = scoreLevelRun({ level: lvl, failed: false, stopOffsetM: 1, elapsedSec: lvl.bookedTimeSec, comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false, shovelsUsed: 8, overfireCount: 0, blowOffSec: 0 });
  const badFire = scoreLevelRun({ level: lvl, failed: false, stopOffsetM: 1, elapsedSec: lvl.bookedTimeSec, comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false, shovelsUsed: 12, overfireCount: 2, blowOffSec: 16 });
  assert.ok(badFire.discipline < cleanRun.discipline && badFire.total < cleanRun.total);

  const route = buildRoute();
  const runner = new LevelRunner(GLENMORE_STOPPER, route);
  const phys = new SteamPhysics(runner.startS);
  phys.state.distanceDrivenM = 5; phys.state.absSpeedMPH = 10; phys.state.safetyValveActive = true; phys.state.effDamper = 0.25;
  for (let i = 0; i < 60; i++) runner.step(DT, phys.state, noopCb);
  assert.equal(runner.blowOffSec, 0);
  phys.state.effDamper = 0.8;
  for (let i = 0; i < 60; i++) runner.step(DT, phys.state, noopCb);
  assert.ok(Math.abs(runner.blowOffSec - 1.0) < 0.05);
});

test('Special Service keys stay separate from base legs and whisky/mail are differentiated', () => {
  const whisky = CAREER_RUNS.find((r) => r.id === 'whisky')!;
  const mail = CAREER_RUNS.find((r) => r.id === 'mail')!;
  assert.equal(whisky.timePreset, 'dusk'); assert.equal(whisky.season, 'autumn');
  assert.equal(whisky.weather, 'rain'); assert.equal(whisky.massTons, 380);
  assert.equal(mail.massTons, 340); assert.equal(mail.punctualityWeight, 1.4);
  assert.equal(mail.bookedTimeSec, 250); assert.ok(mail.bookedTimeSec! < SUMMIT_DESCENT.bookedTimeSec);

  withMockStorage(() => {
    const session = new GameSession(buildRoute());
    session.beginLevel({ ...SPIRAL_ASCENT, careerRunId: 'whisky', title: whisky.title });
    const fakeRes = scoreLevelRun({ level: SPIRAL_ASCENT, failed: false, stopOffsetM: 1, elapsedSec: SPIRAL_ASCENT.bookedTimeSec, comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false, shovelsUsed: 10, overfireCount: 0, masteryTier: 'manual' });
    session.persistLevelResult(fakeRes, () => {}, () => {});
    assert.equal(session.careerSave.medals.whisky, 'gold');
    assert.equal(session.careerSave.masteryBadges.whisky, 'manual');
    assert.equal(session.careerSave.completionCounts.whisky, 1);
    assert.equal(session.careerSave.medals.spiral_ascent, undefined);
    assert.equal(session.careerSave.bestScores.spiral_ascent, undefined);
  });
});

test('TPO Mail-Pouch catcher rewards speed window with zero miss penalty and Whistle Salutes fire once per landmark', () => {
  const route = buildRoute();
  const baseInput = { level: GLENMORE_STOPPER, failed: false, stopOffsetM: 1.0, elapsedSec: 300, comfortPct: 100, overspeedSec: 0, spadCount: 0, deerHit: false, shovelsUsed: 8, overfireCount: 0 };
  const hitRunner = new LevelRunner(GLENMORE_STOPPER, route);
  const caughtLabels: string[] = [];
  const saluted: string[] = [];
  const cb = { ...noopCb, onMailCatch: (c: { label: string }) => caughtLabels.push(c.label), onWhistleSalute: (lm: string) => saluted.push(lm) };
  const phys = new SteamPhysics(3240).state;
  phys.distanceDrivenM = 1600; phys.speedMs = 13.5; phys.absSpeedMPH = 30.2;
  hitRunner.step(0.1, phys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  phys.s = 3255; hitRunner.step(0.1, phys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  assert.equal(hitRunner.mailCaught, 1); assert.equal(caughtLabels.length, 1);
  hitRunner.step(0.1, phys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  assert.equal(hitRunner.mailCaught, 1);

  const hitScore = scoreLevelRun({ ...baseInput, mailCaught: hitRunner.mailCaught });
  const missScore = scoreLevelRun({ ...baseInput, mailCaught: 0 });
  assert.equal(hitScore.mailBonusPounds, 25); assert.equal(hitScore.mailBonusRep, 10);
  assert.equal(hitScore.poundsAwarded, (missScore.poundsAwarded ?? 0) + 25);
  assert.equal(missScore.discipline, 15);

  const missRunner = new LevelRunner(GLENMORE_STOPPER, route);
  const missPhys = new SteamPhysics(3240).state;
  missPhys.distanceDrivenM = 1600; missPhys.speedMs = 22.0; missPhys.absSpeedMPH = 49.2;
  missRunner.step(0.1, missPhys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  missPhys.s = 3255; missRunner.step(0.1, missPhys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  assert.equal(missRunner.mailCaught, 0);

  const salPhys = new SteamPhysics(route.viaducts[0].sStart - 100).state;
  salPhys.distanceDrivenM = 2000; salPhys.absSpeedMPH = 25;
  hitRunner.step(0.1, salPhys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: true });
  hitRunner.step(0.1, salPhys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: true });
  assert.equal(hitRunner.saluteCount, 1); assert.equal(saluted.length, 1);
  assert.equal(scoreLevelRun({ ...baseInput, saluteCount: hitRunner.saluteCount }).repDelta, (missScore.repDelta ?? 0) + 5);
});

test('pbTraces save sanitization, 5 s trace recording, and PB ghost delta interpolation', () => {
  const legacy = sanitizeCareerSave({ version: 2, pounds: 240, bestScores: { glenmore_stopper: 88 } });
  assert.equal(legacy.pounds, 240);
  assert.deepEqual(legacy.pbTraces, {});
  const dirty = sanitizeCareerSave({ version: 2, pbTraces: { good: [0, 45.26, Number.NaN, -12, 95.8], too_short: [10], huge: Array.from({ length: 200 }, (_, i) => i * 20), bad_type: 'nope' } });
  assert.deepEqual(dirty.pbTraces.good, [0, 45.3, 95.8]);
  assert.equal(dirty.pbTraces.too_short, undefined);
  assert.equal(dirty.pbTraces.huge.length, 150);
  assert.equal(dirty.pbTraces.bad_type, undefined);

  const trace = [0, 100, 250, 450];
  const ahead = evaluatePbGhostPace(trace, 7.5, 250);
  assert.ok(ahead.pbDeltaSec !== null && Math.abs(ahead.pbDeltaSec + 2.5) < 0.01);
  assert.ok(ahead.pbGhostDistAheadM !== null && Math.abs(ahead.pbGhostDistAheadM + 75) < 0.01);
  const behind = evaluatePbGhostPace(trace, 10.0, 175);
  assert.ok(behind.pbDeltaSec !== null && Math.abs(behind.pbDeltaSec - 2.5) < 0.01);
  assert.ok(behind.pbGhostDistAheadM !== null && Math.abs(behind.pbGhostDistAheadM - 75) < 0.01);

  const runner = new LevelRunner(GLENMORE_STOPPER, buildRoute(), [], { pbTrace: trace });
  const phys = new SteamPhysics(runner.startS).state;
  phys.distanceDrivenM = 120; phys.absSpeedMPH = 20; phys.speedMs = 8.9;
  let lastSnap = runner.step(0, phys, noopCb);
  for (let i = 0; i < 12; i++) { phys.s = runner.startS + (i + 1) * 10; lastSnap = runner.step(1.0, phys, noopCb); }
  assert.ok(runner.getProgressTrace().length >= 3 && PB_TRACE_STEP_SEC === 5);
  assert.ok(lastSnap.pbDeltaSec !== null && lastSnap.pbGhostDistAheadM !== null);
});

test('Modern Core automates cutoff/damper while keeping real wheelslip, finite coal/water, Set Back cap, and Shift+W Redline', () => {
  const dampSteep = { ...makeLevelSample(), biome: 'loch_shore' as const, grade: 0.02 };
  const easy = new SteamPhysics(1640);
  const core = new SteamPhysics(1640);
  for (let i = 0; i < 30; i++) {
    easy.step(DT, makeEasyInput(1.0), dampSteep, 20_000, 0.2, 0);
    core.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 1.0 }), dampSteep, 20_000, 0.2, 0);
  }
  assert.equal(easy.state.slipActive, false);
  assert.equal(core.state.slipActive, true);

  const cruise = new SteamPhysics(0);
  cruise.state.speedMs = 0; cruise.state.boilerPSI = 155;
  cruise.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 0.5, reverser: 0.1, damper: 0.1 }), makeLevelSample(), 20_000);
  const lowSpeedCut = cruise.state.effReverser;
  assert.ok(cruise.state.effDamper >= 0.8);
  cruise.state.speedMs = 20; cruise.state.boilerPSI = 192;
  cruise.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 0.5, reverser: 0.75, damper: 1.0 }), makeLevelSample(), 20_000);
  assert.ok(cruise.state.effReverser < lowSpeedCut - 0.25 && cruise.state.effDamper <= 0.3);

  const drain = new SteamPhysics(0);
  drain.state.coalBed = 20; drain.state.waterLevel = 20;
  for (let i = 0; i < 60; i++) drain.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 0.6 }), makeLevelSample(), 20_000);
  assert.ok(drain.state.coalBed < 20 && drain.state.waterLevel < 20);

  const rev = new SteamPhysics(1640);
  for (let i = 0; i < 60 * 18; i++) rev.step(DT, makeInput({ mode: 'driver', modernCore: true, setBack: true, regulator: 1.0 }), makeLevelSample(), 20_000);
  assert.ok(rev.state.speedMs < -2 && rev.state.absSpeedMPH <= 10.05);

  withFakeWindow(({ dispatch }) => {
    const controls = new TrainControls({ onShovelCoal: () => {} });
    try {
      controls.regulator = 0; controls.brakeCmd = 0;
      dispatch('keydown', { code: 'KeyS', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
      assert.equal(controls.update(0.2, 0).setBack, false);
      assert.equal(controls.update(0.25, 0).setBack, true);
      assert.ok(controls.update(0.2, 1.5).regulator > 0.05);
      dispatch('keyup', { code: 'KeyS' });
      const released = controls.update(0.05, 1.5);
      assert.equal(released.setBack, false);
      assert.equal(released.regulator, 0);

      controls.regulator = 1.0;
      dispatch('keydown', { code: 'ShiftLeft', repeat: false, shiftKey: true, target: null, preventDefault: () => {} });
      dispatch('keydown', { code: 'KeyW', repeat: false, shiftKey: true, target: null, preventDefault: () => {} });
      assert.equal(controls.update(0.05, 50).overdrive, true);
      dispatch('keyup', { code: 'ShiftLeft' });
      dispatch('keyup', { code: 'KeyW' });
    } finally {
      controls.dispose();
    }
  });
});

test('PauseMenu open/close/toggle idempotency, pause sync, callbacks, and clean dispose()', () => {
  class MockClassList {
    private set = new Set<string>();
    add(c: string) { this.set.add(c); }
    remove(c: string) { this.set.delete(c); }
    contains(c: string) { return this.set.has(c); }
    toggle(c: string, force?: boolean) { const next = force === undefined ? !this.set.has(c) : force; if (next) this.set.add(c); else this.set.delete(c); return next; }
  }
  class MockEl {
    public id = ''; public innerHTML = ''; public textContent = ''; public classList = new MockClassList();
    public children: MockEl[] = []; public removed = false;
    public listeners = new Map<string, Array<(e: { target: unknown }) => void>>();
    public queryMap = new Map<string, MockEl>();
    set className(v: string) { this.classList = new MockClassList(); for (const tok of v.split(/\s+/).filter(Boolean)) this.classList.add(tok); }
    appendChild(child: MockEl) { this.children.push(child); }
    remove() { this.removed = true; }
    addEventListener(type: string, fn: (e: { target: unknown }) => void) { const arr = this.listeners.get(type) ?? []; arr.push(fn); this.listeners.set(type, arr); }
    click() { for (const fn of this.listeners.get('click') ?? []) fn({ target: this }); }
    querySelector(sel: string) { if (!this.queryMap.has(sel)) this.queryMap.set(sel, new MockEl()); return this.queryMap.get(sel)!; }
  }

  const prevDoc = (globalThis as Record<string, unknown>).document;
  const created: MockEl[] = [];
  (globalThis as Record<string, unknown>).document = { createElement: () => { const el = new MockEl(); created.push(el); return el; } };
  try {
    const pauseEvents: boolean[] = [];
    const actions: string[] = [];
    const pm = new PauseMenu(new MockEl() as unknown as HTMLElement, {
      onResume: () => actions.push('resume'), onRestart: () => actions.push('restart'),
      onOpenLogbook: () => actions.push('logbook'), onOpenDepot: () => actions.push('depot'),
      onOpenMap: () => actions.push('map'), onOpenPhoto: () => actions.push('photo'),
      onOpenSettings: () => actions.push('settings'), onTogglePause: (paused) => pauseEvents.push(paused),
    });
    const root = created[0];
    assert.equal(pm.isOpen, false); assert.equal(root.classList.contains('hidden'), true);
    pm.setContext({ legTitle: 'The Glenmore Stopper', pounds: 250, proSteam: true });
    assert.match(root.querySelector('#pm-subtitle')!.textContent, /The Glenmore Stopper • £250 • Pro Steam/);
    assert.equal(root.querySelector('#pm-mode-badge')!.textContent, 'Pro Steam');
    pm.setOpen(false); assert.deepEqual(pauseEvents, []);
    pm.toggle(); assert.equal(pm.isOpen, true); assert.equal(root.classList.contains('hidden'), false); assert.deepEqual(pauseEvents, [true]);
    pm.setOpen(true); assert.deepEqual(pauseEvents, [true]);
    root.querySelector('#pm-depot')!.click(); assert.deepEqual(actions, ['depot']); assert.equal(pm.isOpen, false); assert.deepEqual(pauseEvents, [true, false]);
    pm.setOpen(true); root.querySelector('#pm-restart')!.click(); assert.deepEqual(actions, ['depot', 'restart']); assert.equal(pm.isOpen, false);
    pm.setOpen(true); pm.dispose(); assert.equal(pm.isOpen, false); assert.equal(root.removed, true);
  } finally {
    if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document; else (globalThis as Record<string, unknown>).document = prevDoc;
  }
});

test('InputBinder Escape closes modals even from focused input, ignores repeat, and cleans up', () => {
  withFakeWindow(({ dispatch }) => {
    const noop = () => {};
    let closeCalls = 0; let prevented = 0;
    const binder = new InputBinder({
      canvas: { addEventListener: noop, removeEventListener: noop } as unknown as HTMLCanvasElement,
      camera: {} as never, renderer: {} as never,
      cameraRig: { mode: 'cab', heldDroneKeys: new Set<string>(), toggleCabLeanOut: () => false } as never,
      hitTestCab: () => null, applyCabDrag: noop, getPhysicsState: () => ({} as never),
      onUnlockAudio: noop, onSetCameraMode: noop, onTogglePhoto: noop, onToggleLogbook: noop,
      onToggleDepot: noop, onToggleMap: noop, onCloseModals: () => { closeCalls += 1; },
      onCabQuickTap: noop, onCabWhistleRelease: noop, onHoverTip: noop,
    });
    try {
      dispatch('keydown', { code: 'Escape', key: 'Escape', repeat: false, target: null, preventDefault: () => { prevented += 1; } });
      assert.equal(closeCalls, 1); assert.equal(prevented, 1);
      dispatch('keydown', { code: 'Escape', key: 'Escape', repeat: true, target: null, preventDefault: () => { prevented += 1; } });
      assert.equal(closeCalls, 1);
      dispatch('keydown', { code: 'Escape', key: 'Escape', repeat: false, target: new (globalThis as { HTMLInputElement: new () => object }).HTMLInputElement(), preventDefault: () => { prevented += 1; } });
      assert.equal(closeCalls, 2);
      dispatch('keydown', { code: '', key: 'Escape', repeat: false, target: null, preventDefault: () => { prevented += 1; } });
      assert.equal(closeCalls, 3); assert.equal(prevented, 3);
    } finally {
      binder.dispose();
    }
  });
});

test('CallumFireman avoids cutoff/reverser language when proSteam is false while warning on slip, water, air, and red signals', () => {
  const mkCtrl = () => ({ injector: false, damper: 0.5 } as unknown as TrainControls);
  const runLine = (setup: (p: SteamPhysics) => void, gradePct: number, sig: 'red' | null, sigDistM: number, proSteam: boolean): string[] => {
    const c = new CallumFireman(); c.mode = 'advisory';
    const p = new SteamPhysics(0); setup(p);
    const spoken: string[] = [];
    c.update(0.1, p, mkCtrl(), gradePct, sig, sigDistM, { onSpeak: (t) => spoken.push(t), onShovel: () => {} }, proSteam);
    return spoken;
  };
  const climbModern = runLine((p) => { p.state.boilerPSI = 140; }, 2.6, null, 9999, false);
  assert.equal(climbModern.length, 1); assert.ok(!/notch back|cutoff|reverser/i.test(climbModern[0])); assert.match(climbModern[0], /\[F\]/);
  assert.match(runLine((p) => { p.state.boilerPSI = 140; }, 2.6, null, 9999, true)[0], /notch back/i);
  const slip = runLine((p) => { p.state.slipActive = true; }, 0, null, 9999, false);
  assert.match(slip[0], /\[X\]/); assert.ok(!/notch back|cutoff|reverser/i.test(slip[0]));
  assert.match(runLine((p) => { p.state.lowWaterWarn = true; }, 0, null, 9999, false)[0], /\[I\]/);
  assert.match(runLine((p) => { p.state.lowAirWarn = true; }, 0, null, 9999, false)[0], /reservoir/i);
  assert.match(runLine((p) => { p.state.absSpeedMPH = 24; }, 0, 'red', 140, false)[0], /Board's against us/i);
});

test('shouldShowCutoffTip gates strictly on proSteam, unseen status, speed, and reverser', () => {
  assert.equal(shouldShowCutoffTip({ proSteam: false, absSpeedMPH: 30, effReverser: 0.65, alreadySeen: false }), false);
  assert.equal(shouldShowCutoffTip({ proSteam: true, absSpeedMPH: 30, effReverser: 0.65, alreadySeen: true }), false);
  assert.equal(shouldShowCutoffTip({ proSteam: true, absSpeedMPH: 15, effReverser: 0.65, alreadySeen: false }), false);
  assert.equal(shouldShowCutoffTip({ proSteam: true, absSpeedMPH: 30, effReverser: 0.40, alreadySeen: false }), false);
  assert.equal(shouldShowCutoffTip({ proSteam: true, absSpeedMPH: 28, effReverser: 0.62, alreadySeen: false }), true);
});

test('EventBus handles typed on/off/unsub/emit/clear and unsubscribing mid-emit safely', () => {
  const bus = new EventBus<GameEvents>();
  const seen: string[] = [];
  let unsubA = () => {};
  unsubA = bus.on('ui:toast', ({ text }) => {
    seen.push(`A:${text}`);
    unsubA();
  });
  const listenerB = ({ text }: GameEvents['ui:toast']) => { seen.push(`B:${text}`); };
  bus.on('ui:toast', listenerB);

  bus.emit('ui:toast', { text: 'first', kind: 'info' });
  bus.emit('ui:toast', { text: 'second', kind: 'good' });
  assert.deepEqual(seen, ['A:first', 'B:first', 'B:second']);

  bus.off('ui:toast', listenerB);
  bus.emit('ui:toast', { text: 'third', kind: 'warn' });
  assert.deepEqual(seen, ['A:first', 'B:first', 'B:second']);

  bus.on('audio:unlock', () => { seen.push('unlock'); });
  bus.clear();
  bus.emit('audio:unlock');
  assert.deepEqual(seen, ['A:first', 'B:first', 'B:second']);
});

test('detectSignalCrossing catches forward and wrap-seam crossings while ignoring reverse and out-of-window jumps', () => {
  const total = 20_000;
  assert.equal(detectSignalCrossing(990, 1005, 1000, total, 10), true);
  assert.equal(detectSignalCrossing(19_995, 4, 2, total, 12), true);
  assert.equal(detectSignalCrossing(19_990, 2, 19_998, total, 12), true);
  assert.equal(detectSignalCrossing(1005, 995, 1000, total, -3), false);
  assert.equal(detectSignalCrossing(1005, 995, 1000, total, 10), false);
  assert.equal(detectSignalCrossing(800, 1005, 1000, total, 10), false);
  assert.equal(detectSignalCrossing(990, 1000, 1000, total, 0.2), false);
});

test('TrainControls defaults to modern, purges legacy mode key, and cycles schemes via Gamepad Y', () => {
  const storage = makeMockStorage();
  storage.setItem('highland_steam_1936_mode_v1', 'easy');
  const gp = makeGamepad();
  let cycles = 0;
  const schemeChanges: string[] = [];

  withFakeWindow(() => {
    const controls = new TrainControls({
      onShovelCoal: () => {},
      onSchemeChange: (scheme) => schemeChanges.push(scheme),
      onSchemeCycle: () => { cycles++; },
    });
    try {
      assert.equal(controls.controlScheme, 'modern');
      assert.equal(storage.getItem('highland_steam_1936_mode_v1'), null);

      gp.buttons[3].pressed = true;
      controls.update(0.05, 0);
      controls.update(0.05, 0);
      assert.equal(cycles, 1);

      controls.setControlScheme('pro');
      assert.equal(controls.controlScheme, 'pro');
      assert.deepEqual(schemeChanges, ['pro']);
      controls.toggleControlScheme();
      assert.equal(controls.controlScheme, 'modern');
      assert.deepEqual(schemeChanges, ['pro', 'modern']);
    } finally {
      controls.dispose();
    }
  }, { navigator: { getGamepads: () => [gp] } as unknown as Navigator, localStorage: storage });
});
