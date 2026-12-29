import test from 'node:test';
import assert from 'node:assert/strict';
import { SteamAudioEngine } from '../src/audio/index';
import { AcousticEnvironment } from '../src/audio/acoustics';
import { ChimeWhistle } from '../src/audio/whistle';
import { SteamLayers, type LayerBuffers } from '../src/audio/layers';
import { HighlandBagpipes } from '../src/audio/bagpipes';
import { SteamPhysics, type SteamPhysicsState } from '../src/train/physics';

interface ParamCall {
  op: 'set' | 'exp' | 'lin' | 'target' | 'cancel';
  value: number;
  time: number;
  tc?: number;
}

class MockParam {
  public value = 0;
  public calls: ParamCall[] = [];
  constructor(initial = 0) {
    this.value = initial;
  }
  setValueAtTime(value: number, time: number): this {
    this.value = value;
    this.calls.push({ op: 'set', value, time });
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number): this {
    this.value = value;
    this.calls.push({ op: 'exp', value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number): this {
    this.value = value;
    this.calls.push({ op: 'lin', value, time });
    return this;
  }
  setTargetAtTime(value: number, time: number, tc: number): this {
    this.value = value;
    this.calls.push({ op: 'target', value, time, tc });
    return this;
  }
  cancelScheduledValues(time: number): this {
    this.calls.push({ op: 'cancel', value: 0, time });
    return this;
  }
  lastTarget(): ParamCall | undefined {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      if (this.calls[i].op === 'target') return this.calls[i];
    }
    return undefined;
  }
}

class MockNode {
  public kind: string;
  public connectedTo = new Set<MockNode>();
  public disconnectCount = 0;
  constructor(kind: string) {
    this.kind = kind;
  }
  connect(dest: unknown): unknown {
    this.connectedTo.add(dest as MockNode);
    return dest;
  }
  disconnect(dest?: unknown): void {
    this.disconnectCount++;
    if (dest) {
      this.connectedTo.delete(dest as MockNode);
    } else {
      this.connectedTo.clear();
    }
  }
}

class MockGain extends MockNode {
  public gain = new MockParam(1);
  constructor() { super('gain'); }
}

class MockFilter extends MockNode {
  public type = 'lowpass';
  public frequency = new MockParam(350);
  public Q = new MockParam(1);
  public gain = new MockParam(0);
  constructor() { super('filter'); }
}

class MockConvolver extends MockNode {
  public buffer: unknown = null;
  constructor() { super('convolver'); }
}

class MockDelay extends MockNode {
  public delayTime = new MockParam(0);
  constructor() { super('delay'); }
}

class MockPanner extends MockNode {
  public pan = new MockParam(0);
  constructor() { super('panner'); }
}

class MockCompressor extends MockNode {
  public threshold = new MockParam(-24);
  public knee = new MockParam(30);
  public ratio = new MockParam(12);
  public attack = new MockParam(0.003);
  public release = new MockParam(0.25);
  constructor() { super('compressor'); }
}

class MockBuffer {
  public readonly numberOfChannels: number;
  public readonly length: number;
  public readonly sampleRate: number;
  public readonly duration: number;
  private readonly channels: Float32Array[];
  constructor(ch: number, len: number, sr: number) {
    this.numberOfChannels = ch;
    this.length = len;
    this.sampleRate = sr;
    this.duration = len / sr;
    this.channels = Array.from({ length: ch }, () => new Float32Array(len));
  }
  getChannelData(c: number): Float32Array {
    return this.channels[c];
  }
}

class MockBufferSource extends MockNode {
  public buffer: MockBuffer | null = null;
  public loop = false;
  public playbackRate = new MockParam(1);
  public onended: (() => void) | null = null;
  public startCalls: Array<{ when: number; offset?: number }> = [];
  public stopCalls: number[] = [];
  constructor() { super('bufferSource'); }
  start(when = 0, offset?: number): void {
    this.startCalls.push({ when, offset });
  }
  stop(when = 0): void {
    this.stopCalls.push(when);
  }
}

class MockOscillator extends MockNode {
  public type = 'sine';
  public frequency = new MockParam(440);
  public onended: (() => void) | null = null;
  public startCalls: number[] = [];
  public stopCalls: number[] = [];
  constructor() { super('oscillator'); }
  start(when = 0): void {
    this.startCalls.push(when);
  }
  stop(when = 0): void {
    this.stopCalls.push(when);
  }
}

class MockAudioContext {
  public currentTime = 1.0;
  public sampleRate = 22050;
  public state: AudioContextState = 'running';
  public destination = new MockNode('destination');
  public sources: MockBufferSource[] = [];
  public oscillators: MockOscillator[] = [];
  public gains: MockGain[] = [];
  public filters: MockFilter[] = [];
  public convolvers: MockConvolver[] = [];
  public delays: MockDelay[] = [];
  public compressors: MockCompressor[] = [];
  public suspendCalls = 0;
  public resumeCalls = 0;
  public closeCalls = 0;

