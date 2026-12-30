import type { SteamPhysicsState } from '../train/physics';
import { clamp, smoothstep } from '../world/noise';

export interface LayerBuffers {
  chuff: AudioBuffer | null;
  firebox: AudioBuffer | null;
  wind: AudioBuffer | null;
  railClack: AudioBuffer | null;
  shovelCoal: AudioBuffer | null;
  leverClank: AudioBuffer | null;
}

export interface LayerMeters {
  chuff: number;
  railJoints: number;
  flange: number;
  fireboxAux: number;
}

export const RAIL_JOINT_LEN_M = 18.29; // Classic British 60-ft rail section!
const BOGIE_OFFSETS_M = [0, 3.8, 12.2, 24.4, 38.8, 53.2]; // Staggered multi-axle "ba-dum"

function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fillCrossfadedLoop(out: Float32Array, raw: Float32Array, fadeLen: number): void {
  const n = out.length;
  for (let i = 0; i < n; i++) {
    if (i < fadeLen) {
      const t = i / fadeLen;
      out[i] = raw[n + i] * (1 - t) + raw[i] * t;
    } else {
      out[i] = raw[i];
    }
  }
}

function buildProceduralFireboxBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate || 44100;
  const loopLen = Math.max(1, Math.floor(sr * 2.5));
  const fadeLen = Math.min(Math.floor(sr * 0.25), Math.floor(loopLen * 0.25));
  const raw = new Float32Array(loopLen + fadeLen);
  const rand = makeSeededRand(19361601);
  let brown = 0;
  let lp = 0;
  let peak = 1e-4;
  for (let i = 0; i < raw.length; i++) {
    const n = rand() * 2 - 1;
    brown = (brown + 0.025 * n) / 1.025;
    lp += (n - lp) * 0.08;
    const crackle = rand() > 0.9992 ? (rand() * 2 - 1) * (0.45 + rand() * 0.5) : 0;
    const v = brown * 1.8 + lp * 0.35 + crackle * 0.85;
    raw[i] = v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }
  const buf = ctx.createBuffer(1, loopLen, sr);
  const out = buf.getChannelData(0);
  fillCrossfadedLoop(out, raw, fadeLen);
  const norm = 0.85 / peak;
  for (let i = 0; i < out.length; i++) out[i] *= norm;
  return buf;
}

function buildProceduralWindBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate || 44100;
  const loopLen = Math.max(1, Math.floor(sr * 3.0));
  const fadeLen = Math.min(Math.floor(sr * 0.35), Math.floor(loopLen * 0.25));
  const raw = new Float32Array(loopLen + fadeLen);
  const rand = makeSeededRand(19361602);
  let lp = 0;
  let bp = 0;
  let peak = 1e-4;
  for (let i = 0; i < raw.length; i++) {
    const t = i / sr;
    const gust = 0.55 + 0.30 * Math.sin(t * 2.094) + 0.16 * Math.sin(t * 4.188 + 1.0);
    const n = rand() * 2 - 1;
    lp += (n - lp) * (0.04 + 0.03 * gust);
    bp += (lp - bp) * 0.02;
    const v = (lp - bp * 0.85) * gust;
    raw[i] = v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }
  const buf = ctx.createBuffer(1, loopLen, sr);
  const out = buf.getChannelData(0);
  fillCrossfadedLoop(out, raw, fadeLen);
  const norm = 0.85 / peak;
  for (let i = 0; i < out.length; i++) out[i] *= norm;
  return buf;
}

/**
 * Hybrid recorded-WAV + procedural-DSP mechanical & steam sound engine:
 *  - 4 wheel-locked chuffs per 6-ft driver revolution (frantic during wheelslip!)
 *  - Staggered per-axle 60-ft rail joint clacks scaled by speed
 *  - Curve flange squeal driven by curvature & speed
 *  - Firebox coal roar (brighter when 3D door is open!), injector, safety valve, brake hiss, sander grit
 *  - One-shot shovel scrape/drop & brass lever clank foley
 */
export class SteamLayers {
  public meters: LayerMeters = { chuff: 0, railJoints: 0, flange: 0, fireboxAux: 0 };

  private ctx: AudioContext;
  private steamBus: GainNode;
  private envBus: GainNode;
  private buffers: LayerBuffers;
  private noiseBuf: AudioBuffer;

