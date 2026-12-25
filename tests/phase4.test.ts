import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { GLENMORE_STOPPER } from '../src/game/levels/glenmoreStopper';
import { LevelRunner } from '../src/game/runner';
import {
  ComfortTracker,
  resolveMedal,
  sampleGradientAhead,
  scoreLevelRun,
} from '../src/game/scoring';

const DT = 1 / 60;

interface AutopilotSummary {
  total: number;
  medal: string;
  elapsedSec: number;
  stopOffsetM: number;
  comfortPct: number;
  discipline: number;
  shovelsUsed: number;
  overfireCount: number;
  overspeedSec: number;
  callumTip: string;
  failed: boolean;
}

function runGlenmoreAutopilot(): AutopilotSummary {
  const route = buildRoute();
  const runner = new LevelRunner(GLENMORE_STOPPER, route, []);
  const physics = new SteamPhysics(runner.startS, { massTons: GLENMORE_STOPPER.massTons });
  physics.resetForLevelStart(runner.startS);

  const cb = {
    onCallumSay: () => {},
    onPromptSeen: () => {},
    onFinish: () => {},
  };

  let regulator = 0;
  let reverser = 0.55;
  let brakeCmd = 0;
  let deerWhistled = false;

  const maxSteps = 420 * 60;
  for (let i = 0; i < maxSteps && !runner.finished; i++) {
    const st = physics.state;
    const distLeft = runner.endS - st.s;
    const viaductStart = route.viaducts[0].sStart;
    const distToViaduct = viaductStart - st.s;

    // Whistle for the Red Deer ahead of the bank
    const whistle = st.s >= 2320 && st.s <= 2490;
    if (whistle && !deerWhistled) {
      deerWhistled = true;
      runner.recordDeerCleared();
    }

    // Target speed profile following the fixed limits and a smooth stopping curve
    let targetMPH = runner.getSpeedLimitMPH(st.s) - 0.8;

    // Anticipate the 35 MPH viaduct restriction cleanly
    if (distToViaduct > -40 && distToViaduct < 280) {
      targetMPH = Math.min(targetMPH, 34 + Math.max(0, distToViaduct - 90) * 0.10);
    }

    // Standard braking profile starting near the 400 m braking board into Glenmore Bridge
    if (distLeft <= 460) {
      if (distLeft > 220) {
        targetMPH = Math.min(targetMPH, 22 + (distLeft - 220) * 0.08);
      } else if (distLeft > 100) {
        targetMPH = Math.min(targetMPH, 12 + (distLeft - 100) * 0.083);
      } else if (distLeft > 25) {
        targetMPH = Math.min(targetMPH, 4.5 + (distLeft - 25) * 0.10);
      } else if (distLeft > 5) {
        targetMPH = Math.max(1.5, distLeft * 0.19);
      } else {
        targetMPH = 0;
      }
    }

    const speedErr = targetMPH - st.absSpeedMPH;

    // Gentle notch-up regulator & gradual cutoff notching for comfort
    const desiredReg =
      distLeft <= 8 || targetMPH <= 0.05
        ? 0
        : speedErr > 0.3
          ? Math.min(st.absSpeedMPH < 6 ? 0.42 : 0.92, Math.max(0.20, speedErr * 0.11))
          : speedErr > -0.6
            ? 0.08
            : 0;

    const desiredBrake =
      distLeft <= 5.5
        ? 0.32
        : distLeft <= 25 && st.absSpeedMPH > Math.max(0.5, distLeft * 0.22)
          ? 0.26
          : targetMPH <= 0.05
            ? 0.34
            : speedErr < -0.6
              ? Math.min(0.65, Math.max(0.06, (-speedErr - 0.3) * 0.08))
              : 0;

    // Smoothly slew levers to keep passenger comfort (jerk) high
    const slewReg = 0.65 * DT;
    const slewBrake = st.absSpeedMPH < 6 ? 0.42 * DT : 0.60 * DT;
    if (regulator < desiredReg) regulator = Math.min(desiredReg, regulator + slewReg);
    else regulator = Math.max(desiredReg, regulator - slewReg * 1.6);

    if (brakeCmd < desiredBrake) brakeCmd = Math.min(desiredBrake, brakeCmd + slewBrake);
    else brakeCmd = Math.max(desiredBrake, brakeCmd - slewBrake * 1.8);

    reverser = st.absSpeedMPH < 14 ? 0.62 : st.absSpeedMPH < 28 ? 0.48 : 0.36;

    // Well-timed firing: wait until bed drops below 70% and >= 7 s since last shovel (zero overfiring)
    if (st.coalBed < 70 && st.timeSinceShovelSec >= 7 && distLeft > 120) {
      physics.shovelCoal(18);
    }

    const damper = st.boilerPSI < 170 ? 0.85 : st.boilerPSI > 192 ? 0.28 : 0.58;
    const injector = st.waterLevel < 66 || (st.boilerPSI > 193 && st.waterLevel < 88);

    const input: PhysicsInput = {
      mode: 'driver',
      easyLever: 0,
      regulator,
      reverser,
      brakeCmd,
      damper,
      injector,
      sanders: st.slipActive,
      emergencyBrake: false,
      whistle,
    };

    physics.step(DT, input, route.sampleAtS(st.s), route.totalLength, 0.2, 0);
    runner.step(DT, physics.state, cb);
  }

  assert.ok(runner.result, 'Autopilot did not finish within 420 s');
  return {
    total: runner.result.total,
    medal: runner.result.medal,
    elapsedSec: runner.result.elapsedSec,
    stopOffsetM: runner.result.stopOffsetM,
    comfortPct: runner.result.comfortPct,
    discipline: runner.result.discipline,
    shovelsUsed: runner.result.shovelsUsed,
    overfireCount: runner.result.overfireCount,
    overspeedSec: runner.result.overspeedSec,
    callumTip: runner.result.callumTip,
    failed: runner.result.failed,
  };
}