  createBuffer(ch: number, len: number, sr: number): AudioBuffer {
    return new MockBuffer(ch, len, sr) as unknown as AudioBuffer;
  }
  createGain(): GainNode {
    const g = new MockGain();
    this.gains.push(g);
    return g as unknown as GainNode;
  }
  createBiquadFilter(): BiquadFilterNode {
    const f = new MockFilter();
    this.filters.push(f);
    return f as unknown as BiquadFilterNode;
  }
  createConvolver(): ConvolverNode {
    const c = new MockConvolver();
    this.convolvers.push(c);
    return c as unknown as ConvolverNode;
  }
  createDelay(): DelayNode {
    const d = new MockDelay();
    this.delays.push(d);
    return d as unknown as DelayNode;
  }
  createStereoPanner(): StereoPannerNode {
    return new MockPanner() as unknown as StereoPannerNode;
  }
  createDynamicsCompressor(): DynamicsCompressorNode {
    const c = new MockCompressor();
    this.compressors.push(c);
    return c as unknown as DynamicsCompressorNode;
  }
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
  suspend(): Promise<void> {
    this.suspendCalls++;
    this.state = 'suspended';
    return Promise.resolve();
  }
  resume(): Promise<void> {
    this.resumeCalls++;
    this.state = 'running';
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.closeCalls++;
    this.state = 'closed';
    return Promise.resolve();
  }
}

function emptyBuffers(): LayerBuffers {
  return {
    chuff: null,
    firebox: null,
    wind: null,
    railClack: null,
    shovelCoal: null,
    leverClank: null,
  };
}

function basePhys(patch?: Partial<SteamPhysicsState>): SteamPhysicsState {
  const phys = new SteamPhysics(1640).state;
  return { ...phys, ...patch };
}

function reaches(start: MockNode, target: MockNode): boolean {
  const visited = new Set<MockNode>();
  const stack: MockNode[] = [start];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === target) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const next of cur.connectedTo) {
      stack.push(next);
    }
  }
  return false;
}

function findDirectSourcesInto(dest: MockNode, allSources: MockBufferSource[]): MockBufferSource[] {
  return allSources.filter((s) => s.connectedTo.has(dest));
}

function findFilterFeedingGain(allFilters: MockFilter[], gain: MockGain): MockFilter | undefined {
  return allFilters.find((f) => f.connectedTo.has(gain));
}

