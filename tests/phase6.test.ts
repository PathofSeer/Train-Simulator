import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import { computeSignedStationOffset } from '../src/world/operationsLogic';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { FULL_LEVEL_CATALOG } from '../src/game/levels/index';
import type { LevelDef } from '../src/game/levelTypes';
import { LevelRunner } from '../src/game/runner';
import { computeLevelRewards, scoreLevelRun } from '../src/game/scoring';
import { CAREER_RUNS, UPGRADE_CATALOG } from '../src/career/runs';
import { HighlandMoments, type MomentId } from '../src/career/moments';

const DT = 1 / 60;

function runLevelAutopilot(level: LevelDef) {
  const route = buildRoute();
  const runner = new LevelRunner(level, route, []);
  const physics = new SteamPhysics(runner.startS, { massTons: level.massTons });
  physics.resetForLevelStart(runner.startS);

  const cb = { onCallumSay: () => {}, onPromptSeen: () => {}, onFinish: () => {} };
  const railWet = level.weather === 'rain' ? 0.65 : level.weather === 'mist' ? 0.2 : 0;
  const snowCov = level.weather === 'snow' ? 0.55 : 0;

  let regulator = 0;
  let reverser = 0.58;
  let brakeCmd = 0;
  let deerWhistled = false;

  const maxSteps = 600 * 60;
  for (let i = 0; i < maxSteps && !runner.finished; i++) {
    const st = physics.state;
    const distLeft = computeSignedStationOffset(st.s, runner.endS, route.totalLength);
    const localLimit = runner.getSpeedLimitMPH(st.s);
    const lookLimit = Math.min(
      localLimit,
      runner.getSpeedLimitMPH((st.s + 140) % route.totalLength),
      runner.getSpeedLimitMPH((st.s + 260) % route.totalLength),
    );

    // Whistle for deer when present
    const deerEvt = level.events.find((e) => e.id === 'deer');
    const whistle = Boolean(deerEvt && st.s >= deerEvt.s - 150 && st.s <= deerEvt.s + 10);
    if (whistle && !deerWhistled) {
      deerWhistled = true;
      runner.recordDeerCleared();
    }

    let targetMPH = lookLimit - 1.2;

    // Respect approach-controlled red signals (slow < 20 MPH within approach distance so they clear to yellow)
    for (const sig of runner.signals) {
      if (sig.aspect === 'red' && sig.approachClearBelowMPH !== undefined) {
        const dSig = computeSignedStationOffset(st.s, sig.s, route.totalLength);
        if (dSig > 0 && dSig < (sig.approachClearDistM ?? 420) + 180) {
          targetMPH = Math.min(targetMPH, Math.max(10, sig.approachClearBelowMPH - 2.5));
        }
      }
    }

    if (distLeft <= 460 && distLeft > -10) {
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
    const desiredReg =
      distLeft <= 8 || targetMPH <= 0.05
        ? 0
        : speedErr > 0.3
          ? Math.min(st.absSpeedMPH < 6 ? 0.44 : 0.96, Math.max(0.22, speedErr * 0.12))
          : speedErr > -0.6
            ? 0.08
            : 0;

    const desiredBrake =
      distLeft <= 5.5
        ? 0.34
        : distLeft <= 25 && st.absSpeedMPH > Math.max(0.5, distLeft * 0.22)
          ? 0.26
          : targetMPH <= 0.05
            ? 0.36
            : speedErr < -0.6
              ? Math.min(0.68, Math.max(0.06, (-speedErr - 0.3) * 0.085))
              : 0;

    const slewReg = 0.65 * DT;
    const slewBrake = st.absSpeedMPH < 6 ? 0.42 * DT : 0.60 * DT;
    if (regulator < desiredReg) regulator = Math.min(desiredReg, regulator + slewReg);
    else regulator = Math.max(desiredReg, regulator - slewReg * 1.6);

    if (brakeCmd < desiredBrake) brakeCmd = Math.min(desiredBrake, brakeCmd + slewBrake);
    else brakeCmd = Math.max(desiredBrake, brakeCmd - slewBrake * 1.8);

    reverser = st.absSpeedMPH < 14 ? 0.64 : st.absSpeedMPH < 28 ? 0.50 : 0.38;

    if (st.coalBed < 70 && st.timeSinceShovelSec >= 7 && distLeft > 120) {
      physics.shovelCoal(18);
    }

    const damper = st.boilerPSI < 172 ? 0.88 : st.boilerPSI > 192 ? 0.28 : 0.58;
    const injector = st.waterLevel < 64 || (st.boilerPSI > 193 && st.waterLevel < 88);

    const input: PhysicsInput = {
      mode: 'driver',
      easyLever: 0,
      regulator,
      reverser,
      brakeCmd,
      damper,
      injector,
      sanders: st.slipActive || (railWet > 0.4 && st.absSpeedMPH < 12) || (snowCov > 0.3 && st.absSpeedMPH < 16),
      emergencyBrake: false,
      whistle,
    };

    physics.step(DT, input, route.sampleAtS(st.s), route.totalLength, railWet, snowCov);
    runner.step(DT, physics.state, cb);
  }

  assert.ok(runner.result, `Autopilot did not finish ${level.id} within 600 s`);
  return runner.result;
}

test('Cairn Moor Halt splits the 10 km Glenmore-Pinecrest gap into two <= 6 km legs', () => {
  const route = buildRoute();
  const glen = route.stations.find((s) => s.id === 'glenmore_bridge')!;
  const cairn = route.stations.find((s) => s.id === 'cairn_moor')!;
  const pine = route.stations.find((s) => s.id === 'pinecrest')!;

  assert.ok(cairn, 'Expected cairn_moor station');
  assert.equal(cairn.isWaterStop, true);
  assert.ok(cairn.s > glen.s && cairn.s < pine.s, 'Cairn Moor must sit between Glenmore and Pinecrest');

  const legA = cairn.s - glen.s;
  const legB = pine.s - cairn.s;
  assert.ok(legA <= 6000 && legB <= 6000, `Expected both legs <= 6 km, got ${legA.toFixed(0)} m and ${legB.toFixed(0)} m`);

  for (let ds = -cairn.platformLen * 0.5; ds <= cairn.platformLen * 0.5; ds += 1) {
    const smp = route.sampleAtS(cairn.s + ds);
    assert.ok(Math.abs(smp.grade) <= 0.005, `Cairn Moor platform exceeds 0.5%: ${(smp.grade * 100).toFixed(2)}%`);
  }
});

test('All 5 full-loop levels complete via Driver-mode autopilot scoring Silver or better', () => {
  assert.equal(FULL_LEVEL_CATALOG.length, 5);
  for (const lvl of FULL_LEVEL_CATALOG) {
    const res = runLevelAutopilot(lvl);
    console.log(
      `[phase6 autopilot ${lvl.id}]`,
      JSON.stringify({
        total: res.total,
        medal: res.medal,
        elapsed: Math.round(res.elapsedSec),
        booked: lvl.bookedTimeSec,
        offM: Math.round(res.stopOffsetM * 10) / 10,
        comfortPct: res.comfortPct,
        disc: res.discipline,
        spads: res.spadCount,
        shovels: res.shovelsUsed,
      }),
    );
    assert.equal(res.failed, false, `${lvl.id} failed unexpectedly: ${res.failReason}`);
    assert.equal(res.spadCount, 0, `${lvl.id} recorded ${res.spadCount} SPAD(s)`);
    assert.ok(
      res.total >= 75,
      `${lvl.id} scored ${res.total} (${res.medal}), expected >= 75 (t=${res.elapsedSec.toFixed(1)}s vs booked ${lvl.bookedTimeSec}s, off=${res.stopOffsetM.toFixed(1)}m)`,
    );
  }
});

test('Career runs link to scored levels and award medal reputation and £ bonuses', () => {
  const nonFree = CAREER_RUNS.filter((r) => r.id !== 'free');
  assert.equal(nonFree.length, 4);

  const route = buildRoute();
  for (const r of nonFree) {
    assert.ok(r.levelId, `Career run ${r.id} missing levelId`);
    const base = FULL_LEVEL_CATALOG.find((l) => l.id === r.levelId);
    assert.ok(base, `Career run ${r.id} levelId ${r.levelId} not found`);
    assert.ok(
      route.stations.some((s) => s.id === r.startStationId),
      `Career run ${r.id} startStationId ${r.startStationId} missing`,
    );

    const lvl = {
      ...base,
      rewardBonus: r.rewardBonus,
      smoothWeight: r.smoothWeight,
      punctualityWeight: r.punctualityWeight,
    };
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

  // Verify School Train smoothWeight=1.5 shifts comfort share higher while staying <= 100
  const schoolBase = FULL_LEVEL_CATALOG.find((l) => l.id === 'glenmore_stopper')!;
  const perfect = scoreLevelRun({
    level: { ...schoolBase, smoothWeight: 1.5 },
    failed: false,
    stopOffsetM: 0,
    elapsedSec: schoolBase.bookedTimeSec,
    comfortPct: 100,
    overspeedSec: 0,
    spadCount: 0,
    deerHit: false,
    shovelsUsed: 10,
    overfireCount: 0,
  });
  assert.ok(perfect.comfort > 28, `Expected weighted comfort > 28, got ${perfect.comfort}`);
  assert.ok(perfect.total >= 99 && perfect.total <= 100);
});

test('All 4 Depot upgrades impose documented mechanical driving trade-offs', () => {
  const route = buildRoute();
  const level = route.sampleAtS(1640);
  const baseIn: PhysicsInput = {
    mode: 'driver', easyLever: 0, regulator: 0, reverser: 0.6, brakeCmd: 0,
    damper: 0.8, injector: false, sanders: false, emergencyBrake: false, whistle: false,
  };

  // Every upgrade documents a tradeOff in Depot UI
  for (const u of UPGRADE_CATALOG) {
    assert.ok(u.tradeOff && u.tradeOff.length > 8, `Upgrade ${u.id} missing tradeOff copy`);
  }

  // 1. Boiler: slower thermal warm-up + heavier water mass (+6 t/lvl)
  const bl0 = new SteamPhysics(1640, { boilerLvl: 0, massTons: 300 });
  const bl3 = new SteamPhysics(1640, { boilerLvl: 3, massTons: 300 });
  bl0.state.fireboxTempF = 600;
  bl3.state.fireboxTempF = 600;
  bl0.state.coalBed = 95;
  bl3.state.coalBed = 95;
  for (let i = 0; i < 60 * 3; i++) {
    bl0.step(DT, baseIn, level, route.totalLength, 0, 0);
    bl3.step(DT, baseIn, level, route.totalLength, 0, 0);
  }
  assert.ok(bl3.state.fireboxTempF < bl0.state.fireboxTempF, 'Expected Larger Boiler to warm firebox more slowly');

  // 2. Brakes: sharper apply bite rate (faster brakePipe drop on service apply)
  const br0 = new SteamPhysics(1640, { brakesLvl: 0 });
  const br3 = new SteamPhysics(1640, { brakesLvl: 3 });
  for (let i = 0; i < 30; i++) {
    br0.step(DT, { ...baseIn, brakeCmd: 1 }, level, route.totalLength, 0, 0);
    br3.step(DT, { ...baseIn, brakeCmd: 1 }, level, route.totalLength, 0, 0);
  }
  assert.ok(br3.state.brakePipePSI < br0.state.brakePipePSI - 5, 'Expected sharper apply bite with upgraded brakes');

  // 3. Firebox: tighter overfire threshold (73% at Lv3 vs 82% at Lv0) & deeper chill
  const fb0 = new SteamPhysics(1640, { fireboxLvl: 0 });
  const fb3 = new SteamPhysics(1640, { fireboxLvl: 3 });
  fb0.state.coalBed = 76; fb0.state.timeSinceShovelSec = 10;
  fb3.state.coalBed = 76; fb3.state.timeSinceShovelSec = 10;
  assert.equal(fb0.shovelCoal(18), false);
  assert.equal(fb3.shovelCoal(18), true);
  assert.ok(fb3.state.fireboxTempF < fb0.state.fireboxTempF - 30, 'Expected deeper overfire chill at Lv3 firebox');

  // 4. Superheater: lower low-speed starting pull below 10 MPH vs Lv0? (Check combined ratio at 0 m/s vs 20 m/s!)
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
  assert.ok(
    ratioCruise > ratioStart + 0.12,
    `Expected Superheater to favour cruise (${ratioCruise.toFixed(3)}) over start (${ratioStart.toFixed(3)})`,
  );
});

test('All 5 special Highland moments are discoverable in normal play without triggerMoment()', () => {
  const route = buildRoute();
  const moments = new HighlandMoments(route);
  const found = new Set<MomentId>();
  const cb = {
    onSpeak: () => {},
    onDiscover: (id: MomentId) => { found.add(id); },
    onTriggerBagpipes: () => {},
    onCaption: () => {},
  };

  moments.configureForNormalPlay('winter', 'mist', 'dawn');
  const p = new SteamPhysics(0).state;

  // 1. Red Deer cleared by whistle
  p.s = 2420; p.absSpeedMPH = 15;
  moments.update(DT, p, true, 'dawn', 0.5, cb, 'winter', 0);

  // 2. Sunrise Piper in dawn mist below Glenmore Viaduct
  p.s = 4080; p.absSpeedMPH = 25;
  moments.update(DT, p, false, 'dawn', 0.5, cb, 'winter', 0);

  // 3. Ghost Signal stop on Peat Moor in dusk/mist
  p.s = 9630; p.absSpeedMPH = 0;
  for (let i = 0; i < 60 * 3; i++) {
    moments.update(DT, p, false, 'dusk', 0.5, cb, 'winter', 0);
  }

  // 4. Summit Snowdrift breakthrough in winter
  p.s = 16250; p.absSpeedMPH = 20;
  moments.update(DT, p, false, 'night', 0.1, cb, 'winter', 0.6);
  p.s = 16265;
  moments.update(DT, p, false, 'night', 0.1, cb, 'winter', 0.6);

  // 5. Northern Lights at night over summit
  p.s = 16400;
  for (let i = 0; i < 60 * 3; i++) {
    moments.update(DT, p, false, 'night', 0.1, cb, 'winter', 0.6);
  }

  assert.deepEqual([...found].sort(), ['aurora', 'deer', 'ghost', 'piper', 'snowdrift']);
});
