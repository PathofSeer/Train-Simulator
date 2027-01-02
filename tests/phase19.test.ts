import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRoute } from '../src/world/routeData';
import { CameraRig } from '../src/app/cameraRig';
import { SteamPhysics, isInCutoffSweetSpot } from '../src/train/physics';
import { GLENMORE_STOPPER } from '../src/game/levels/glenmoreStopper';
import { LevelRunner, PB_TRACE_STEP_SEC, evaluatePbGhostPace } from '../src/game/runner';
import { scoreLevelRun } from '../src/game/scoring';
import { sanitizeCareerSave } from '../src/career/runs';
import { RAIL_JOINT_LEN_M, SteamLayers, type LayerBuffers } from '../src/audio/layers';

class MockParam {
  public value = 0;
  setValueAtTime(v: number, _t: number): this { this.value = v; return this; }
  exponentialRampToValueAtTime(v: number, _t: number): this { this.value = v; return this; }
  linearRampToValueAtTime(v: number, _t: number): this { this.value = v; return this; }
  setTargetAtTime(v: number, _t: number, _tc: number): this { this.value = v; return this; }
  cancelScheduledValues(_t: number): this { return this; }
}

class MockNode {
  connect(dest: unknown): unknown { return dest; }
  disconnect(_dest?: unknown): void {}
}

class MockGain extends MockNode { public gain = new MockParam(); }
class MockFilter extends MockNode {
  public type = 'lowpass';
  public frequency = new MockParam();
  public Q = new MockParam();
  public gain = new MockParam();
}
class MockBufferSource extends MockNode {
  public buffer: unknown = null;
  public loop = false;
  public playbackRate = new MockParam();
  public onended: (() => void) | null = null;
  public started = 0;
  public stopped = 0;
  start(_when = 0): void { this.started++; }
  stop(_when = 0): void { this.stopped++; }
}
class MockOscillator extends MockNode {
  public type = 'sine';
  public frequency = new MockParam();
  public onended: (() => void) | null = null;
  public started = 0;
  public stopped = 0;
  start(_when = 0): void { this.started++; }
  stop(_when = 0): void { this.stopped++; }
}

class MockAudioContext {
  public currentTime = 1.0;
  public sampleRate = 22050;
  public sources: MockBufferSource[] = [];
  public oscillators: MockOscillator[] = [];
  createBuffer(ch: number, len: number, sr: number): AudioBuffer {
    const channels = Array.from({ length: ch }, () => new Float32Array(len));
    return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: (c: number) => channels[c] } as unknown as AudioBuffer;
  }
  createGain(): GainNode { return new MockGain() as unknown as GainNode; }
  createBiquadFilter(): BiquadFilterNode { return new MockFilter() as unknown as BiquadFilterNode; }
  createBufferSource(): AudioBufferSourceNode {
    const s = new MockBufferSource();
    this.sources.push(s);
    return s as unknown as AudioBufferSourceNode;
  }
  createOscillator(): OscillatorNode {
    const o = new MockOscillator();
    this.oscillators.push(o);
    return o as unknown as OscillatorNode;
  }
}

function emptyBuffers(): LayerBuffers {
  return { chuff: null, firebox: null, wind: null, railClack: null, shovelCoal: null, leverClank: null };
}

