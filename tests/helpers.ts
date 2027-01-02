import type { PhysicsInput } from '../src/train/physics';
import type { LevelDef } from '../src/game/levelTypes';
import { LevelRunner } from '../src/game/runner';
import { buildRoute } from '../src/world/routeData';
import { computeSignedStationOffset } from '../src/world/operationsLogic';
import { SteamPhysics } from '../src/train/physics';
import assert from 'node:assert/strict';

export const DT = 1 / 60;

export function makeInput(overrides: Partial<PhysicsInput> = {}): PhysicsInput {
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

export function makeEasyInput(easyLever: number): PhysicsInput {
  return makeInput({ mode: 'easy', easyLever });
}

export interface FakeGamepad {
  id: string;
  connected: boolean;
  axes: number[];
  buttons: Array<{ pressed: boolean; value: number }>;
}

export function makeGamepad(): FakeGamepad {
  return {
    id: 'Test Pad',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
  };
}

export interface MockStorage extends Storage {
  store: Map<string, string>;
}

export function makeMockStorage(): MockStorage {
  const store = new Map<string, string>();
  return {
    store,
    get length() { return store.size; },
    clear() { store.clear(); },
    getItem(k: string) { return store.has(k) ? store.get(k)! : null; },
    key(i: number) { return [...store.keys()][i] ?? null; },
    removeItem(k: string) { store.delete(k); },
    setItem(k: string, v: string) { store.set(k, String(v)); },
  };
}

export function withMockStorage(fn: (s: MockStorage) => void): void {
  const prev = (globalThis as { localStorage?: Storage }).localStorage;
  const mock = makeMockStorage();
  Object.defineProperty(globalThis, 'localStorage', { value: mock, configurable: true, writable: true });
  try {
    fn(mock);
  } finally {
    if (prev === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { value: prev, configurable: true, writable: true });
  }
}

export function withFakeWindow(
  fn: (ctx: { dispatch: (type: string, ev: unknown) => void }) => void,
  extra: { navigator?: Navigator; localStorage?: Storage } = {},
): void {
  const g = globalThis as Record<string, unknown>;
  const prevWindow = g.window;
  const prevInput = g.HTMLInputElement;
  const prevSelect = g.HTMLSelectElement;
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevLs = g.localStorage;

  const listeners = new Map<string, Set<(e: unknown) => void>>();
  g.window = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: (type: string, fnL: (e: unknown) => void) => {
      let set = listeners.get(type);
      if (!set) { set = new Set(); listeners.set(type, set); }
      set.add(fnL);
    },
    removeEventListener: (type: string, fnL: (e: unknown) => void) => {
      listeners.get(type)?.delete(fnL);
    },
  };
  g.HTMLInputElement = class {};
  g.HTMLSelectElement = class {};
  if (extra.navigator !== undefined) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: extra.navigator });
  }
  if (extra.localStorage !== undefined) {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: extra.localStorage });
  }

  try {
    fn({
      dispatch: (type: string, ev: unknown) => {
        for (const l of [...(listeners.get(type) ?? [])]) l(ev);
      },
    });
  } finally {
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
    if (prevInput === undefined) delete g.HTMLInputElement;
    else g.HTMLInputElement = prevInput;
    if (prevSelect === undefined) delete g.HTMLSelectElement;
    else g.HTMLSelectElement = prevSelect;
    if (extra.navigator !== undefined) {
      if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
      else delete g.navigator;
    }
    if (extra.localStorage !== undefined) {
      if (prevLs === undefined) delete g.localStorage;
      else Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: prevLs });
    }
  }
}

export class MockParam {
  public value = 0;
  public calls: Array<{ op: 'set' | 'exp' | 'lin' | 'target' | 'cancel'; value: number; time: number; tc?: number }> = [];
  constructor(initial = 0) { this.value = initial; }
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
  lastTarget() {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      if (this.calls[i].op === 'target') return this.calls[i];
    }
    return undefined;
  }
}

export class MockNode {
  public kind: string;
  public connectedTo = new Set<MockNode>();
  public disconnectCount = 0;
  constructor(kind: string) { this.kind = kind; }
  connect(dest: unknown): unknown { this.connectedTo.add(dest as MockNode); return dest; }
  disconnect(dest?: unknown): void {
    this.disconnectCount++;
    if (dest) this.connectedTo.delete(dest as MockNode);
    else this.connectedTo.clear();
  }
}

export class MockGain extends MockNode {
  public gain = new MockParam(1);
  constructor() { super('gain'); }
}