  private fireboxSrc: AudioBufferSourceNode | null = null;
  private fireboxUsingWav = false;
  private fireboxGain: GainNode;
  private fireboxFilter: BiquadFilterNode;

  private windSrc: AudioBufferSourceNode | null = null;
  private windUsingWav = false;
  private windGain: GainNode;

  private flangeGain: GainNode;
  private flangeOsc: OscillatorNode;
  private flangeOsc2: OscillatorNode;

  private brakeHissGain: GainNode;
  private safetyGain: GainNode;
  private injGain: GainNode;
  private sandGain: GainNode;
  private rainGain: GainNode;
  private brakeShoeBp: BiquadFilterNode;
  private brakeShoeOsc: OscillatorNode;
  private brakeShoeGain: GainNode;
  private cylCockGain: GainNode;
  private blowoutGain: GainNode;
  private loopSources: AudioBufferSourceNode[] = [];

  private initialized = false;
  private prevWheelAngle = 0;
  private prevWheelTravel = 0;
  private lastBrakePipe = 90;
  private compAccum = 0;
  private prevFusibleBlown = false;

  constructor(ctx: AudioContext, steamBus: GainNode, envBus: GainNode, buffers: LayerBuffers) {
    this.ctx = ctx;
    this.steamBus = steamBus;
    this.envBus = envBus;
    this.buffers = buffers;

    // 4-second white-noise buffer sampled at distinct prime offsets to prevent comb filtering
    const noiseLen = Math.max(1, Math.floor(ctx.sampleRate * 4));
    this.noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // Firebox continuous roar/crackle bed
    this.fireboxFilter = ctx.createBiquadFilter();
    this.fireboxFilter.type = 'lowpass';
    this.fireboxFilter.frequency.value = 650;
    this.fireboxGain = ctx.createGain();
    this.fireboxGain.gain.value = 0.08;
    this.fireboxFilter.connect(this.fireboxGain);
    this.fireboxGain.connect(this.steamBus);

    // Highland exterior wind bed
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.02;
    this.windGain.connect(this.envBus);

    // Metallic curve flange squeal (dual detuned resonant voices)
    const flFilter = ctx.createBiquadFilter();
    flFilter.type = 'bandpass';
    flFilter.frequency.value = 2650;
    flFilter.Q.value = 11.0;
    this.flangeGain = ctx.createGain();
    this.flangeGain.gain.value = 0;
    this.flangeOsc = ctx.createOscillator();
    this.flangeOsc.type = 'sawtooth';
    this.flangeOsc.frequency.value = 2520;
    this.flangeOsc2 = ctx.createOscillator();
    this.flangeOsc2.type = 'triangle';
    this.flangeOsc2.frequency.value = 2780;
    this.flangeOsc.connect(flFilter);
    this.flangeOsc2.connect(flFilter);
    flFilter.connect(this.flangeGain);
    this.flangeGain.connect(this.envBus);
    this.flangeOsc.start();
    this.flangeOsc2.start();

    // Decorrelated looping noise sources for Westinghouse brake, safety valve, injector, sander & rain
    const brkBp = ctx.createBiquadFilter();
    brkBp.type = 'bandpass';
    brkBp.frequency.value = 3100;
    brkBp.Q.value = 0.9;
    this.brakeHissGain = ctx.createGain();
    this.brakeHissGain.gain.value = 0;
    this.startDecorrelatedNoise(brkBp, 0.0);
    brkBp.connect(this.brakeHissGain);
    this.brakeHissGain.connect(this.steamBus);

    const safBp = ctx.createBiquadFilter();
    safBp.type = 'bandpass';
    safBp.frequency.value = 2200;
    safBp.Q.value = 1.6;
    this.safetyGain = ctx.createGain();
    this.safetyGain.gain.value = 0;
    this.startDecorrelatedNoise(safBp, 0.73);
    safBp.connect(this.safetyGain);
    this.safetyGain.connect(this.steamBus);

    const injBp = ctx.createBiquadFilter();
    injBp.type = 'bandpass';
    injBp.frequency.value = 1450;
    injBp.Q.value = 1.1;
    this.injGain = ctx.createGain();
    this.injGain.gain.value = 0;
    this.startDecorrelatedNoise(injBp, 1.51);
    injBp.connect(this.injGain);
    this.injGain.connect(this.steamBus);

    const sndBp = ctx.createBiquadFilter();
    sndBp.type = 'highpass';
    sndBp.frequency.value = 4200;
    this.sandGain = ctx.createGain();
    this.sandGain.gain.value = 0;
    this.startDecorrelatedNoise(sndBp, 2.29);
    sndBp.connect(this.sandGain);
    this.sandGain.connect(this.steamBus);

    const rainBp = ctx.createBiquadFilter();
    rainBp.type = 'highpass';
    rainBp.frequency.value = 2400;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    this.startDecorrelatedNoise(rainBp, 3.17);
    rainBp.connect(this.rainGain);
    this.rainGain.connect(this.envBus);

    // 1. Low-speed cast-iron brake-shoe rub (envBus)
    this.brakeShoeBp = ctx.createBiquadFilter();
    this.brakeShoeBp.type = 'bandpass';
    this.brakeShoeBp.frequency.value = 920;
    this.brakeShoeBp.Q.value = 4.2;
    this.brakeShoeGain = ctx.createGain();
    this.brakeShoeGain.gain.value = 0;
    this.startDecorrelatedNoise(this.brakeShoeBp, 0.37);
    const shoeOscGain = ctx.createGain();
    shoeOscGain.gain.value = 0.18;
    this.brakeShoeOsc = ctx.createOscillator();
    this.brakeShoeOsc.type = 'triangle';
    this.brakeShoeOsc.frequency.value = 310;
    this.brakeShoeOsc.connect(shoeOscGain);
    shoeOscGain.connect(this.brakeShoeBp);
    this.brakeShoeBp.connect(this.brakeShoeGain);
    this.brakeShoeGain.connect(this.envBus);
    this.brakeShoeOsc.start();

    // 2. Cylinder-cock steam hiss on low-speed departure (steamBus)
    const cylCockBp = ctx.createBiquadFilter();
    cylCockBp.type = 'bandpass';
    cylCockBp.frequency.value = 1800;
    cylCockBp.Q.value = 0.85;
    this.cylCockGain = ctx.createGain();
    this.cylCockGain.gain.value = 0;
    this.startDecorrelatedNoise(cylCockBp, 1.13);
    cylCockBp.connect(this.cylCockGain);
    this.cylCockGain.connect(this.steamBus);

    // 4. Fusible-plug dying boiler hiss (steamBus; blowout pop/roar fires as one-shot)
    const blowoutLp = ctx.createBiquadFilter();
    blowoutLp.type = 'lowpass';
    blowoutLp.frequency.value = 1400;
    this.blowoutGain = ctx.createGain();
    this.blowoutGain.gain.value = 0;
    this.startDecorrelatedNoise(blowoutLp, 2.71);
    blowoutLp.connect(this.blowoutGain);
    this.blowoutGain.connect(this.steamBus);

    // Start procedural firebox & wind loops immediately so beds are audible even if WAVs fail
    if (buffers.firebox) {
      this.startFireboxLoop(buffers.firebox, true);
    } else {
      this.startFireboxLoop(buildProceduralFireboxBuffer(ctx), false);
    }
    if (buffers.wind) {
      this.startWindLoop(buffers.wind, true);
    } else {
      this.startWindLoop(buildProceduralWindBuffer(ctx), false);
    }
  }