test('Sub-frame chuff and rail-clack scheduling emits every crossed beat at exact timestamps (forward & reverse)', () => {
  const ctx = new MockAudioContext();
  const steamBus = ctx.createGain() as unknown as MockGain;
  const envBus = ctx.createGain() as unknown as MockGain;
  const chuffBuf = ctx.createBuffer(1, 2000, ctx.sampleRate);
  const clackBuf = ctx.createBuffer(1, 1000, ctx.sampleRate);
  const layers = new SteamLayers(
    ctx as unknown as AudioContext,
    steamBus as unknown as GainNode,
    envBus as unknown as GainNode,
    { ...emptyBuffers(), chuff: chuffBuf, railClack: clackBuf },
  );

  const HALF_PI = Math.PI * 0.5;
  const startAngle = 0.2;
  const startTravel = 18.0;
  // Seed initial state cleanly
  layers.update(
    1 / 30,
    basePhys({ wheelAngleRad: startAngle, wheelTravelM: startTravel, effRegulator: 0.7, absSpeedMPH: 60 }),
    0,
    20,
    true,
    false,
    false,
    1.0,
  );
  const srcCountBefore = ctx.sources.length;

  // Simulate one 30 FPS mobile frame advancing > pi (crosses quarter-turns 1, 2, 3) and crossing 18.29 m rail joint
  const dt = 1 / 30;
  const endAngle = startAngle + Math.PI * 1.45; // ~4.755 rad -> crosses 1*pi/2 (1.571), 2*pi/2 (3.142), 3*pi/2 (4.712)
  const endTravel = startTravel + 0.89; // 18.89 m -> bogie 0 crosses 18.29 m rail joint
  layers.update(
    dt,
    basePhys({
      wheelAngleRad: endAngle,
      wheelTravelM: endTravel,
      effRegulator: 0.8,
      effReverser: 0.6,
      slipActive: true,
      absSpeedMPH: 60,
    }),
    0,
    20,
    true,
    false,
    false,
    1.0,
  );

  const newSources = ctx.sources.slice(srcCountBefore);
  const chuffSources = newSources.filter((s) => s.buffer === (chuffBuf as unknown as MockBuffer));
  const clackSources = newSources.filter((s) => s.buffer === (clackBuf as unknown as MockBuffer));

  assert.equal(chuffSources.length, 3, 'All 3 crossed chuff beats must be scheduled in one 30 FPS frame');
  const dA = endAngle - startAngle;
  for (let i = 0; i < 3; i++) {
    const q = i + 1;
    const expectedWhen = ctx.currentTime + ((q * HALF_PI - startAngle) / dA) * dt;
    const actualWhen = chuffSources[i].startCalls[0].when;
    assert.ok(actualWhen > ctx.currentTime && actualWhen <= ctx.currentTime + dt);
    assert.ok(Math.abs(actualWhen - expectedWhen) < 1e-9, `chuff ${q}: ${actualWhen} vs ${expectedWhen}`);
  }
  assert.ok(chuffSources[0].startCalls[0].when < chuffSources[1].startCalls[0].when);
  assert.ok(chuffSources[1].startCalls[0].when < chuffSources[2].startCalls[0].when);

  assert.equal(clackSources.length, 1, 'Expected 1 rail clack on bogie 0 crossing 18.29 m');
  const expectedClackWhen = ctx.currentTime + ((18.29 - startTravel) / (endTravel - startTravel)) * dt;
  assert.ok(Math.abs(clackSources[0].startCalls[0].when - expectedClackWhen) < 1e-9);

  // Reverse travel (dA < 0) also schedules quarter-turn chuffs cleanly
  ctx.currentTime += dt;
  const revBefore = ctx.sources.length;
  layers.update(
    dt,
    basePhys({
      wheelAngleRad: 1.2, // crosses 3*pi/2, 2*pi/2, 1*pi/2 in reverse
      wheelTravelM: endTravel - 0.5,
      effRegulator: 0.6,
      effReverser: -0.55,
      absSpeedMPH: 10,
    }),
    0,
    20,
    true,
    false,
    false,
    1.0,
  );
  const revChuffs = ctx.sources.slice(revBefore).filter((s) => s.buffer === (chuffBuf as unknown as MockBuffer));
  assert.equal(revChuffs.length, 3, 'Reverse travel must schedule all crossed chuff beats');
  assert.ok(revChuffs[0].startCalls[0].when < revChuffs[1].startCalls[0].when);
  layers.dispose();
});

