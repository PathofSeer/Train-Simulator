import test from 'node:test';
import assert from 'node:assert/strict';
import { SteamAudioEngine } from '../src/audio/index';
import { AcousticEnvironment } from '../src/audio/acoustics';
import { ChimeWhistle } from '../src/audio/whistle';
import { SteamLayers, type LayerBuffers } from '../src/audio/layers';
import { HighlandBagpipes } from '../src/audio/bagpipes';
import { SteamPhysics, type SteamPhysicsState } from '../src/train/physics';
import { FakeAudioContext, type MockBuffer, type MockBufferSource, type MockCompressor, type MockFilter, type MockGain, type MockNode } from './helpers';

function emptyBuffers(): LayerBuffers {
  return { chuff: null, firebox: null, wind: null, railClack: null, shovelCoal: null, leverClank: null };
}

function basePhys(patch?: Partial<SteamPhysicsState>): SteamPhysicsState {
  return { ...new SteamPhysics(1640).state, ...patch };
}

function reaches(start: MockNode, target: MockNode): boolean {
  const visited = new Set<MockNode>();
  const stack: MockNode[] = [start];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === target) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const next of cur.connectedTo) stack.push(next);
  }
  return false;
}

function findDirectSourcesInto(dest: MockNode, allSources: MockBufferSource[]): MockBufferSource[] {
  return allSources.filter((s) => s.connectedTo.has(dest));
}

function findFilterFeedingGain(allFilters: MockFilter[], gain: MockGain): MockFilter | undefined {
  return allFilters.find((f) => f.connectedTo.has(gain));
}

test('HighlandBagpipes clears pending fade timers and stops oscillators immediately on dispose()', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  let nextId = 1;
  const activeTimers = new Set<number>();
  (globalThis as Record<string, unknown>).window = {
    setInterval: () => { const id = nextId++; activeTimers.add(id); return id; },
    clearInterval: (id: number) => activeTimers.delete(id),
    setTimeout: () => { const id = nextId++; activeTimers.add(id); return id; },
    clearTimeout: (id: number) => activeTimers.delete(id),
  };

  let oscStops = 0;
  let disconnects = 0;
  const makeGain = () => ({
    gain: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, cancelScheduledValues: () => {}, setTargetAtTime: () => {} },
    connect: () => {},
    disconnect: () => { disconnects++; },
  });
  const fakeCtx = {
    currentTime: 0,
    createGain: makeGain,
    createBiquadFilter: () => ({ type: 'lowpass', frequency: { value: 0 }, Q: { value: 0 }, connect: () => {} }),
    createOscillator: () => ({ type: 'sawtooth', frequency: { value: 0, setTargetAtTime: () => {} }, connect: () => {}, start: () => {}, stop: () => { oscStops++; } }),
  } as unknown as AudioContext;

  try {
    const bp = new HighlandBagpipes();
    bp.trigger(fakeCtx, {} as AudioNode, 9.5);
    assert.equal(activeTimers.size, 2);
    bp.trigger(fakeCtx, {} as AudioNode, 9.5);
    assert.equal(activeTimers.size, 2);
    bp.stop(false);
    assert.equal(activeTimers.size, 1);
    assert.equal(oscStops, 0);
    bp.dispose();
    assert.equal(activeTimers.size, 0);
    assert.equal(oscStops, 3);
    assert.equal(disconnects, 1);
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
});