  public get fallbackState(): { fireboxProcedural: boolean; windProcedural: boolean } {
    return {
      fireboxProcedural: !this.fireboxUsingWav,
      windProcedural: !this.windUsingWav,
    };
  }

  private startFireboxLoop(buf: AudioBuffer, isWav: boolean): void {
    const prev = this.fireboxSrc;
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.connect(this.fireboxFilter);
    s.start();
    this.fireboxSrc = s;
    this.fireboxUsingWav = isWav;
    if (prev) {
      try { prev.stop(); } catch { /* ignore */ }
      try { prev.disconnect?.(); } catch { /* ignore */ }
    }
  }

  private startWindLoop(buf: AudioBuffer, isWav: boolean): void {
    const prev = this.windSrc;
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.connect(this.windGain);
    s.start();
    this.windSrc = s;
    this.windUsingWav = isWav;
    if (prev) {
      try { prev.stop(); } catch { /* ignore */ }
      try { prev.disconnect?.(); } catch { /* ignore */ }
    }
  }

  private startDecorrelatedNoise(dest: AudioNode, offsetSec: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.connect(dest);
    const dur = this.noiseBuf.duration || 4;
    const off = ((offsetSec % dur) + dur) % dur;
    try {
      src.start(0, off);
    } catch {
      src.start();
    }
    this.loopSources.push(src);
    return src;
  }