test('layers.reset() suppresses teleport/retry chuff, rail-clack, brake-hiss, and fusible-plug bursts', () => {
  const ctx = new MockAudioContext();
  const steamBus = ctx.createGain() as unknown as MockGain;
  const envBus = ctx.createGain() as unknown as MockGain;
  const chuffBuf = ctx.createBuffer(1, 1000, ctx.sampleRate);
  const clackBuf = ctx.createBuffer(1, 1000, ctx.sampleRate);
  const layers = new SteamLayers(
    ctx as unknown as AudioContext,
    steamBus as unknown as GainNode,
    envBus as unknown as GainNode,
    { ...emptyBuffers(), chuff: chuffBuf, railClack: clackBuf },
  );

  layers.update(
    1 / 60,
    basePhys({ wheelAngleRad: 120, wheelTravelM: 500, brakePipePSI: 45, fusiblePlugBlown: false }),
    0,
    20,
    true,
    false,
    false,
    1.0,
  );

  const postResetPhys = basePhys({
    wheelAngleRad: 0,
    wheelTravelM: 0,
    brakePipePSI: 90,
    effRegulator: 0.8,
    absSpeedMPH: 30,
    fusiblePlugBlown: true,
    boilerPSI: 185,
  });
  layers.reset(postResetPhys);

  const srcBefore = ctx.sources.length;
  const oscBefore = ctx.oscillators.length;
  layers.update(1 / 60, postResetPhys, 0, 20, true, false, false, 1.0);

  assert.equal(ctx.sources.length, srcBefore, 'No chuff/clack/blowout sources may fire after reset(phys)');
  assert.equal(ctx.oscillators.length, oscBefore, 'No fusible-plug pop oscillator may fire after reset(phys)');

  // brakeHissGain feeds steamBus from 3100 Hz bandpass
  const brkBp = ctx.filters.find((f) => f.type === 'bandpass' && f.frequency.value === 3100)!;
  const brkGain = [...brkBp.connectedTo][0] as MockGain;
  assert.equal(brkGain.gain.lastTarget()?.value, 0, 'brakeHissGain must stay at 0 across reset teleport');
  layers.dispose();
});

test('AcousticEnvironment bypasses idle ConvolverNodes and routes viaduct rumble into envBus', () => {
  const ctx = new MockAudioContext();
  const comp = ctx.createDynamicsCompressor() as unknown as MockCompressor;
  const envBus = ctx.createGain() as unknown as MockGain;
  const ac = new AcousticEnvironment(
    ctx as unknown as AudioContext,
    comp as unknown as AudioNode,
    envBus as unknown as AudioNode,
  );

  // Initial CAB zone: strictly 1/3 convolver connected
  assert.equal(ac.activeConvolverCount, 1);
  assert.deepEqual(ac.getActiveConvolvers(), { cab: true, ext: false, tun: false });

  // Viaduct rumble routes to envBus, NOT directly to comp
  assert.ok(ac.viaductRumbleGain as unknown as MockGain);
  assert.ok((ac.viaductRumbleGain as unknown as MockGain).connectedTo.has(envBus));
  assert.ok(!(ac.viaductRumbleGain as unknown as MockGain).connectedTo.has(comp));

  const [convCab] = ctx.convolvers;
  const wetCab = [...convCab.connectedTo][0] as MockGain;

  // Switch to EXTERIOR and advance past fade (tc=0.22 -> 5*tc = 1.1 s)
  ac.update(false, false, false, 30);
  assert.deepEqual(ac.getActiveConvolvers(), { cab: true, ext: true, tun: false });
  ctx.currentTime += 1.5;
  ac.update(false, false, false, 30);
  assert.equal(ac.activeConvolverCount, 1);
  assert.deepEqual(ac.getActiveConvolvers(), { cab: false, ext: true, tun: false });
  assert.ok(!(ac.eqHigh as unknown as MockFilter).connectedTo.has(convCab));
  assert.ok(!wetCab.connectedTo.has(comp));

  // Switch to TUNNEL and advance past fade
  ac.update(true, false, true, 30);
  ctx.currentTime += 1.5;
  ac.update(true, false, true, 30);
  assert.equal(ac.activeConvolverCount, 1);
  assert.deepEqual(ac.getActiveConvolvers(), { cab: false, ext: false, tun: true });

  ac.dispose();
  assert.equal(ac.activeConvolverCount, 0);
});