test('Driver-mode autopilot completes The Glenmore Stopper with Silver or better and <=14 shovels', () => {
  const res = runGlenmoreAutopilot();
  console.log('[phase4 autopilot]', JSON.stringify(res));
  assert.equal(res.failed, false, `Expected completion, got fail`);
  assert.ok(
    res.total >= 75,
    `Expected Silver or Gold (>= 75), got ${res.total} (${res.medal}) — off=${res.stopOffsetM.toFixed(1)}m t=${res.elapsedSec.toFixed(1)}s comfort=${res.comfortPct}% disc=${res.discipline}/15`,
  );
  assert.ok(res.medal === 'silver' || res.medal === 'gold', `Expected silver/gold, got ${res.medal}`);
  assert.ok(res.shovelsUsed <= 14, `Expected <= 14 shovels, got ${res.shovelsUsed}`);
  assert.equal(res.overfireCount, 0, `Expected zero overfiring from timed autopilot, got ${res.overfireCount}`);
  assert.ok(res.elapsedSec >= 250 && res.elapsedSec <= 330, `Expected ~4:45–5:15, got ${res.elapsedSec.toFixed(1)} s`);
});

test('Full-power overshoot run fails The Glenmore Stopper', () => {
  const route = buildRoute();
  const runner = new LevelRunner(GLENMORE_STOPPER, route, []);
  const physics = new SteamPhysics(runner.startS, { massTons: GLENMORE_STOPPER.massTons });
  physics.resetForLevelStart(runner.startS);

  const cb = { onCallumSay: () => {}, onPromptSeen: () => {}, onFinish: () => {} };
  const input: PhysicsInput = {
    mode: 'easy',
    easyLever: 1.0,
    regulator: 1,
    reverser: 0.6,
    brakeCmd: 0,
    damper: 0.8,
    injector: false,
    sanders: false,
    emergencyBrake: false,
    whistle: false,
  };

  for (let i = 0; i < 360 * 60 && !runner.finished; i++) {
    physics.step(DT, input, route.sampleAtS(physics.state.s), route.totalLength, 0.2, 0);
    runner.step(DT, physics.state, cb);
  }

  assert.ok(runner.finished && runner.result, 'Expected overshoot run to terminate');
  assert.equal(runner.result.failed, true);
  assert.equal(runner.result.total, 0);
  assert.equal(runner.result.medal, 'none');
});