  public reset(phys?: SteamPhysicsState): void {
    if (phys) {
      this.prevWheelAngle = phys.wheelAngleRad;
      this.prevWheelTravel = phys.wheelTravelM;
      this.lastBrakePipe = phys.brakePipePSI;
      this.prevFusibleBlown = phys.fusiblePlugBlown;
      this.initialized = true;
    } else {
      this.initialized = false;
      this.lastBrakePipe = 90;
      this.prevFusibleBlown = false;
    }
    this.compAccum = 0;
    const now = this.ctx.currentTime;
    this.brakeHissGain.gain.setTargetAtTime(0, now, 0.02);
    this.flangeGain.gain.setTargetAtTime(0, now, 0.02);
    this.brakeShoeGain.gain.setTargetAtTime(0, now, 0.02);
    this.cylCockGain.gain.setTargetAtTime(0, now, 0.02);
    this.blowoutGain.gain.setTargetAtTime(0, now, 0.02);
    this.meters.chuff = 0;
    this.meters.railJoints = 0;
    this.meters.flange = 0;
  }

  public attachLoopBuffers(buffers: LayerBuffers): void {
    this.buffers = buffers;
    if (buffers.firebox && !this.fireboxUsingWav) {
      this.startFireboxLoop(buffers.firebox, true);
    }
    if (buffers.wind && !this.windUsingWav) {
      this.startWindLoop(buffers.wind, true);
    }
  }

  private playChuff(
    power: number,
    cutoffNorm: number,
    psiRatio: number,
    isSlip: boolean,
    doppler: number,
    when = this.ctx.currentTime,
    beatIdx = 0,
    beatRateHz = 4,
    inSweetSpot = false,
  ): void {
    const t0 = Math.max(this.ctx.currentTime, when);
    const q = ((beatIdx % 4) + 4) % 4;
    const accentGain = [1.06, 0.96, 1.02, 0.94][q];
    const accentPitch = [1.03, 0.98, 1.01, 0.97][q];
    const envDur = clamp(0.48 - beatRateHz * 0.015, 0.16, 0.48);

    const g = this.ctx.createGain();
    const pRatio = clamp(psiRatio, 0.35, 1.25);
    const vol = clamp((0.14 + power * 0.42 + (isSlip ? 0.16 : 0)) * pRatio * accentGain * (inSweetSpot ? 1.08 : 1.0), 0.04, 0.65);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + envDur);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520 + power * 1450 + cutoffNorm * 580 + (inSweetSpot ? 380 : 0);
    g.connect(lp);
    lp.connect(this.steamBus);

