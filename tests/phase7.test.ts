import test from 'node:test';
import assert from 'node:assert/strict';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { TrainControls } from '../src/train/controls';
import { HighlandBagpipes } from '../src/audio/bagpipes';
import { makeLevelSample } from '../scripts/sim';

const DT = 1 / 60;

function makeInput(overrides: Partial<PhysicsInput> = {}): PhysicsInput {
  return {
    mode: 'driver',
    easyLever: 0,
    regulator: 0,
    reverser: 0.75,
    brakeCmd: 0,
    sanders: false,
    damper: 0.55,
    injector: false,
    whistle: false,
    emergencyBrake: false,
    ...overrides,
  };
}

interface FakeButton {
  pressed: boolean;
  value: number;
}

interface FakeGamepad {
  id: string;
  connected: boolean;
  axes: number[];
  buttons: FakeButton[];
}

function makeGamepad(): FakeGamepad {
  return {
    id: 'Test Pad',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
  };
}

test('wheelslip check scales by teScale on high-tractive locos and superheaters', () => {
  const sample = makeLevelSample();
  // Choose regulator so rawTractiveN stays below 0.96*adhLimitN while scaledTractiveN exceeds it
  const input = makeInput({ regulator: 0.90, reverser: 0.75 });
  const base = new SteamPhysics(0, { locoTractiveMul: 1.0, superheaterLvl: 0 });
  const flagship = new SteamPhysics(0, { locoTractiveMul: 1.34, superheaterLvl: 3 });
  base.state.boilerPSI = 185;
  flagship.state.boilerPSI = 185;

  // Give flagship a little forward speed so lowSpeedLag doesn't hide superheater bonus
  base.state.speedMs = 4.6;
  flagship.state.speedMs = 4.6;

  base.step(DT, input, sample, 20_000, 0, 0);
  flagship.step(DT, input, sample, 20_000, 0, 0);

  assert.equal(base.state.slipActive, false, `Base loco should hold grip, got slip=${base.state.wheelSlip}`);
  assert.equal(flagship.state.slipActive, true, 'High-tractive superheated loco must trigger honest wheelslip');
  assert.ok(flagship.state.wheelSlip > base.state.wheelSlip);
});

test('Ross Pop safety valve latches open at safetyPsi and reseats at safetyPsi - 2.5', () => {
  const sample = makeLevelSample();

  // Default boiler (safetyPsi = 195, reseat = 192.5)
  const p = new SteamPhysics(0, { boilerLvl: 0 });
  p.state.boilerPSI = 190;
  p.state.coalBed = 100;
  p.state.fireboxTempF = 1100;
  p.state.waterLevel = 90;

  // Step gently until passing 193.5 PSI while rising — valve must stay SHUT
  let checkedRising1935 = false;
  for (let i = 0; i < 600; i++) {
    p.step(DT, makeInput({ damper: 0.9 }), sample, 20_000, 0, 0);
    if (p.state.boilerPSI >= 193.5 && p.state.boilerPSI < 194.8) {
      assert.equal(
        p.state.safetyValveActive,
        false,
        `Valve popped prematurely while rising at ${p.state.boilerPSI.toFixed(2)} PSI`,
      );
      checkedRising1935 = true;
      break;
    }
  }
  assert.ok(checkedRising1935, 'Expected boiler to rise through 193.5 PSI');

  // Push over 195 PSI to latch open
  p.state.boilerPSI = 195.2;
  p.step(DT, makeInput({ damper: 0.0, injector: true }), sample, 20_000, 0, 0);
  assert.equal(p.state.safetyValveActive, true, 'Valve must latch open at >= 195 PSI');

  // Hold between 192.6 and 194.9 PSI while falling — valve must STAY latched open
  p.state.boilerPSI = 193.5;
  p.step(DT, makeInput({ damper: 0.0, injector: true, regulator: 0.5 }), sample, 20_000, 0, 0);
  assert.equal(
    p.state.safetyValveActive,
    true,
    `Valve reseated too early at ${p.state.boilerPSI.toFixed(2)} PSI (> 192.5)`,
  );

  // Drop below 192.5 PSI — valve must reseat shut
  p.state.boilerPSI = 192.2;
  p.step(DT, makeInput({ damper: 0.0, injector: true, regulator: 0.5 }), sample, 20_000, 0, 0);
  assert.equal(p.state.safetyValveActive, false, 'Valve must reseat at <= 192.5 PSI');

  // Boiler Lv 1 (safetyPsi = 205, reseat = 202.5)
  const b1 = new SteamPhysics(0, { boilerLvl: 1 });
  b1.state.boilerPSI = 203.8;
  b1.state.fireboxTempF = 400;
  b1.step(DT, makeInput({ damper: 0.0 }), sample, 20_000, 0, 0);
  assert.equal(b1.state.safetyValveActive, false, 'Boiler Lv 1 must not pop at 203.8 PSI while rising');

  b1.state.boilerPSI = 205.2;
  b1.step(DT, makeInput({ damper: 0.0, injector: true }), sample, 20_000, 0, 0);
  assert.equal(b1.state.safetyValveActive, true, 'Boiler Lv 1 must pop at >= 205 PSI');

  b1.state.boilerPSI = 203.5;
  b1.step(DT, makeInput({ damper: 0.0, injector: true }), sample, 20_000, 0, 0);
  assert.equal(b1.state.safetyValveActive, true, 'Boiler Lv 1 must stay open at 203.5 PSI');

  b1.state.boilerPSI = 202.1;
  b1.step(DT, makeInput({ damper: 0.0, injector: true }), sample, 20_000, 0, 0);
  assert.equal(b1.state.safetyValveActive, false, 'Boiler Lv 1 must reseat at <= 202.5 PSI');
});