test('Sub-frame chuff and rail-clack scheduling emits every crossed beat at exact timestamps (forward & reverse)', () => {
  const ctx = new FakeAudioContext();
  const steamBus = ctx.createGain() as unknown as MockGain;
  const envBus = ctx.createGain() as unknown as MockGain;
  const chuffBuf = ctx.createBuffer(1, 2000, ctx.sampleRate);
  const clackBuf = ctx.createBuffer(1, 1000, ctx.sampleRate);
  const layers = new SteamLayers(ctx as unknown as AudioContext, steamBus as unknown as GainNode, envBus as unknown as GainNode, { ...emptyBuffers(), chuff: chuffBuf, railClack: clackBuf });

  const HALF_PI = Math.PI * 0.5;
  const startAngle = 0.2;
  const startTravel = 18.0;
  layers.update(1 / 30, basePhys({ wheelAngleRad: startAngle, wheelTravelM: startTravel, effRegulator: 0.7, absSpeedMPH: 60 }), 0, 20, true, false, false, 1.0);
  const srcCountBefore = ctx.sources.length;

  const dt = 1 / 30;
  const endAngle = startAngle + Math.PI * 1.45;
  const endTravel = startTravel + 0.89;
  layers.update(dt, basePhys({ wheelAngleRad: endAngle, wheelTravelM: endTravel, effRegulator: 0.8, effReverser: 0.6, slipActive: true, absSpeedMPH: 60 }), 0, 20, true, false, false, 1.0);

  const newSources = ctx.sources.slice(srcCountBefore);
  const chuffSources = newSources.filter((s) => s.buffer === (chuffBuf as unknown as MockBuffer));
  const clackSources = newSources.filter((s) => s.buffer === (clackBuf as unknown as MockBuffer));
  assert.equal(chuffSources.length, 3);
  const dA = endAngle - startAngle;
  for (let i = 0; i < 3; i++) {
    const expectedWhen = ctx.currentTime + (((i + 1) * HALF_PI - startAngle) / dA) * dt;
    const actualWhen = chuffSources[i].startCalls[0].when;
    assert.ok(actualWhen > ctx.currentTime && actualWhen <= ctx.currentTime + dt);
    assert.ok(Math.abs(actualWhen - expectedWhen) < 1e-9);
  }
  assert.equal(clackSources.length, 1);
  assert.ok(Math.abs(clackSources[0].startCalls[0].when - (ctx.currentTime + ((18.29 - startTravel) / (endTravel - startTravel)) * dt)) < 1e-9);

  ctx.currentTime += dt;
  const revBefore = ctx.sources.length;
  layers.update(dt, basePhys({ wheelAngleRad: 1.2, wheelTravelM: endTravel - 0.5, effRegulator: 0.6, effReverser: -0.55, absSpeedMPH: 10 }), 0, 20, true, false, false, 1.0);
  const revChuffs = ctx.sources.slice(revBefore).filter((s) => s.buffer === (chuffBuf as unknown as MockBuffer));
  assert.equal(revChuffs.length, 3);
  assert.ok(revChuffs[0].startCalls[0].when < revChuffs[1].startCalls[0].when);
  layers.dispose();
});

test('layers.reset() suppresses teleport/retry chuff, rail-clack, brake-hiss, and fusible-plug bursts', () => {
  const ctx = new FakeAudioContext();
  const steamBus = ctx.createGain() as unknown as MockGain;
  const envBus = ctx.createGain() as unknown as MockGain;
  const chuffBuf = ctx.createBuffer(1, 1000, ctx.sampleRate);
  const clackBuf = ctx.createBuffer(1, 1000, ctx.sampleRate);
  const layers = new SteamLayers(ctx as unknown as AudioContext, steamBus as unknown as GainNode, envBus as unknown as GainNode, { ...emptyBuffers(), chuff: chuffBuf, railClack: clackBuf });

  layers.update(1 / 60, basePhys({ wheelAngleRad: 120, wheelTravelM: 500, brakePipePSI: 45, fusiblePlugBlown: false }), 0, 20, true, false, false, 1.0);
  const postResetPhys = basePhys({ wheelAngleRad: 0, wheelTravelM: 0, brakePipePSI: 90, effRegulator: 0.8, absSpeedMPH: 30, fusiblePlugBlown: true, boilerPSI: 185 });
  layers.reset(postResetPhys);

  const srcBefore = ctx.sources.length;
  const oscBefore = ctx.oscillators.length;
  layers.update(1 / 60, postResetPhys, 0, 20, true, false, false, 1.0);
  assert.equal(ctx.sources.length, srcBefore);
  assert.equal(ctx.oscillators.length, oscBefore);

  const brkBp = ctx.filters.find((f) => f.type === 'bandpass' && f.frequency.value === 3100)!;
  const brkGain = [...brkBp.connectedTo][0] as MockGain;
  assert.equal(brkGain.gain.lastTarget()?.value, 0);
  layers.dispose();
});