test('CameraRig kinesthetics: inertia pitch kick, 60-ft rail-joint jolt, dynamic FOV, and reducedMotion damping', () => {
  const route = buildRoute();
  const rig = new CameraRig(route, 1640);
  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.18, 2000);
  const coach = new THREE.Object3D();
  const sp = route.sampleAtS(1640);
  const basisMat = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tan.clone().negate());
  const phys = new SteamPhysics(1640).state;

  // Hard departure accel -> nose pitches upward (positive, clamped <= 0.018)
  phys.accelMs2 = 2.0;
  for (let i = 0; i < 60; i++) rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  const accelDebug = rig.getKinestheticDebug();
  assert.ok(accelDebug.inertiaPitch > 0.008 && accelDebug.inertiaPitch <= 0.01801, `unexpected accel pitch: ${accelDebug.inertiaPitch}`);

  // Hard Westinghouse braking -> nose dips downward (negative, clamped >= -0.024)
  phys.accelMs2 = -2.0;
  for (let i = 0; i < 60; i++) rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  const brakeDebug = rig.getKinestheticDebug();
  assert.ok(brakeDebug.inertiaPitch < -0.01 && brakeDebug.inertiaPitch >= -0.02401, `unexpected brake pitch: ${brakeDebug.inertiaPitch}`);

  // Crossing 18.29 m triggers damped vertical spring jolt
  rig.resetKinesthetics(0);
  phys.absSpeedMPH = 45;
  phys.wheelTravelM = 1.0;
  rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  phys.wheelTravelM = RAIL_JOINT_LEN_M + 0.5;
  rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  const joltDebug = rig.getKinestheticDebug();
  assert.ok(Math.abs(joltDebug.jointJoltPos) > 0.003, `expected rail-joint jolt displacement, got ${joltDebug.jointJoltPos}`);

  // Dynamic FOV opens toward 64° at 55+ MPH and narrows toward 55° in tunnel
  phys.absSpeedMPH = 60;
  for (let i = 0; i < 120; i++) rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  assert.ok(cam.fov > 62.5 && cam.fov <= 64.05, `expected high-speed FOV near 64°, got ${cam.fov}`);

  const tunnelSp = route.sampleAtS(route.tunnel.sStart + 200);
  for (let i = 0; i < 120; i++) rig.update(1 / 60, cam, tunnelSp, basisMat, phys, coach, false);
  assert.ok(cam.fov < 56.5 && cam.fov >= 54.95, `expected tunnel FOV near 55°, got ${cam.fov}`);

  // reducedMotion damps inertia pitch sharply
  const rmRig = new CameraRig(route, 1640);
  const rmCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.18, 2000);
  phys.accelMs2 = 2.0;
  for (let i = 0; i < 60; i++) rmRig.update(1 / 60, rmCam, sp, basisMat, phys, coach, true);
  assert.ok(rmRig.getKinestheticDebug().inertiaPitch < accelDebug.inertiaPitch * 0.25);
});

test('SteamPhysics Prime Fire sweet spot vs overfire and isInCutoffSweetSpot curve', () => {
  const route = buildRoute();
  const sp = route.sampleAtS(1640);

  // Sweet-spot firing boosts heatGen -> higher boiler PSI than non-prime control
  const primeSim = new SteamPhysics(1640);
  primeSim.state.coalBed = 60;
  primeSim.state.timeSinceShovelSec = 10;
  primeSim.state.boilerPSI = 160;
  const overfiredPrime = primeSim.shovelCoal(18);
  assert.equal(overfiredPrime, false);
  assert.equal(primeSim.state.primeFireSec, 8.0);
  assert.equal(primeSim.state.primeFireCount, 1);

  const ctrlSim = new SteamPhysics(1640);
  ctrlSim.state.coalBed = 78;
  ctrlSim.state.timeSinceShovelSec = 10;
  ctrlSim.state.boilerPSI = 160;
  ctrlSim.state.fireboxTempF = primeSim.state.fireboxTempF;
  const stepInput = {
    mode: 'driver' as const,
    easyLever: 0,
    regulator: 0.4,
    reverser: 0.45,
    brakeCmd: 0,
    sanders: false,
    damper: 0.65,
    injector: false,
    whistle: false,
    emergencyBrake: false,
  };
  for (let i = 0; i < 240; i++) {
    primeSim.step(1 / 60, stepInput, sp, route.totalLength);
    ctrlSim.step(1 / 60, stepInput, sp, route.totalLength);
  }
  assert.ok(primeSim.state.boilerPSI > ctrlSim.state.boilerPSI, 'Prime Fire should generate higher boiler PSI than non-prime control');

  // Overfire conditions never ignite Prime Fire
  const hiCoal = new SteamPhysics(1640);
  hiCoal.state.coalBed = 85;
  hiCoal.state.timeSinceShovelSec = 10;
  assert.equal(hiCoal.shovelCoal(18), true);
  assert.equal(hiCoal.state.primeFireSec, 0);

  const tooSoon = new SteamPhysics(1640);
  tooSoon.state.coalBed = 60;
  tooSoon.state.timeSinceShovelSec = 3;
  assert.equal(tooSoon.shovelCoal(18), true);
  assert.equal(tooSoon.state.primeFireSec, 0);

  // Cutoff sweet spot curve
  assert.equal(isInCutoffSweetSpot(10, 0.5, 0.58), false);
  assert.equal(isInCutoffSweetSpot(20, 0.0, 0.52), false);
  assert.equal(isInCutoffSweetSpot(20, 0.5, 0.52), true);
  assert.equal(isInCutoffSweetSpot(45, 0.5, 0.32), true);
  assert.equal(isInCutoffSweetSpot(45, 0.5, 0.70), false);
});