test('TrainControls isolates Drone lock, clears RB/A on lock, and handles Driver Mode gamepad bindings', () => {
  const gp = makeGamepad();
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const fakeWindow = {
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as Record<string, unknown>).window = fakeWindow;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { getGamepads: () => [gp] },
  });

  let coals = 0;
  let controls: TrainControls | null = null;
  try {
    controls = new TrainControls({ onShovelCoal: () => { coals++; } });
    controls.setControlScheme('pro');

    // Hold RB (sanders) and A (whistle), verify active while unlocked
    gp.buttons[5].pressed = true;
    gp.buttons[0].pressed = true;
    let snap = controls.update(0.1, 0);
    assert.equal(snap.sanders, true);
    assert.equal(snap.whistle, true);

    // Entering Drone lock clears sanders and whistle cleanly
    controls.setDroneInputLocked(true);
    assert.equal(controls.sanders, false, 'Drone lock must clear sanders');
    assert.equal(controls.whistle, false, 'Drone lock must clear whistle');

    // While locked, stick/triggers/D-pad/buttons must not mutate train controls
    const regBefore = controls.regulator;
    const revBefore = controls.reverser;
    const dmpBefore = controls.damper;
    const injBefore = controls.injector;
    gp.axes[1] = -1;
    gp.buttons[7].value = 1;
    gp.buttons[12].pressed = true;
    gp.buttons[15].pressed = true;
    gp.buttons[1].pressed = true;
    gp.buttons[2].pressed = true;
    snap = controls.update(0.2, 0);
    assert.equal(snap.regulator, regBefore);
    assert.equal(snap.reverser, revBefore);
    assert.equal(snap.damper, dmpBefore);
    assert.equal(snap.injector, injBefore);
    assert.equal(coals, 0);
    assert.equal(snap.sanders, false);
    assert.equal(snap.whistle, false);

    // Release buttons, unlock, and verify no stale B/X edge fires
    gp.axes[1] = 0;
    gp.buttons[7].value = 0;
    gp.buttons[12].pressed = false;
    gp.buttons[15].pressed = false;
    gp.buttons[5].pressed = false;
    gp.buttons[0].pressed = false;
    controls.setDroneInputLocked(false);
    // Keep B held while unlocking: edge was already consumed during Drone lock!
    snap = controls.update(0.1, 0);
    assert.equal(snap.injector, injBefore, 'Held B must not fire stale edge after unlocking');
    assert.equal(coals, 0, 'Held X must not fire stale edge after unlocking');

    // Fresh release then press of B toggles injector in Pro mode
    gp.buttons[1].pressed = false;
    controls.update(0.05, 0);
    gp.buttons[1].pressed = true;
    snap = controls.update(0.05, 0);
    assert.equal(snap.injector, true, 'Fresh B press must toggle injector on in Pro mode');

    // Switching between Modern and Pro while B is held must toggle once on press and NOT re-fire B edge
    gp.buttons[1].pressed = false;
    controls.update(0.05, 0);
    controls.setControlScheme('modern');
    gp.buttons[1].pressed = true;
    const afterPress = controls.update(0.05, 0);
    assert.equal(afterPress.injector, false, 'Fresh B press must toggle injector off in Modern mode');
    controls.setControlScheme('pro');
    snap = controls.update(0.05, 0);
    assert.equal(snap.injector, false, 'Control scheme switch must not re-fire B edge');

    // Verify Driver Mode RT (regulator), D-pad cutoff & damper, and RB release
    gp.buttons[1].pressed = false;
    gp.buttons[7].value = 1.0;
    gp.buttons[12].pressed = true;
    gp.buttons[15].pressed = true;
    gp.buttons[5].pressed = true;
    snap = controls.update(0.2, 0);
    assert.ok(snap.regulator > 0.1, `Expected RT to raise regulator, got ${snap.regulator}`);
    assert.ok(snap.reverser > revBefore, 'Expected D-pad Up to raise reverser');
    assert.ok(snap.damper > dmpBefore, 'Expected D-pad Right to raise damper');
    assert.equal(snap.sanders, true, 'Expected RB press to enable sanders');

    gp.buttons[7].value = 0;
    gp.buttons[12].pressed = false;
    gp.buttons[13].pressed = true;
    gp.buttons[15].pressed = false;
    gp.buttons[14].pressed = true;
    gp.buttons[5].pressed = false;
    const revHigh = snap.reverser;
    const dmpHigh = snap.damper;
    snap = controls.update(0.2, 0);
    assert.ok(snap.reverser < revHigh, 'Expected D-pad Down to lower reverser');
    assert.ok(snap.damper < dmpHigh, 'Expected D-pad Left to lower damper');
    assert.equal(snap.sanders, false, 'Expected releasing RB to clear sanders');
  } finally {
    controls?.dispose();
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete (globalThis as Record<string, unknown>).navigator;
  }
});