test('Repeatable Retry restores clean deterministic state and identical replay score', () => {
  const route = buildRoute();
  const runner = new LevelRunner(GLENMORE_STOPPER, route, []);
  const physics = new SteamPhysics(runner.startS, { massTons: GLENMORE_STOPPER.massTons });
  const cb = { onCallumSay: () => {}, onPromptSeen: () => {}, onFinish: () => {} };

  for (let attempt = 0; attempt < 3; attempt++) {
    runner.reset();
    physics.resetForLevelStart(runner.startS);

    assert.equal(runner.elapsedSec, 0);
    assert.equal(runner.comfort.scorePct, 100);
    assert.equal(physics.state.shovelCount, 0);
    assert.equal(physics.state.overfireCount, 0);
    assert.equal(physics.state.boilerPSI, 185);
    assert.equal(physics.state.s, runner.startS);

    // Dirty the state partially
    for (let i = 0; i < 60 * 20; i++) {
      physics.step(
        DT,
        {
          mode: 'easy',
          easyLever: 0.8,
          regulator: 0.8,
          reverser: 0.5,
          brakeCmd: 0,
          damper: 0.7,
          injector: false,
          sanders: false,
          emergencyBrake: false,
          whistle: false,
        },
        route.sampleAtS(physics.state.s),
        route.totalLength,
        0.2,
        0,
      );
      runner.step(DT, physics.state, cb);
    }
    physics.shovelCoal(18);
    assert.ok(runner.elapsedSec > 10);
    assert.ok(physics.state.shovelCount >= 1);
  }

  // Final reset matches fresh autopilot replay exactly
  const first = runGlenmoreAutopilot();
  const second = runGlenmoreAutopilot();
  assert.equal(first.total, second.total);
  assert.equal(first.medal, second.medal);
  assert.equal(first.shovelsUsed, second.shovelsUsed);
});

test('Scoring rubric matches stop accuracy, punctuality, medals, and weakest-category tip', () => {
  const base = {
    level: GLENMORE_STOPPER,
    failed: false,
    stopOffsetM: 1.5,
    elapsedSec: 300,
    comfortPct: 100,
    overspeedSec: 0,
    spadCount: 0,
    deerHit: false,
    shovelsUsed: 10,
    overfireCount: 0,
  };

  // Stop accuracy bounds & midpoint
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: 2 }).stopAccuracy, 40);
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: -2 }).stopAccuracy, 40);
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: 25 }).stopAccuracy, 0);
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: -25 }).stopAccuracy, 0);
  assert.equal(scoreLevelRun({ ...base, stopOffsetM: 13.5 }).stopAccuracy, 20);

  // Punctuality bounds (both early and late count)
  assert.equal(scoreLevelRun({ ...base, elapsedSec: 285 }).punctuality, 20);
  assert.equal(scoreLevelRun({ ...base, elapsedSec: 315 }).punctuality, 20);
  assert.equal(scoreLevelRun({ ...base, elapsedSec: 210 }).punctuality, 0);
  assert.equal(scoreLevelRun({ ...base, elapsedSec: 390 }).punctuality, 0);

  // Medal thresholds
  assert.equal(resolveMedal(59, GLENMORE_STOPPER.medals, false), 'none');
  assert.equal(resolveMedal(60, GLENMORE_STOPPER.medals, false), 'bronze');
  assert.equal(resolveMedal(75, GLENMORE_STOPPER.medals, false), 'silver');
  assert.equal(resolveMedal(90, GLENMORE_STOPPER.medals, false), 'gold');
  assert.equal(resolveMedal(95, GLENMORE_STOPPER.medals, true), 'none');

  // Weakest-category tip targeting
  const comfortWeak = scoreLevelRun({ ...base, comfortPct: 20 });
  assert.equal(comfortWeak.weakestCategory, 'comfort');
  assert.match(comfortWeak.callumTip, /brake|teacup|feather/i);

  const lateWeak = scoreLevelRun({ ...base, elapsedSec: 390 });
  assert.equal(lateWeak.weakestCategory, 'punctuality');
  assert.match(lateWeak.callumTip, /behind/i);

  const shortWeak = scoreLevelRun({ ...base, stopOffsetM: 24 });
  assert.equal(shortWeak.weakestCategory, 'stopAccuracy');
  assert.match(shortWeak.callumTip, /short/i);

  const discWeak = scoreLevelRun({ ...base, spadCount: 1, deerHit: true });
  assert.equal(discWeak.weakestCategory, 'discipline');
  assert.match(discWeak.callumTip, /danger board/i);
});

