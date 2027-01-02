import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import {
  STOP_BOARD_LOCAL_Z,
  buildScriptedSpeedBoardSpecs,
  resolveSpeedLimitAtS,
} from '../src/world/operationsLogic';
import {
  FULL_LEVEL_CATALOG,
  SPIRAL_ASCENT,
  getNextFullLevel,
} from '../src/game/levels/index';
import { LevelRunner } from '../src/game/runner';
import { SteamPhysics } from '../src/train/physics';
import { TrainControls } from '../src/train/controls';
import { CallumFireman } from '../src/career/fireman';

const DT = 1 / 60;
const noopCb = { onCallumSay: () => {}, onPromptSeen: () => {}, onFinish: () => {} };

test('STOP_BOARD_LOCAL_Z aligns locomotive nose near 0 m stop offset and fits inside shortest platform', () => {
  const locoFrontBufferZ = -9.08;
  assert.ok(
    Math.abs(STOP_BOARD_LOCAL_Z - locoFrontBufferZ) <= 0.5,
    `Expected STOP_BOARD_LOCAL_Z (${STOP_BOARD_LOCAL_Z}) within 0.5 m of loco front (${locoFrontBufferZ})`,
  );

  const route = buildRoute();
  const minHalfPlatform = Math.min(...route.stations.map((s) => s.platformLen)) * 0.5;
  assert.ok(
    Math.abs(STOP_BOARD_LOCAL_Z) < minHalfPlatform,
    `Expected |STOP_BOARD_LOCAL_Z| (${Math.abs(STOP_BOARD_LOCAL_Z)}) inside shortest half-platform (${minHalfPlatform} m)`,
  );
});

test('resolveSpeedLimitAtS, LevelRunner speedBonusMPH, and scripted speed boards stay in parity', () => {
  const route = buildRoute();

  for (const level of FULL_LEVEL_CATALOG) {
    const runner = new LevelRunner(level, route, []);
    // Mid-leg open sample: use a known point outside speed zones when available
    const probeS = runner.startS + Math.min(900, runner.legLengthM * 0.4);
    assert.equal(
      runner.getSpeedLimitMPH(probeS),
      resolveSpeedLimitAtS(probeS, runner.speedZones, level.defaultLimitMPH, route.totalLength, 0),
    );

    // Express bonus (+10 / +15) raises open-line >= 45 MPH identically while preserving <= 40 MPH zones
    runner.setSpeedBonusMPH(15);
    assert.equal(
      runner.getSpeedLimitMPH(probeS),
      resolveSpeedLimitAtS(probeS, runner.speedZones, level.defaultLimitMPH, route.totalLength, 15),
    );
    assert.equal(
      runner.getSpeedLimitMPH(runner.startS),
      20,
      `${level.id}: station 20 MPH zone must ignore express speed bonus`,
    );
    assert.equal(
      resolveSpeedLimitAtS(runner.startS, runner.speedZones, level.defaultLimitMPH, route.totalLength, 15),
      20,
    );
  }

  // Wrapped zone crossing s = 0 seam
  const total = 20_000;
  const wrappedZones = [{ sStart: 19_800, sEnd: 200, limitMPH: 30 }];
  assert.equal(resolveSpeedLimitAtS(19_900, wrappedZones, 55, total, 10), 30);
  assert.equal(resolveSpeedLimitAtS(100, wrappedZones, 55, total, 10), 30);
  assert.equal(resolveSpeedLimitAtS(500, wrappedZones, 55, total, 10), 65);

  // Scripted speed boards include 40 MPH boards for Peat Moor Box and Harbour Curves
  for (const id of ['peat_moor_run', 'harbour_loop'] as const) {
    const level = FULL_LEVEL_CATALOG.find((l) => l.id === id)!;
    const runner = new LevelRunner(level, route, []);
    const boards = buildScriptedSpeedBoardSpecs(runner.speedZones, level.defaultLimitMPH, route.totalLength);
    assert.ok(
      boards.some((b) => b.mph === 40),
      `${id}: expected a 40 MPH scripted speed board, got ${JSON.stringify(boards)}`,
    );
  }
});