test('HighlandBagpipes clears pending fade timers and stops oscillators immediately on dispose()', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  let nextId = 1;
  const activeTimers = new Set<number>();
  const fakeWindow = {
    setInterval: () => {
      const id = nextId++;
      activeTimers.add(id);
      return id;
    },
    clearInterval: (id: number) => activeTimers.delete(id),
    setTimeout: () => {
      const id = nextId++;
      activeTimers.add(id);
      return id;
    },
    clearTimeout: (id: number) => activeTimers.delete(id),
  };
  (globalThis as Record<string, unknown>).window = fakeWindow;

  let oscStops = 0;
  let disconnects = 0;
  const makeGain = () => ({
    gain: {
      value: 0,
      setValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      cancelScheduledValues: () => {},
      setTargetAtTime: () => {},
    },
    connect: () => {},
    disconnect: () => { disconnects++; },
  });
  const fakeCtx = {
    currentTime: 0,
    createGain: makeGain,
    createBiquadFilter: () => ({ type: 'lowpass', frequency: { value: 0 }, Q: { value: 0 }, connect: () => {} }),
    createOscillator: () => ({
      type: 'sawtooth',
      frequency: { value: 0, setTargetAtTime: () => {} },
      connect: () => {},
      start: () => {},
      stop: () => { oscStops++; },
    }),
  } as unknown as AudioContext;

  try {
    const bp = new HighlandBagpipes();
    bp.trigger(fakeCtx, {} as AudioNode, 9.5);
    assert.equal(activeTimers.size, 2, 'Expected note interval + auto-stop timeout');

    // Guard mid-melody trigger() does not add extra timers or oscillators
    bp.trigger(fakeCtx, {} as AudioNode, 9.5);
    assert.equal(activeTimers.size, 2, 'Second trigger while active must be ignored');

    // Soft stop schedules exactly 1 tracked fade cleanup timer
    bp.stop(false);
    assert.equal(activeTimers.size, 1, 'Soft stop should keep only the tracked fade cleanup timeout');
    assert.equal(oscStops, 0, 'Soft stop should wait for fade before stopping oscillators');

    // dispose() / stop(true) clears fade timeout and stops/disconnects immediately
    bp.dispose();
    assert.equal(activeTimers.size, 0, 'dispose() must clear all pending timers');
    assert.equal(oscStops, 3, 'dispose() must immediately stop both drones and chanter');
    assert.equal(disconnects, 1, 'dispose() must disconnect masterGain immediately');
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
});