test('AcousticEnvironment bypasses idle ConvolverNodes and routes viaduct rumble into envBus', () => {
  const ctx = new FakeAudioContext();
  const comp = ctx.createDynamicsCompressor() as unknown as MockCompressor;
  const envBus = ctx.createGain() as unknown as MockGain;
  const ac = new AcousticEnvironment(ctx as unknown as AudioContext, comp as unknown as AudioNode, envBus as unknown as AudioNode);

  assert.equal(ac.activeConvolverCount, 1);
  assert.deepEqual(ac.getActiveConvolvers(), { cab: true, ext: false, tun: false });
  assert.ok((ac.viaductRumbleGain as unknown as MockGain).connectedTo.has(envBus));
  assert.ok(!(ac.viaductRumbleGain as unknown as MockGain).connectedTo.has(comp));

  const [convCab] = ctx.convolvers;
  const wetCab = [...convCab.connectedTo][0] as MockGain;
  ac.update(false, false, false, 30);
  assert.deepEqual(ac.getActiveConvolvers(), { cab: true, ext: true, tun: false });
  ctx.currentTime += 1.5;
  ac.update(false, false, false, 30);
  assert.equal(ac.activeConvolverCount, 1);
  assert.deepEqual(ac.getActiveConvolvers(), { cab: false, ext: true, tun: false });
  assert.ok(!(ac.eqHigh as unknown as MockFilter).connectedTo.has(convCab));
  assert.ok(!wetCab.connectedTo.has(comp));

  ac.update(true, false, true, 30);
  ctx.currentTime += 1.5;
  ac.update(true, false, true, 30);
  assert.equal(ac.activeConvolverCount, 1);
  assert.deepEqual(ac.getActiveConvolvers(), { cab: false, ext: false, tun: true });

  ac.dispose();
  assert.equal(ac.activeConvolverCount, 0);
});

test('SteamAudioEngine routes whistle/env/steam into acoustics.input, whistle LP sits inside echo loop, and bagpipes disconnects lpFilter', () => {
  const g = globalThis as unknown as { AudioContext?: unknown; fetch?: unknown; window?: unknown };
  const prevAC = g.AudioContext;
  const prevFetch = g.fetch;
  const prevWindow = g.window;

  const captured: FakeAudioContext[] = [];
  g.AudioContext = class extends FakeAudioContext { constructor() { super(); captured.push(this); } };
  g.fetch = () => Promise.reject(new Error('offline test'));

  let engine: SteamAudioEngine | null = null;
  try {
    engine = new SteamAudioEngine();
    engine.unlock();
    assert.equal(captured.length, 1);
    const ctx = captured[0];
    const comp = ctx.compressors[0];
    const eqLow = ctx.filters.find((f) => f.type === 'lowshelf' && f.frequency.value === 180)!;
    const acousticsInput = ctx.gains.find((gn) => gn.connectedTo.has(eqLow))!;
    const busGains = ctx.gains.filter((gn) => gn.connectedTo.has(acousticsInput));
    assert.equal(busGains.length, 3);
    for (const bus of busGains) assert.ok(!bus.connectedTo.has(comp));

    const wCtx = new FakeAudioContext();
    const wDest = wCtx.createGain() as unknown as MockGain;
    const whistle = new ChimeWhistle(wCtx as unknown as AudioContext, wDest as unknown as AudioNode);
    const [delayL, delayR] = wCtx.delays;
    const echoLpL = wCtx.filters.find((f) => delayL.connectedTo.has(f) && f.type === 'lowpass');
    const echoLpR = wCtx.filters.find((f) => delayR.connectedTo.has(f) && f.type === 'lowpass');
    assert.ok(echoLpL && echoLpR);
    assert.ok(reaches(echoLpL, delayR));
    assert.ok(reaches(echoLpR, delayL));
    whistle.dispose();

    const bCtx = new FakeAudioContext();
    let timerId = 1;
    g.window = { setInterval: () => timerId++, clearInterval: () => {}, setTimeout: () => timerId++, clearTimeout: () => {} };
    const bp = new HighlandBagpipes();
    bp.trigger(bCtx as unknown as AudioContext, bCtx.destination as unknown as AudioNode, 9.5);
    const bpLp = bCtx.filters[0];
    const bpMaster = bCtx.gains.find((gn) => gn.connectedTo.has(bpLp))!;
    bp.dispose();
    assert.equal(bpMaster.disconnectCount, 1);
    assert.equal(bpLp.disconnectCount, 1);
  } finally {
    engine?.dispose();
    if (prevAC === undefined) delete g.AudioContext; else g.AudioContext = prevAC;
    if (prevFetch === undefined) delete g.fetch; else g.fetch = prevFetch;
    if (prevWindow === undefined) delete g.window; else g.window = prevWindow;
  }
});