    const src = this.ctx.createBufferSource();
    src.onended = () => {
      src.disconnect();
      g.disconnect();
      lp.disconnect();
    };
    if (this.buffers.chuff) {
      src.buffer = this.buffers.chuff;
      src.playbackRate.value = (0.78 + power * 0.25 + (isSlip ? 0.35 : 0)) * doppler * accentPitch;
      src.connect(g);
      src.start(t0);
      src.stop(t0 + Math.min(0.52, envDur + 0.04));
    } else {
      src.buffer = this.noiseBuf;
      src.connect(g);
      src.start(t0);
      src.stop(t0 + Math.min(0.24, envDur));
    }
    this.meters.chuff = Math.min(1, 0.35 + vol * 1.15);
  }

  private playRailClack(speedMPH: number, weightScale: number, when = this.ctx.currentTime): void {
    const t0 = Math.max(this.ctx.currentTime, when);
    const g = this.ctx.createGain();
    const vol = clamp((speedMPH / 40) * 0.26 * weightScale, 0.02, 0.32);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
    g.connect(this.envBus);
    const src = this.ctx.createBufferSource();
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    if (this.buffers.railClack) {
      src.buffer = this.buffers.railClack;
      src.playbackRate.value = 0.88 + Math.random() * 0.22;
      src.connect(g);
      src.start(t0);
      src.stop(t0 + 0.26);
    } else {
      src.buffer = this.noiseBuf;
      src.connect(g);
      src.start(t0);
      src.stop(t0 + 0.06);
    }
    this.meters.railJoints = Math.min(1, Math.max(this.meters.railJoints, 0.45 + vol * 1.8));
  }

  public playShovelCoal(): void {
    const now = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.connect(this.steamBus);
    const src = this.ctx.createBufferSource();
    if (this.buffers.shovelCoal) {
      g.gain.value = 0.38;
      src.buffer = this.buffers.shovelCoal;
      src.onended = () => {
        src.disconnect();
        g.disconnect();
      };
      src.connect(g);
      src.start(now);
    } else {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(920, now);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.24);
      bp.Q.value = 0.9;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.buffer = this.noiseBuf;
      src.connect(bp);
      bp.connect(g);
      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
      };
      src.start(now);
      src.stop(now + 0.30);
    }
    this.meters.fireboxAux = 1.0;
  }

  public playLeverClank(pitch = 1.0): void {
    const now = this.ctx.currentTime;
    const p = clamp(pitch, 0.72, 1.38);
    const g = this.ctx.createGain();
    g.connect(this.steamBus);
    const src = this.ctx.createBufferSource();
    if (this.buffers.leverClank) {
      g.gain.value = 0.26;
      src.buffer = this.buffers.leverClank;
      src.playbackRate.value = p;
      src.onended = () => {
        src.disconnect();
        g.disconnect();
      };
      src.connect(g);
      src.start(now);
    } else {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450 * p, now);
      bp.Q.value = 3.2;
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      src.buffer = this.noiseBuf;
      src.connect(bp);
      bp.connect(g);
      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
      };
      src.start(now);
      src.stop(now + 0.095);
    }
  }

  private playCompressorStroke(now: number, urgency: number): void {
    // Low pneumatic double-thump (68 -> 44 Hz) + 95 ms later exhaust tick
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(68, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.085);
    const og = this.ctx.createGain();
    const amp = 0.045 + urgency * 0.055;
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(amp, now + 0.012);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(og);
    og.connect(this.steamBus);
    osc.onended = () => {
      osc.disconnect();
      og.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.12);

    const t2 = now + 0.095;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1650;
    bp.Q.value = 1.4;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, t2);
    ng.gain.linearRampToValueAtTime(amp * 0.65, t2 + 0.008);
    ng.gain.exponentialRampToValueAtTime(0.001, t2 + 0.065);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.steamBus);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      ng.disconnect();
    };
    src.start(t2);
    src.stop(t2 + 0.075);
  }

  private playFusibleBlowout(now: number): void {
    // Sharp metallic plug pop (620 -> 110 Hz)
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.18);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.28, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(og);
    og.connect(this.steamBus);
    osc.onended = () => {
      osc.disconnect();
      og.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.24);

    // 3.5 s rushing steam blowdown roar
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, now);
    lp.frequency.exponentialRampToValueAtTime(520, now + 3.4);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.36, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 3.5);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.steamBus);
    src.onended = () => {
      src.disconnect();
      lp.disconnect();
      ng.disconnect();
    };
    src.start(now);
    src.stop(now + 3.55);
    this.meters.fireboxAux = 1.0;
  }

  /** Metallic iron-hook CLANG + leather pouch WHOOSH for catching a Royal Mail TPO pouch. */
  public playMailCatch(): void {
    const t0 = this.ctx.currentTime;
    const freqs = [920, 1480];
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'square';
      osc.frequency.setValueAtTime(freqs[i], t0);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.94, t0 + 0.24);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(i === 0 ? 0.22 : 0.11, t0);
      og.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(og);
      og.connect(this.envBus);
      osc.onended = () => {
        osc.disconnect();
        og.disconnect();
      };
      osc.start(t0);
      osc.stop(t0 + 0.30);
    }

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(420, t0);
    bp.frequency.exponentialRampToValueAtTime(1600, t0 + 0.08);
    bp.frequency.exponentialRampToValueAtTime(280, t0 + 0.24);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, t0);
    ng.gain.linearRampToValueAtTime(0.26, t0 + 0.04);
    ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.25);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.envBus);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      ng.disconnect();
    };
    src.start(t0);
    src.stop(t0 + 0.27);
  }

  /** 1936 brass station bell DING-DING + guard's pea-whistle trill + cylinder steam release hiss. */
  public playStationArrivalFanfare(isPinpoint: boolean): void {
    const t0 = this.ctx.currentTime;
    const bellHits = isPinpoint ? [0, 0.24] : [0, 0.28];
    const partials = isPinpoint ? [880, 2340, 3520] : [880, 2340];

    for (const offset of bellHits) {
      const th = t0 + offset;
      for (let i = 0; i < partials.length; i++) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(partials[i], th);
        const og = this.ctx.createGain();
        const peak = i === 0 ? 0.20 : i === 1 ? 0.085 : 0.05;
        const dur = i === 0 ? 0.72 : 0.42;
        og.gain.setValueAtTime(0.001, th);
        og.gain.linearRampToValueAtTime(peak, th + 0.008);
        og.gain.exponentialRampToValueAtTime(0.001, th + dur);
        osc.connect(og);
        og.connect(this.envBus);
        osc.onended = () => {
          osc.disconnect();
          og.disconnect();
        };
        osc.start(th);
        osc.stop(th + dur + 0.03);
      }
    }

    // Guard's pea-whistle warble trill
    const tw = t0 + 0.42;
    for (const freq of [2750, 2810]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, tw);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.001, tw);
      og.gain.linearRampToValueAtTime(0.045, tw + 0.03);
      og.gain.setValueAtTime(0.045, tw + 0.34);
      og.gain.exponentialRampToValueAtTime(0.001, tw + 0.42);
      osc.connect(og);
      og.connect(this.envBus);
      osc.onended = () => {
        osc.disconnect();
        og.disconnect();
      };
      osc.start(tw);
      osc.stop(tw + 0.44);
    }

    // Warm cylinder steam release hiss
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(1450, t0 + 0.08);
    bp.frequency.exponentialRampToValueAtTime(620, t0 + 1.25);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, t0 + 0.08);
    ng.gain.linearRampToValueAtTime(0.14, t0 + 0.16);
    ng.gain.exponentialRampToValueAtTime(0.001, t0 + 1.25);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.steamBus);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      ng.disconnect();
    };
    src.start(t0 + 0.08);
    src.stop(t0 + 1.28);
  }

  public update(
    dt: number,
    phys: SteamPhysicsState,
    curvature: number,
    elevM: number,
    isCabCam: boolean,
    fireboxOpen: boolean,
    sandersOn: boolean,
    dopplerRatio: number,
    rainAmount = 0,
    windStrength = 0.45
  ): void {
    const now = this.ctx.currentTime;
    const HALF_PI = Math.PI * 0.5;

    if (!this.initialized) {
      this.prevWheelAngle = phys.wheelAngleRad;
      this.prevWheelTravel = phys.wheelTravelM;
      this.lastBrakePipe = phys.brakePipePSI;
      this.prevFusibleBlown = phys.fusiblePlugBlown;
      this.initialized = true;
    }

    // 1. Sub-frame wheel-locked exhaust chuffs (4 per 6-ft driver revolution, forward & reverse!)
    const power = phys.effRegulator * (0.35 + Math.abs(phys.effReverser) / 0.75 * 0.65);
    const dA = phys.wheelAngleRad - this.prevWheelAngle;
    if (dt > 0 && dA !== 0 && (power > 0.05 || phys.slipActive)) {
      const beatRateHz = Math.abs(dA / HALF_PI) / Math.max(0.001, dt);
      const cutoffNorm = Math.abs(phys.effReverser) / 0.75;
      const psiRatio = phys.boilerPSI / 185;
      let fired = 0;
      if (dA > 0) {
        const startQ = Math.floor(this.prevWheelAngle / HALF_PI) + 1;
        const endQ = Math.floor(phys.wheelAngleRad / HALF_PI);
        for (let q = startQ; q <= endQ && fired < 4; q++, fired++) {
          const frac = clamp((q * HALF_PI - this.prevWheelAngle) / dA, 0, 1);
          this.playChuff(power, cutoffNorm, psiRatio, phys.slipActive, dopplerRatio, now + frac * dt, q, beatRateHz, phys.inCutoffSweetSpot);
        }
      } else {
        const startQ = Math.ceil(this.prevWheelAngle / HALF_PI) - 1;
        const endQ = Math.ceil(phys.wheelAngleRad / HALF_PI);
        for (let q = startQ; q >= endQ && fired < 4; q--, fired++) {
          const frac = clamp((q * HALF_PI - this.prevWheelAngle) / dA, 0, 1);
          this.playChuff(power, cutoffNorm, psiRatio, phys.slipActive, dopplerRatio, now + frac * dt, q, beatRateHz, phys.inCutoffSweetSpot);
        }
      }
    }
    this.prevWheelAngle = phys.wheelAngleRad;

    // 2. Sub-frame per-axle 60-ft rail joint clacks across loco, tender, and coaches
    const dT = phys.wheelTravelM - this.prevWheelTravel;
    if (dt > 0 && dT !== 0 && phys.absSpeedMPH > 1.8) {
      for (let i = 0; i < BOGIE_OFFSETS_M.length; i++) {
        const p0 = this.prevWheelTravel - BOGIE_OFFSETS_M[i];
        const p1 = phys.wheelTravelM - BOGIE_OFFSETS_M[i];
        const wScale = i < 2 ? 1.0 : 0.68;
        let fired = 0;
        if (dT > 0) {
          const startK = Math.floor(p0 / RAIL_JOINT_LEN_M) + 1;
          const endK = Math.floor(p1 / RAIL_JOINT_LEN_M);
          for (let k = startK; k <= endK && fired < 2; k++, fired++) {
            const frac = clamp((k * RAIL_JOINT_LEN_M - p0) / dT, 0, 1);
            this.playRailClack(phys.absSpeedMPH, wScale, now + frac * dt);
          }
        } else {
          const startK = Math.ceil(p0 / RAIL_JOINT_LEN_M) - 1;
          const endK = Math.ceil(p1 / RAIL_JOINT_LEN_M);
          for (let k = startK; k >= endK && fired < 2; k--, fired++) {
            const frac = clamp((k * RAIL_JOINT_LEN_M - p0) / dT, 0, 1);
            this.playRailClack(phys.absSpeedMPH, wScale, now + frac * dt);
          }
        }
      }
    }
    this.prevWheelTravel = phys.wheelTravelM;

    // 3. Curve flange squeal driven by curvature & speed
    const flangeAmt = phys.absSpeedMPH > 4 ? clamp((Math.abs(curvature) - 0.0011) * 420 * (phys.absSpeedMPH / 30), 0, 1) : 0;
    this.flangeGain.gain.setTargetAtTime(flangeAmt * (isCabCam ? 0.032 : 0.055), now, 0.09);
    this.flangeOsc.frequency.setTargetAtTime((2480 + phys.absSpeedMPH * 12) * dopplerRatio, now, 0.08);
    this.flangeOsc2.frequency.setTargetAtTime((2730 + phys.absSpeedMPH * 9) * dopplerRatio, now, 0.08);

    // 4. Firebox roar/crackle (louder & brighter when firebox door swings open or Prime Fire surges!)
    const heatNorm = clamp((phys.fireboxTempF - 250) / 850, 0.1, 1);
    const doorBoost = fireboxOpen ? 2.2 : 1.0;
    const primeAudioMul = phys.primeFireSec > 0 ? 1.25 : 1.0;
    const fVol = clamp(heatNorm * (isCabCam ? 0.14 : 0.05) * doorBoost * primeAudioMul, 0.02, 0.36);
    this.fireboxGain.gain.setTargetAtTime(fVol, now, 0.18);
    this.fireboxFilter.frequency.setTargetAtTime((fireboxOpen ? 1850 : 620) + (phys.primeFireSec > 0 ? 280 : 0), now, 0.16);

    // 5. Exterior Highland wind & driving rain bed (scales with speed, elevation & weather)
    const windLevel = clamp((0.025 + elevM / 800 + phys.absSpeedMPH / 85 + rainAmount * 0.18) * windStrength * (isCabCam ? 0.32 : 0.95), 0.005, 0.34);
    this.windGain.gain.setTargetAtTime(windLevel, now, 0.25);

    // 6. Westinghouse brake pipe hiss proportional to |dP/dt|
    const dpDt = Math.abs(phys.brakePipePSI - this.lastBrakePipe) / Math.max(0.016, dt);
    this.lastBrakePipe = phys.brakePipePSI;
    const brakeHiss = clamp(dpDt / 120, 0, 1);
    this.brakeHissGain.gain.setTargetAtTime(brakeHiss * 0.16, now, 0.04);

    // 7. Safety valve blow-off, injector roar, sander grit (steamBus) & rain patter (envBus)
    this.safetyGain.gain.setTargetAtTime(phys.safetyValveActive ? 0.085 : 0, now, 0.08);
    this.injGain.gain.setTargetAtTime(phys.effInjector && phys.boilerPSI > 85 ? 0.07 : 0, now, 0.12);
    const sandLevel = sandersOn && phys.sandLevel > 0 ? 0.045 : 0;
    const rainPatter = rainAmount * (isCabCam ? 0.022 : 0.065);
    this.sandGain.gain.setTargetAtTime(sandLevel, now, 0.08);
    this.rainGain.gain.setTargetAtTime(rainPatter, now, 0.12);

    // 8. Low-speed cast-iron brake-shoe rub (envBus; silent at 0 MPH and >= 14 MPH)
    let shoeVol = 0;
    if (phys.brakeCylinderPSI > 6 && phys.absSpeedMPH > 0.25 && phys.absSpeedMPH < 14) {
      const brakeFrac = clamp((phys.brakeCylinderPSI - 6) / 60, 0, 1);
      const speedBell = smoothstep(0.25, 2.2, phys.absSpeedMPH) * (1 - smoothstep(8.0, 14.0, phys.absSpeedMPH));
      shoeVol = brakeFrac * speedBell * (isCabCam ? 0.042 : 0.068);
    }
    this.brakeShoeGain.gain.setTargetAtTime(shoeVol, now, 0.07);
    this.brakeShoeBp.frequency.setTargetAtTime(760 + phys.absSpeedMPH * 28, now, 0.08);
    this.brakeShoeOsc.frequency.setTargetAtTime((280 + phys.absSpeedMPH * 11) * dopplerRatio, now, 0.08);

    // 9. Cylinder-cock steam hiss on low-speed departure (matches steam.ts:278)
    let cylAmt = 0;
    if (phys.absSpeedMPH < 12 && phys.effRegulator > 0.12 && phys.boilerPSI > 60) {
      cylAmt = clamp((phys.effRegulator - 0.12) / 0.88, 0, 1)
        * (1 - phys.absSpeedMPH / 12)
        * clamp(phys.boilerPSI / 160, 0.3, 1.0);
    }
    this.cylCockGain.gain.setTargetAtTime(cylAmt * 0.075, now, 0.09);

    // 10. Westinghouse air-compressor double-thump while recharging main reservoir
    let compActive = false;
    if (dt > 0 && phys.boilerPSI > 70 && phys.mainReservoirPSI < 114.2) {
      compActive = true;
      const urgency = clamp((114.2 - phys.mainReservoirPSI) / 35, 0, 1);
      const intervalSec = 0.85 - urgency * 0.32;
      this.compAccum += dt;
      if (this.compAccum >= intervalSec) {
        this.compAccum -= intervalSec;
        this.playCompressorStroke(now, urgency);
      }
    } else {
      this.compAccum = 0;
    }

    // 11. Fusible-plug blowout (rising edge pop + roar, then dying boiler hiss while PSI > 50)
    if (!this.prevFusibleBlown && phys.fusiblePlugBlown) {
      this.playFusibleBlowout(now);
    }
    const blowoutHiss = phys.fusiblePlugBlown && phys.boilerPSI > 50
      ? clamp((phys.boilerPSI - 50) / 135, 0, 1) * 0.14
      : 0;
    this.blowoutGain.gain.setTargetAtTime(blowoutHiss, now, 0.12);
    this.prevFusibleBlown = phys.fusiblePlugBlown;

    // Decay transient meters smoothly for live HUD display
    this.meters.chuff = Math.max(0, this.meters.chuff - dt * 2.2);
    this.meters.railJoints = Math.max(0, this.meters.railJoints - dt * 2.8);
    this.meters.flange = flangeAmt;
    const auxLive = Math.max(
      fVol * 2.5,
      brakeHiss,
      rainAmount * 0.55,
      phys.safetyValveActive ? 0.85 : 0,
      phys.effInjector ? 0.45 : 0,
      sandersOn ? 0.4 : 0,
      cylAmt * 0.55,
      shoeVol * 5.0,
      compActive ? 0.35 : 0,
      blowoutHiss * 4.5,
    );
    this.meters.fireboxAux = Math.max(auxLive, this.meters.fireboxAux - dt * 1.4);
  }

  public dispose(): void {
    [this.fireboxSrc, this.windSrc, ...this.loopSources, this.flangeOsc, this.flangeOsc2, this.brakeShoeOsc].forEach((n) => {
      try { n?.stop(); } catch { /* ignore */ }
      try { n?.disconnect?.(); } catch { /* ignore */ }
    });
    this.loopSources = [];
  }
}