export class MockFilter extends MockNode {
  public type = 'lowpass';
  public frequency = new MockParam(350);
  public Q = new MockParam(1);
  public gain = new MockParam(0);
  constructor() { super('filter'); }
}

export class MockConvolver extends MockNode {
  public buffer: unknown = null;
  constructor() { super('convolver'); }
}

export class MockDelay extends MockNode {
  public delayTime = new MockParam(0);
  constructor() { super('delay'); }
}

export class MockPanner extends MockNode {
  public pan = new MockParam(0);
  constructor() { super('panner'); }
}

export class MockCompressor extends MockNode {
  public threshold = new MockParam(-24);
  public knee = new MockParam(30);
  public ratio = new MockParam(12);
  public attack = new MockParam(0.003);
  public release = new MockParam(0.25);
  constructor() { super('compressor'); }
}

export class MockBuffer {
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
  getChannelData(c: number): Float32Array { return this.channels[c]; }
}

export class MockBufferSource extends MockNode {
  public buffer: MockBuffer | null = null;
  public loop = false;
  public playbackRate = new MockParam(1);
  public onended: (() => void) | null = null;
  public startCalls: Array<{ when: number; offset?: number }> = [];
  public stopCalls: number[] = [];
  constructor() { super('bufferSource'); }
  start(when = 0, offset?: number): void { this.startCalls.push({ when, offset }); }
  stop(when = 0): void { this.stopCalls.push(when); }
}

export class MockOscillator extends MockNode {
  public type = 'sine';
  public frequency = new MockParam(440);
  public onended: (() => void) | null = null;
  public startCalls: number[] = [];
  public stopCalls: number[] = [];
  constructor() { super('oscillator'); }
  start(when = 0): void { this.startCalls.push(when); }
  stop(when = 0): void { this.stopCalls.push(when); }
}

export class FakeAudioContext {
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
  suspend(): Promise<void> { this.suspendCalls++; this.state = 'suspended'; return Promise.resolve(); }
  resume(): Promise<void> { this.resumeCalls++; this.state = 'running'; return Promise.resolve(); }
  close(): Promise<void> { this.closeCalls++; this.state = 'closed'; return Promise.resolve(); }
}

export function runLevelAutopilot(level: LevelDef) {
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

    const deerEvt = level.events.find((e) => e.id === 'deer');
    const whistle = Boolean(deerEvt && st.s >= deerEvt.s - 150 && st.s <= deerEvt.s + 10);
    if (whistle && !deerWhistled) {
      deerWhistled = true;
      runner.recordDeerCleared();
    }

    let targetMPH = lookLimit - 1.2;

    for (const sig of runner.signals) {
      if (sig.aspect === 'red' && sig.approachClearBelowMPH !== undefined) {
        const dSig = computeSignedStationOffset(st.s, sig.s, route.totalLength);
        if (dSig > 0 && dSig < (sig.approachClearDistM ?? 420) + 180) {
          targetMPH = Math.min(targetMPH, Math.max(10, sig.approachClearBelowMPH - 2.5));
        }
      }
    }

    if (distLeft <= 460 && distLeft > -10) {
      if (distLeft > 220) targetMPH = Math.min(targetMPH, 22 + (distLeft - 220) * 0.08);
      else if (distLeft > 100) targetMPH = Math.min(targetMPH, 12 + (distLeft - 100) * 0.083);
      else if (distLeft > 25) targetMPH = Math.min(targetMPH, 4.5 + (distLeft - 25) * 0.10);
      else if (distLeft > 5) targetMPH = Math.max(1.5, distLeft * 0.19);
      else targetMPH = 0;
    }

    const speedErr = targetMPH - st.absSpeedMPH;
    const desiredReg = distLeft <= 8 || targetMPH <= 0.05
      ? 0
      : speedErr > 0.3
        ? Math.min(st.absSpeedMPH < 6 ? 0.44 : 0.96, Math.max(0.22, speedErr * 0.12))
        : speedErr > -0.6
          ? 0.08
          : 0;

    const desiredBrake = distLeft <= 5.5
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

    physics.step(DT, makeInput({
      regulator,
      reverser,
      brakeCmd,
      damper,
      injector,
      sanders: st.slipActive || (railWet > 0.4 && st.absSpeedMPH < 12) || (snowCov > 0.3 && st.absSpeedMPH < 16),
      whistle,
    }), route.sampleAtS(st.s), route.totalLength, railWet, snowCov);
    runner.step(DT, physics.state, cb);
  }

  assert.ok(runner.result, `Autopilot did not finish ${level.id} within 600 s`);
  return runner.result;
}