test('SteamAudioEngine routes whistle/env/steam into acoustics.input, whistle LP sits inside echo loop, and bagpipes disconnects lpFilter', () => {
  const g = globalThis as unknown as {
    AudioContext?: unknown;
    fetch?: unknown;
    window?: unknown;
  };
  const prevAC = g.AudioContext;
  const prevFetch = g.fetch;
  const prevWindow = g.window;

  const captured: MockAudioContext[] = [];
  g.AudioContext = class extends MockAudioContext {
    constructor() {
      super();
      captured.push(this);
    }
  };
  g.fetch = () => Promise.reject(new Error('offline test'));

  let engine: SteamAudioEngine | null = null;
  try {
    engine = new SteamAudioEngine();
    engine.unlock();
    assert.equal(captured.length, 1, 'Expected AudioContext to be instantiated');
    const ctx = captured[0];
    const comp = ctx.compressors[0];
    const eqLow = ctx.filters.find((f) => f.type === 'lowshelf' && f.frequency.value === 180)!;
    const acousticsInput = ctx.gains.find((gn) => gn.connectedTo.has(eqLow))!;
    // Find the 3 mixer buses connected directly into acousticsInput
    const busGains = ctx.gains.filter((gn) => gn.connectedTo.has(acousticsInput));
    assert.equal(busGains.length, 3, 'steamBus, envBus, and whistleBus must all feed acoustics.input');
    for (const bus of busGains) {
      assert.ok(!bus.connectedTo.has(comp), 'No mixer bus should bypass acoustics straight to comp');
    }

    // Verify ChimeWhistle puts low-pass filters INSIDE the ping-pong feedback cycle
    const wCtx = new MockAudioContext();
    const wDest = wCtx.createGain() as unknown as MockGain;
    const whistle = new ChimeWhistle(wCtx as unknown as AudioContext, wDest as unknown as AudioNode);
    const [delayL, delayR] = wCtx.delays;
    const echoLpL = wCtx.filters.find((f) => delayL.connectedTo.has(f) && f.type === 'lowpass');
    const echoLpR = wCtx.filters.find((f) => delayR.connectedTo.has(f) && f.type === 'lowpass');
    assert.ok(echoLpL && echoLpR, 'Expected low-pass filters directly after delayL and delayR');
    assert.ok(reaches(echoLpL, delayR), 'echoLpL must feed back into delayR');
    assert.ok(reaches(echoLpR, delayL), 'echoLpR must feed back into delayL');
    whistle.dispose();

    // Verify HighlandBagpipes disconnects both masterGain and lpFilter on dispose()
    const bCtx = new MockAudioContext();
    let timerId = 1;
    g.window = {
      setInterval: () => timerId++,
      clearInterval: () => {},
      setTimeout: () => timerId++,
      clearTimeout: () => {},
    };
    const bp = new HighlandBagpipes();
    bp.trigger(bCtx as unknown as AudioContext, bCtx.destination as unknown as AudioNode, 9.5);
    const bpLp = bCtx.filters[0];
    const bpMaster = bCtx.gains.find((gn) => gn.connectedTo.has(bpLp))!;
    bp.dispose();
    assert.equal(bpMaster.disconnectCount, 1);
    assert.equal(bpLp.disconnectCount, 1);
  } finally {
    engine?.dispose();
    if (prevAC === undefined) delete g.AudioContext;
    else g.AudioContext = prevAC;
    if (prevFetch === undefined) delete g.fetch;
    else g.fetch = prevFetch;
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
  }
});