test('TPO Mail-Pouch catcher rewards speed window with zero miss penalty and Whistle Salutes fire once per landmark', () => {
  const route = buildRoute();
  const baseInput = {
    level: GLENMORE_STOPPER,
    failed: false,
    stopOffsetM: 1.0,
    elapsedSec: 300,
    comfortPct: 100,
    overspeedSec: 0,
    spadCount: 0,
    deerHit: false,
    shovelsUsed: 8,
    overfireCount: 0,
  };

  // Hit mail window inside 24–38 MPH on Leg 1 (s=3250)
  const hitRunner = new LevelRunner(GLENMORE_STOPPER, route);
  const caughtLabels: string[] = [];
  const saluted: string[] = [];
  const cb = {
    onCallumSay: () => {},
    onPromptSeen: () => {},
    onFinish: () => {},
    onMailCatch: (c: { label: string }) => { caughtLabels.push(c.label); },
    onWhistleSalute: (lm: string) => { saluted.push(lm); },
  };
  const phys = new SteamPhysics(3240).state;
  phys.distanceDrivenM = 1600;
  phys.speedMs = 13.5; // ~30.2 MPH
  phys.absSpeedMPH = 30.2;
  hitRunner.step(0.1, phys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  phys.s = 3255;
  hitRunner.step(0.1, phys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  assert.equal(hitRunner.mailCaught, 1);
  assert.equal(caughtLabels.length, 1);
  // Crossing again does not double-count
  hitRunner.step(0.1, phys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  assert.equal(hitRunner.mailCaught, 1);

  const hitScore = scoreLevelRun({ ...baseInput, mailCaught: hitRunner.mailCaught });
  const missScore = scoreLevelRun({ ...baseInput, mailCaught: 0 });
  assert.equal(hitScore.mailBonusPounds, 25);
  assert.equal(hitScore.mailBonusRep, 10);
  assert.equal(hitScore.poundsAwarded, (missScore.poundsAwarded ?? 0) + 25);
  assert.equal(hitScore.repDelta, (missScore.repDelta ?? 0) + 10);
  assert.equal(missScore.discipline, 15, 'Missing mail catcher must incur zero Discipline penalty');

  // Outside speed window misses silently with zero penalty
  const missRunner = new LevelRunner(GLENMORE_STOPPER, route);
  const missPhys = new SteamPhysics(3240).state;
  missPhys.distanceDrivenM = 1600;
  missPhys.speedMs = 22.0; // ~49 MPH (too fast)
  missPhys.absSpeedMPH = 49.2;
  missRunner.step(0.1, missPhys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  missPhys.s = 3255;
  missRunner.step(0.1, missPhys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: false });
  assert.equal(missRunner.mailCaught, 0);

  // Whistle Salute within 180 m approaching Glenmore Viaduct fires once (+5 Rep)
  const v0s = route.viaducts[0].sStart;
  const salPhys = new SteamPhysics(v0s - 100).state;
  salPhys.distanceDrivenM = 2000;
  salPhys.absSpeedMPH = 25;
  hitRunner.step(0.1, salPhys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: true });
  hitRunner.step(0.1, salPhys, cb, { controlScheme: 'modern', firemanMode: 'advisory', whistleHeld: true });
  assert.equal(hitRunner.saluteCount, 1);
  assert.equal(saluted.length, 1);
  const salScore = scoreLevelRun({ ...baseInput, saluteCount: hitRunner.saluteCount });
  assert.equal(salScore.repDelta, (missScore.repDelta ?? 0) + 5);
});

test('pbTraces save sanitization, 5 s trace recording, and PB ghost delta interpolation', () => {
  // Legacy v2 save without pbTraces migrates cleanly
  const legacy = sanitizeCareerSave({ version: 2, pounds: 240, bestScores: { glenmore_stopper: 88 } });
  assert.equal(legacy.pounds, 240);
  assert.deepEqual(legacy.pbTraces, {});

  // Invalid entries rejected, capped at 150 finite non-negative numbers
  const oversized = Array.from({ length: 200 }, (_, i) => i * 20);
  const dirty = sanitizeCareerSave({
    version: 2,
    pbTraces: {
      good: [0, 45.26, Number.NaN, -12, 95.8],
      too_short: [10],
      huge: oversized,
      bad_type: 'nope',
    },
  });
  assert.deepEqual(dirty.pbTraces.good, [0, 45.3, 95.8]);
  assert.equal(dirty.pbTraces.too_short, undefined);
  assert.equal(dirty.pbTraces.huge.length, 150);
  assert.equal(dirty.pbTraces.bad_type, undefined);

  // Interpolation helper signs: ahead of PB -> negative pbDeltaSec & negative ghostDistAheadM
  const trace = [0, 100, 250, 450]; // at 0, 5, 10, 15 s
  const ahead = evaluatePbGhostPace(trace, 7.5, 250); // PB is at 175 m @ 7.5 s; we hit 250 m (PB took 10 s)
  assert.ok(ahead.pbDeltaSec !== null && Math.abs(ahead.pbDeltaSec - (-2.5)) < 0.01);
  assert.ok(ahead.pbGhostDistAheadM !== null && Math.abs(ahead.pbGhostDistAheadM - (-75)) < 0.01);

  const behind = evaluatePbGhostPace(trace, 10.0, 175); // PB is at 250 m @ 10 s; we are at 175 m (PB took 7.5 s)
  assert.ok(behind.pbDeltaSec !== null && Math.abs(behind.pbDeltaSec - 2.5) < 0.01);
  assert.ok(behind.pbGhostDistAheadM !== null && Math.abs(behind.pbGhostDistAheadM - 75) < 0.01);

  // LevelRunner records trace samples every PB_TRACE_STEP_SEC (5 s)
  const route = buildRoute();
  const runner = new LevelRunner(GLENMORE_STOPPER, route, [], { pbTrace: trace });
  const phys = new SteamPhysics(runner.startS).state;
  phys.distanceDrivenM = 120;
  phys.absSpeedMPH = 20;
  phys.speedMs = 8.9;
  const noopCb = { onCallumSay: () => {}, onPromptSeen: () => {}, onFinish: () => {} };
  let lastSnap = runner.step(0, phys, noopCb);
  for (let i = 0; i < 12; i++) {
    phys.s = runner.startS + (i + 1) * 10;
    lastSnap = runner.step(1.0, phys, noopCb);
  }
  assert.ok(runner.getProgressTrace().length >= 3, `expected >=3 samples after 12 s (step ${PB_TRACE_STEP_SEC}s)`);
  assert.ok(lastSnap.pbDeltaSec !== null);
  assert.ok(lastSnap.pbGhostDistAheadM !== null);
});

test('SteamLayers playMailCatch and playStationArrivalFanfare schedule oscillators and noise cleanly', () => {
  const ctx = new MockAudioContext();
  const steamBus = new MockGain() as unknown as GainNode;
  const envBus = new MockGain() as unknown as GainNode;
  const layers = new SteamLayers(ctx as unknown as AudioContext, steamBus, envBus, emptyBuffers());

  const oscBeforeMail = ctx.oscillators.length;
  const srcBeforeMail = ctx.sources.length;
  layers.playMailCatch();
  assert.equal(ctx.oscillators.length - oscBeforeMail, 2);
  assert.equal(ctx.sources.length - srcBeforeMail, 1);

  const oscBeforePinpoint = ctx.oscillators.length;
  const srcBeforePinpoint = ctx.sources.length;
  layers.playStationArrivalFanfare(true);
  // 2 bell hits * 3 partials + 2 pea-whistle oscillators = 8 oscillators + 1 steam hiss source
  assert.equal(ctx.oscillators.length - oscBeforePinpoint, 8);
  assert.equal(ctx.sources.length - srcBeforePinpoint, 1);

  const oscBeforeStd = ctx.oscillators.length;
  layers.playStationArrivalFanfare(false);
  // 2 bell hits * 2 partials + 2 pea-whistle oscillators = 6 oscillators
  assert.equal(ctx.oscillators.length - oscBeforeStd, 6);

  layers.dispose();
});