test('ComfortTracker rewards easing brake off before stopping over slamming full brake', () => {
  const smooth = new ComfortTracker();
  const slam = new ComfortTracker();

  // Gradual feather-off: decel gently eases from -0.38 to -0.10 m/s^2 as speed drops
  let vSmooth = 8.0;
  for (let i = 0; i < 60 * 14 && vSmooth > 0; i++) {
    const accel = vSmooth > 3.5 ? -0.38 : -0.12 - (vSmooth / 3.5) * 0.22;
    vSmooth = Math.max(0, vSmooth + accel * DT);
    smooth.step(DT, accel, vSmooth * 2.23694);
  }

  // Hard slam: sudden jump to -1.15 m/s^2 and held straight to 0
  let vSlam = 8.0;
  for (let i = 0; i < 60 * 14 && vSlam > 0; i++) {
    const accel = -1.15;
    vSlam = Math.max(0, vSlam + accel * DT);
    slam.step(DT, accel, vSlam * 2.23694);
  }

  assert.ok(
    smooth.scorePct > slam.scorePct + 10,
    `Expected smooth easing (${smooth.scorePct.toFixed(1)}%) >> hard slam (${slam.scorePct.toFixed(1)}%)`,
  );
});

test('Overfiring cools the bright fire more than well-timed firing and increments overfireCount', () => {
  const route = buildRoute();
  const timed = new SteamPhysics(1640, { massTons: 300 });
  const over = new SteamPhysics(1640, { massTons: 300 });
  timed.resetForLevelStart(1640);
  over.resetForLevelStart(1640);

  // Drop coal bed slightly so timed shovel is valid (< 82%) and wait >= 6 s
  timed.state.coalBed = 68;
  timed.state.timeSinceShovelSec = 10;
  const timedStartTemp = timed.state.fireboxTempF;
  const timedFlag = timed.shovelCoal(18);

  // Overfire by shoveling with a full bed (>= 82%)
  over.state.coalBed = 88;
  over.state.timeSinceShovelSec = 10;
  const overStartTemp = over.state.fireboxTempF;
  const overFlag = over.shovelCoal(18);

  assert.equal(timedFlag, false);
  assert.equal(overFlag, true);
  assert.equal(timed.state.overfireCount, 0);
  assert.equal(over.state.overfireCount, 1);
  assert.ok(
    overStartTemp - over.state.fireboxTempF > timedStartTemp - timed.state.fireboxTempF + 25,
    `Expected overfire drop (${overStartTemp - over.state.fireboxTempF}°F) >> timed drop (${timedStartTemp - timed.state.fireboxTempF}°F)`,
  );

  // Rapid second shovel within 6 s also triggers overfiring even on a lower bed
  over.state.coalBed = 60;
  over.state.timeSinceShovelSec = 2;
  assert.equal(over.shovelCoal(18), true);
  assert.equal(over.state.overfireCount, 2);

  // Sanity step so unused route import isn't flagged and penalty decays smoothly
  over.step(DT, {
    mode: 'driver', easyLever: 0, regulator: 0, reverser: 0.5, brakeCmd: 0,
    damper: 0.5, injector: false, sanders: false, emergencyBrake: false, whistle: false,
  }, route.sampleAtS(1640), route.totalLength, 0, 0);
  assert.ok(over.state.overfirePenaltySec < 8.0);
});

test('sampleGradientAhead returns 15 samples matching route.sampleAtS over 1500 m', () => {
  const route = buildRoute();
  const startS = route.stations.find((s) => s.id === 'braehead')!.s;
  const endS = route.stations.find((s) => s.id === 'glenmore_bridge')!.s;
  const strip = sampleGradientAhead(route, startS, endS, 1500, 15);

  assert.equal(strip.length, 15);
  for (let i = 0; i < strip.length; i++) {
    const expectedS = startS + i * 100;
    const smp = route.sampleAtS(expectedS);
    assert.equal(strip[i].distM, i * 100);
    assert.ok(Math.abs(strip[i].gradePct - smp.grade * 100) < 1e-6);
    assert.equal(strip[i].onBridge, smp.onBridge);
  }

  // Stop marker lights up near the destination
  const approachStrip = sampleGradientAhead(route, endS - 500, endS, 1500, 15);
  assert.ok(approachStrip.some((b) => b.isStop), 'Expected isStop marker near Glenmore Bridge');
});