test('Easy Mode Space ramps smoothly without snapping to 0 and setPaused(true) blocks inputs', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevInput = (globalThis as Record<string, unknown>).HTMLInputElement;
  const prevSelect = (globalThis as Record<string, unknown>).HTMLSelectElement;
  const listeners = new Map<string, Set<(e: unknown) => void>>();

  const fakeWindow = {
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      listeners.get(type)?.delete(fn);
    },
  };
  const dispatch = (type: string, event: unknown) => {
    for (const fn of listeners.get(type) ?? []) fn(event);
  };

  (globalThis as Record<string, unknown>).window = fakeWindow;
  (globalThis as Record<string, unknown>).HTMLInputElement = class {};
  (globalThis as Record<string, unknown>).HTMLSelectElement = class {};
  let shovels = 0;
  let controls: TrainControls | null = null;
  try {
    controls = new TrainControls({ onShovelCoal: () => { shovels++; } });
    controls.setControlScheme('modern');
    controls.brakeCmd = 0;

    // Hold Space for 0.1 s -> air brake ramps smoothly, NOT snapping straight to 1.0
    dispatch('keydown', { code: 'Space', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
    controls.update(0.1, 25);
    assert.ok(
      controls.brakeCmd > 0.05 && controls.brakeCmd < 0.5,
      `Expected Modern Space smooth brake ramp in (0.05, 0.5), got ${controls.brakeCmd}`,
    );
    dispatch('keyup', { code: 'Space' });

    // Pause blocks KeyF, KeyI, KeyW, and Space
    const regBefore = controls.regulator;
    const brakeBefore = controls.brakeCmd;
    const injBefore = controls.injector;
    controls.setPaused(true);
    dispatch('keydown', { code: 'KeyF', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
    dispatch('keydown', { code: 'KeyI', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
    dispatch('keydown', { code: 'KeyW', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
    dispatch('keydown', { code: 'Space', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
    const snap = controls.update(0.25, 25);

    assert.equal(shovels, 0, 'Paused KeyF must not shovel coal');
    assert.equal(snap.injector, injBefore, 'Paused KeyI must not toggle injector');
    assert.equal(snap.regulator, regBefore, 'Paused KeyW must not move regulator');
    assert.equal(snap.brakeCmd, brakeBefore, 'Paused Space must not move brakeCmd');
  } finally {
    controls?.dispose();
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
    if (prevInput === undefined) delete (globalThis as Record<string, unknown>).HTMLInputElement;
    else (globalThis as Record<string, unknown>).HTMLInputElement = prevInput;
    if (prevSelect === undefined) delete (globalThis as Record<string, unknown>).HTMLSelectElement;
    else (globalThis as Record<string, unknown>).HTMLSelectElement = prevSelect;
  }
});

test('CallumFireman assisting mode respects 6.5 s shovel cooldown to prevent double-shovel overfire', () => {
  const phys = new SteamPhysics(1640);
  phys.resetForLevelStart(1640);
  phys.state.coalBed = 20;
  phys.state.timeSinceShovelSec = 10;

  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = { addEventListener: () => {}, removeEventListener: () => {} };
  let controls: TrainControls | null = null;
  try {
    controls = new TrainControls({ onShovelCoal: () => {} });
    controls.setControlScheme('pro');
    const callum = new CallumFireman();
    callum.mode = 'assisting';

    let shovelCalls = 0;
    const cb = {
      onSpeak: () => {},
      onShovel: () => {
        shovelCalls += 1;
        phys.shovelCoal(18);
      },
    };

    for (let i = 0; i < 10; i++) {
      callum.update(DT, phys, controls, 0, 'green', 900, cb);
      phys.state.timeSinceShovelSec += DT;
    }

    assert.equal(shovelCalls, 1, `Expected exactly 1 shovel across 10 frames, got ${shovelCalls}`);
    assert.equal(phys.state.overfireCount, 0, 'Assisting Callum must not trigger overfire');

    // Advance past cooldown while bed is still low (< 54%) -> allowed to shovel again
    phys.state.timeSinceShovelSec = 6.6;
    callum.update(DT, phys, controls, 0, 'green', 900, cb);
    assert.equal(shovelCalls, 2, 'Expected second shovel after 6.5 s cooldown');
    assert.equal(phys.state.overfireCount, 0);
  } finally {
    controls?.dispose();
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
});

test('SteamPhysics.repairFusiblePlug recovers a blown boiler while refillSupplies does not', () => {
  const p = new SteamPhysics(1640);
  p.resetForLevelStart(1640);
  p.state.fusiblePlugBlown = true;
  p.state.dryCrownSec = 9;
  p.state.coalBed = 0;
  p.state.waterLevel = 4;
  p.state.waterGlassPct = 0;
  p.state.boilerPSI = 55;
  p.state.fireboxTempF = 260;
  p.state.speedMs = 6;
  p.state.absSpeedMPH = 13.4;

  p.refillSupplies();
  assert.equal(p.state.fusiblePlugBlown, true, 'refillSupplies must NOT repair a blown fusible plug');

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

test('SPIRAL_ASCENT is 465s, getNextFullLevel chains all 5 legs, and short stops >28m do not lock finish', () => {
  assert.equal(SPIRAL_ASCENT.bookedTimeSec, 465);

  const ids: string[] = [FULL_LEVEL_CATALOG[0].id];
  let cur = getNextFullLevel(ids[0]);
  while (cur) {
    ids.push(cur.id);
    cur = getNextFullLevel(cur.id);
  }
  assert.deepEqual(ids, [
    'glenmore_stopper',
    'peat_moor_run',
    'spiral_ascent',
    'summit_descent',
    'harbour_loop',
  ]);
  assert.equal(getNextFullLevel('harbour_loop'), null);
  assert.equal(getNextFullLevel('does_not_exist'), null);

  // Stopping 35 m short for 2 s must NOT finish the level, letting player creep forward
  const route = buildRoute();
  const level = FULL_LEVEL_CATALOG[0];
  const runner = new LevelRunner(level, route, []);
  const phys = new SteamPhysics(runner.endS - 35);
  phys.state.distanceDrivenM = 500;
  phys.state.absSpeedMPH = 0;

  for (let i = 0; i < 120; i++) {
    runner.step(DT, phys.state, noopCb);
  }
  assert.equal(runner.finished, false, 'Stopping 35 m short must not lock level completion');

  // Creeping forward to +5 m short and holding for 2 s finishes cleanly
  phys.state.s = runner.endS - 5;
  for (let i = 0; i < 120; i++) {
    runner.step(DT, phys.state, noopCb);
  }
  assert.equal(runner.finished, true, 'Stopping 5 m short should complete the level');
  assert.ok(runner.result && !runner.result.failed);
});