test('Procedural firebox and wind fallback loops start immediately and hot-swap cleanly to decoded WAVs', () => {
  const ctx = new MockAudioContext();
  const steamBus = ctx.createGain() as unknown as MockGain;
  const envBus = ctx.createGain() as unknown as MockGain;
  const layers = new SteamLayers(
    ctx as unknown as AudioContext,
    steamBus as unknown as GainNode,
    envBus as unknown as GainNode,
    emptyBuffers(),
  );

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
  const ctx = new MockAudioContext();
  const steamBus = ctx.createGain() as unknown as MockGain;
  const envBus = ctx.createGain() as unknown as MockGain;
  const layers = new SteamLayers(
    ctx as unknown as AudioContext,
    steamBus as unknown as GainNode,
    envBus as unknown as GainNode,
    emptyBuffers(),
  );

  // Locate dedicated gain nodes via their connected filter signatures
  const shoeGain = ctx.gains.find((gn) => {
    const f = findFilterFeedingGain(ctx.filters, gn);
    return f?.type === 'bandpass' && f.frequency.value === 920;
  })!;
  const cylGain = ctx.gains.find((gn) => {
    const f = findFilterFeedingGain(ctx.filters, gn);
    return f?.type === 'bandpass' && f.frequency.value === 1800;
  })!;
  const blowoutGain = ctx.gains.find((gn) => {
    const f = findFilterFeedingGain(ctx.filters, gn);
    return f?.type === 'lowpass' && f.frequency.value === 1400;
  })!;
  assert.ok(shoeGain && cylGain && blowoutGain);
  assert.ok(shoeGain.connectedTo.has(envBus));
  assert.ok(cylGain.connectedTo.has(steamBus));
  assert.ok(blowoutGain.connectedTo.has(steamBus));

  // 1. Brake-shoe rub: 0 MPH full brake -> silent; 5 MPH -> active; 20 MPH -> silent
  layers.update(0.05, basePhys({ absSpeedMPH: 0, brakeCylinderPSI: 60 }), 0, 20, true, false, false, 1.0);
  assert.equal(shoeGain.gain.lastTarget()?.value, 0);
  layers.update(0.05, basePhys({ absSpeedMPH: 5, brakeCylinderPSI: 45 }), 0, 20, true, false, false, 1.0);
  assert.ok((shoeGain.gain.lastTarget()?.value ?? 0) > 0.01);
  layers.update(0.05, basePhys({ absSpeedMPH: 20, brakeCylinderPSI: 45 }), 0, 20, true, false, false, 1.0);
  assert.equal(shoeGain.gain.lastTarget()?.value, 0);

  // 2. Cylinder-cock hiss: 4 MPH + reg 0.5 -> active; 15 MPH or reg 0 -> silent
  layers.update(0.05, basePhys({ absSpeedMPH: 4, effRegulator: 0.5, boilerPSI: 180 }), 0, 20, true, false, false, 1.0);
  assert.ok((cylGain.gain.lastTarget()?.value ?? 0) > 0.01);
  layers.update(0.05, basePhys({ absSpeedMPH: 15, effRegulator: 0.5, boilerPSI: 180 }), 0, 20, true, false, false, 1.0);
  assert.equal(cylGain.gain.lastTarget()?.value, 0);
  layers.update(0.05, basePhys({ absSpeedMPH: 4, effRegulator: 0, boilerPSI: 180 }), 0, 20, true, false, false, 1.0);
  assert.equal(cylGain.gain.lastTarget()?.value, 0);

  // 3. Westinghouse compressor: silent at 115 PSI, pumps strokes at 88 PSI over 1.2 s
  const oscBeforeFull = ctx.oscillators.length;
  const srcBeforeFull = ctx.sources.length;
  for (let i = 0; i < 12; i++) {
    ctx.currentTime += 0.1;
    layers.update(0.1, basePhys({ boilerPSI: 160, mainReservoirPSI: 115 }), 0, 20, true, false, false, 1.0);
  }
  assert.equal(ctx.oscillators.length, oscBeforeFull);
  assert.equal(ctx.sources.length, srcBeforeFull);

  for (let i = 0; i < 12; i++) {
    ctx.currentTime += 0.1;
    layers.update(0.1, basePhys({ boilerPSI: 160, mainReservoirPSI: 88 }), 0, 20, true, false, false, 1.0);
  }
  assert.ok(ctx.oscillators.length > oscBeforeFull, 'Expected compressor low-thump oscillator strokes');
  assert.ok(ctx.sources.length > srcBeforeFull, 'Expected compressor exhaust tick noise bursts');

  // 4. Fusible-plug blowout: rising edge pops once, sustains dying hiss while PSI > 50, drops to 0 below 50 PSI
  const oscBeforeBlow = ctx.oscillators.length;
  const srcBeforeBlow = ctx.sources.length;
  layers.update(0.05, basePhys({ fusiblePlugBlown: true, boilerPSI: 150 }), 0, 20, true, false, false, 1.0);
  assert.equal(ctx.oscillators.length - oscBeforeBlow, 1, 'Blowout pop oscillator must fire once on rising edge');
  assert.equal(ctx.sources.length - srcBeforeBlow, 1, 'Blowout roar source must fire once on rising edge');
  assert.ok((blowoutGain.gain.lastTarget()?.value ?? 0) > 0.05);

  layers.update(0.05, basePhys({ fusiblePlugBlown: true, boilerPSI: 130 }), 0, 20, true, false, false, 1.0);
  assert.equal(ctx.oscillators.length - oscBeforeBlow, 1, 'Blowout must not re-trigger on subsequent frames');
  layers.update(0.05, basePhys({ fusiblePlugBlown: true, boilerPSI: 45 }), 0, 20, true, false, false, 1.0);
  assert.equal(blowoutGain.gain.lastTarget()?.value, 0);

  layers.dispose();
});