test('Procedural firebox and wind fallback loops start immediately and hot-swap cleanly to decoded WAVs', () => {
  const ctx = new FakeAudioContext();
  const steamBus = ctx.createGain() as unknown as MockGain;
  const envBus = ctx.createGain() as unknown as MockGain;
  const layers = new SteamLayers(ctx as unknown as AudioContext, steamBus as unknown as GainNode, envBus as unknown as GainNode, emptyBuffers());
  assert.deepEqual(layers.fallbackState, { fireboxProcedural: true, windProcedural: true });

  const fireboxFilter = ctx.filters.find((f) => f.type === 'lowpass' && f.frequency.value === 650)!;
  const windGain = ctx.gains.find((gn) => gn.connectedTo.has(envBus) && Math.abs(gn.gain.value - 0.02) < 1e-6)!;
  const procFireSrc = findDirectSourcesInto(fireboxFilter, ctx.sources)[0];
  const procWindSrc = findDirectSourcesInto(windGain, ctx.sources)[0];
  assert.ok(procFireSrc && procFireSrc.startCalls.length === 1 && procFireSrc.loop === true);
  assert.ok(procWindSrc && procWindSrc.startCalls.length === 1 && procWindSrc.loop === true);

  const wavFire = ctx.createBuffer(1, 4096, ctx.sampleRate);
  const wavWind = ctx.createBuffer(1, 4096, ctx.sampleRate);
  layers.attachLoopBuffers({ ...emptyBuffers(), firebox: wavFire, wind: wavWind });
  assert.deepEqual(layers.fallbackState, { fireboxProcedural: false, windProcedural: false });
  assert.equal(procFireSrc.stopCalls.length, 1);
  assert.equal(procWindSrc.stopCalls.length, 1);

  const activeFireSrcs = findDirectSourcesInto(fireboxFilter, ctx.sources).filter((s) => s.stopCalls.length === 0);
  const activeWindSrcs = findDirectSourcesInto(windGain, ctx.sources).filter((s) => s.stopCalls.length === 0);
  assert.equal(activeFireSrcs.length, 1);
  assert.equal(activeWindSrcs.length, 1);
  assert.equal(activeFireSrcs[0].buffer, wavFire as unknown as MockBuffer);
  assert.equal(activeWindSrcs[0].buffer, wavWind as unknown as MockBuffer);
  layers.dispose();
});

test('Brake-shoe rub, cylinder-cock hiss, Westinghouse compressor, and fusible-plug blowout obey physics gates', () => {
  const ctx = new FakeAudioContext();
  const steamBus = ctx.createGain() as unknown as MockGain;
  const envBus = ctx.createGain() as unknown as MockGain;
  const layers = new SteamLayers(ctx as unknown as AudioContext, steamBus as unknown as GainNode, envBus as unknown as GainNode, emptyBuffers());

  const shoeGain = ctx.gains.find((gn) => { const f = findFilterFeedingGain(ctx.filters, gn); return f?.type === 'bandpass' && f.frequency.value === 920; })!;
  const cylGain = ctx.gains.find((gn) => { const f = findFilterFeedingGain(ctx.filters, gn); return f?.type === 'bandpass' && f.frequency.value === 1800; })!;
  const blowoutGain = ctx.gains.find((gn) => { const f = findFilterFeedingGain(ctx.filters, gn); return f?.type === 'lowpass' && f.frequency.value === 1400; })!;
  assert.ok(shoeGain && cylGain && blowoutGain);
  assert.ok(shoeGain.connectedTo.has(envBus));
  assert.ok(cylGain.connectedTo.has(steamBus));
  assert.ok(blowoutGain.connectedTo.has(steamBus));

  layers.update(0.05, basePhys({ absSpeedMPH: 0, brakeCylinderPSI: 60 }), 0, 20, true, false, false, 1.0);
  assert.equal(shoeGain.gain.lastTarget()?.value, 0);
  layers.update(0.05, basePhys({ absSpeedMPH: 5, brakeCylinderPSI: 45 }), 0, 20, true, false, false, 1.0);
  assert.ok((shoeGain.gain.lastTarget()?.value ?? 0) > 0.01);
  layers.update(0.05, basePhys({ absSpeedMPH: 20, brakeCylinderPSI: 45 }), 0, 20, true, false, false, 1.0);
  assert.equal(shoeGain.gain.lastTarget()?.value, 0);

  layers.update(0.05, basePhys({ absSpeedMPH: 4, effRegulator: 0.5, boilerPSI: 180 }), 0, 20, true, false, false, 1.0);
  assert.ok((cylGain.gain.lastTarget()?.value ?? 0) > 0.01);
  layers.update(0.05, basePhys({ absSpeedMPH: 15, effRegulator: 0.5, boilerPSI: 180 }), 0, 20, true, false, false, 1.0);
  assert.equal(cylGain.gain.lastTarget()?.value, 0);
  layers.update(0.05, basePhys({ absSpeedMPH: 4, effRegulator: 0, boilerPSI: 180 }), 0, 20, true, false, false, 1.0);
  assert.equal(cylGain.gain.lastTarget()?.value, 0);

  const oscBeforeFull = ctx.oscillators.length;
  const srcBeforeFull = ctx.sources.length;
  for (let i = 0; i < 12; i++) { ctx.currentTime += 0.1; layers.update(0.1, basePhys({ boilerPSI: 160, mainReservoirPSI: 115 }), 0, 20, true, false, false, 1.0); }
  assert.equal(ctx.oscillators.length, oscBeforeFull);
  assert.equal(ctx.sources.length, srcBeforeFull);

  for (let i = 0; i < 12; i++) { ctx.currentTime += 0.1; layers.update(0.1, basePhys({ boilerPSI: 160, mainReservoirPSI: 88 }), 0, 20, true, false, false, 1.0); }
  assert.ok(ctx.oscillators.length > oscBeforeFull);
  assert.ok(ctx.sources.length > srcBeforeFull);

  const oscBeforeBlow = ctx.oscillators.length;
  const srcBeforeBlow = ctx.sources.length;
  layers.update(0.05, basePhys({ fusiblePlugBlown: true, boilerPSI: 150 }), 0, 20, true, false, false, 1.0);
  assert.equal(ctx.oscillators.length - oscBeforeBlow, 1);
  assert.equal(ctx.sources.length - srcBeforeBlow, 1);
  assert.ok((blowoutGain.gain.lastTarget()?.value ?? 0) > 0.05);
  layers.update(0.05, basePhys({ fusiblePlugBlown: true, boilerPSI: 130 }), 0, 20, true, false, false, 1.0);
  assert.equal(ctx.oscillators.length - oscBeforeBlow, 1);
  layers.update(0.05, basePhys({ fusiblePlugBlown: true, boilerPSI: 45 }), 0, 20, true, false, false, 1.0);
  assert.equal(blowoutGain.gain.lastTarget()?.value, 0);
  layers.dispose();
});

test('SteamLayers playMailCatch and playStationArrivalFanfare schedule oscillators and noise cleanly', () => {
  const ctx = new FakeAudioContext();
  const steamBus = ctx.createGain() as unknown as GainNode;
  const envBus = ctx.createGain() as unknown as GainNode;
  const layers = new SteamLayers(ctx as unknown as AudioContext, steamBus, envBus, emptyBuffers());

  const oscBeforeMail = ctx.oscillators.length;
  const srcBeforeMail = ctx.sources.length;
  layers.playMailCatch();
  assert.equal(ctx.oscillators.length - oscBeforeMail, 2);
  assert.equal(ctx.sources.length - srcBeforeMail, 1);

  const oscBeforePinpoint = ctx.oscillators.length;
  const srcBeforePinpoint = ctx.sources.length;
  layers.playStationArrivalFanfare(true);
  assert.equal(ctx.oscillators.length - oscBeforePinpoint, 8);
  assert.equal(ctx.sources.length - srcBeforePinpoint, 1);

  const oscBeforeStd = ctx.oscillators.length;
  layers.playStationArrivalFanfare(false);
  assert.equal(ctx.oscillators.length - oscBeforeStd, 6);
  layers.dispose();
});
