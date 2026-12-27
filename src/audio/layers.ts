import type { SteamPhysicsState } from '../train/physics';
import { clamp } from '../world/noise';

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

const RAIL_JOINT_LEN_M = 18.29; // Classic British 60-ft rail section!
const BOGIE_OFFSETS_M = [0, 3.8, 12.2, 24.4, 38.8, 53.2]; // Staggered multi-axle "ba-dum"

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
  private fireboxGain: GainNode;
  private fireboxFilter: BiquadFilterNode;

  private windSrc: AudioBufferSourceNode | null = null;
  private windGain: GainNode;

  private flangeGain: GainNode;
  private flangeOsc: OscillatorNode;
  private flangeOsc2: OscillatorNode;

  private brakeHissGain: GainNode;
  private safetyGain: GainNode;
  private injGain: GainNode;
  private sandGain: GainNode;
  private rainGain: GainNode;
  private hissSrc: AudioBufferSourceNode;

  private lastQuarterIdx = 0;
  private lastJointPass: number[] = BOGIE_OFFSETS_M.map(() => -1);
  private lastBrakePipe = 90;

  constructor(ctx: AudioContext, steamBus: GainNode, envBus: GainNode, buffers: LayerBuffers) {
    this.ctx = ctx;
    this.steamBus = steamBus;
    this.envBus = envBus;
    this.buffers = buffers;

    // Shared white-noise buffer for procedural hiss/sander/brake layers
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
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

    // Shared looping noise fed to Westinghouse brake, safety valve, injector & sander filters
    this.hissSrc = ctx.createBufferSource();
    this.hissSrc.buffer = this.noiseBuf;
    this.hissSrc.loop = true;

    const brkBp = ctx.createBiquadFilter();
    brkBp.type = 'bandpass';
    brkBp.frequency.value = 3100;
    brkBp.Q.value = 0.9;
    this.brakeHissGain = ctx.createGain();
    this.brakeHissGain.gain.value = 0;
    this.hissSrc.connect(brkBp);
    brkBp.connect(this.brakeHissGain);
    this.brakeHissGain.connect(this.steamBus);

    const safBp = ctx.createBiquadFilter();
    safBp.type = 'bandpass';
    safBp.frequency.value = 2200;
    safBp.Q.value = 1.6;
    this.safetyGain = ctx.createGain();
    this.safetyGain.gain.value = 0;
    this.hissSrc.connect(safBp);
    safBp.connect(this.safetyGain);
    this.safetyGain.connect(this.steamBus);

    const injBp = ctx.createBiquadFilter();
    injBp.type = 'bandpass';
    injBp.frequency.value = 1450;
    injBp.Q.value = 1.1;
    this.injGain = ctx.createGain();
    this.injGain.gain.value = 0;
    this.hissSrc.connect(injBp);
    injBp.connect(this.injGain);
    this.injGain.connect(this.steamBus);

    const sndBp = ctx.createBiquadFilter();
    sndBp.type = 'highpass';
    sndBp.frequency.value = 4200;
    this.sandGain = ctx.createGain();
    this.sandGain.gain.value = 0;
    this.hissSrc.connect(sndBp);
    sndBp.connect(this.sandGain);
    this.sandGain.connect(this.steamBus);

    const rainBp = ctx.createBiquadFilter();
    rainBp.type = 'highpass';
    rainBp.frequency.value = 2400;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    this.hissSrc.connect(rainBp);
    rainBp.connect(this.rainGain);
    this.rainGain.connect(this.envBus);

    this.hissSrc.start();
    this.attachLoopBuffers(buffers);
  }

  public attachLoopBuffers(buffers: LayerBuffers): void {
    this.buffers = buffers;
    if (buffers.firebox && !this.fireboxSrc) {
      const s = this.ctx.createBufferSource();
      s.buffer = buffers.firebox;
      s.loop = true;
      s.connect(this.fireboxFilter);
      s.start();
      this.fireboxSrc = s;
    }
    if (buffers.wind && !this.windSrc) {
      const s = this.ctx.createBufferSource();
      s.buffer = buffers.wind;
      s.loop = true;
      s.connect(this.windGain);
      s.start();
      this.windSrc = s;
    }
  }

  private playChuff(power: number, cutoffNorm: number, psiRatio: number, isSlip: boolean, doppler: number): void {
    const now = this.ctx.currentTime;
    const g = this.ctx.createGain();
    const pRatio = clamp(psiRatio, 0.35, 1.25);
    const vol = clamp((0.14 + power * 0.42 + (isSlip ? 0.16 : 0)) * pRatio, 0.04, 0.65);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520 + power * 1450 + cutoffNorm * 580;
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
      src.playbackRate.value = (0.78 + power * 0.25 + (isSlip ? 0.35 : 0)) * doppler;
      src.connect(g);
      src.start(now);
      src.stop(now + 0.52);
    } else {
      src.buffer = this.noiseBuf;
      src.connect(g);
      src.start(now);
      src.stop(now + 0.24);
    }
    this.meters.chuff = Math.min(1, 0.35 + vol * 1.15);
  }

  private playRailClack(speedMPH: number, weightScale: number): void {
    const now = this.ctx.currentTime;
    const g = this.ctx.createGain();
    const vol = clamp((speedMPH / 40) * 0.26 * weightScale, 0.02, 0.32);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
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
      src.start(now);
      src.stop(now + 0.26);
    } else {
      src.buffer = this.noiseBuf;
      src.connect(g);
      src.start(now);
      src.stop(now + 0.06);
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

    // 1. Wheel-locked exhaust chuffs (4 per 6-ft driver revolution!)
    const qIdx = Math.floor(phys.wheelAngleRad / (Math.PI * 0.5));
    const power = phys.effRegulator * (0.35 + Math.abs(phys.effReverser) / 0.75 * 0.65);
    if (qIdx !== this.lastQuarterIdx) {
      this.lastQuarterIdx = qIdx;
      if (power > 0.05 || phys.slipActive) {
        this.playChuff(power, Math.abs(phys.effReverser) / 0.75, phys.boilerPSI / 185, phys.slipActive, dopplerRatio);
      }
    }

    // 2. Per-axle 60-ft rail joint clacks across loco, tender, and coaches
    if (phys.absSpeedMPH > 1.8) {
      for (let i = 0; i < BOGIE_OFFSETS_M.length; i++) {
        const jIdx = Math.floor((phys.wheelTravelM - BOGIE_OFFSETS_M[i]) / RAIL_JOINT_LEN_M);
        if (this.lastJointPass[i] !== -1 && jIdx !== this.lastJointPass[i]) {
          this.playRailClack(phys.absSpeedMPH, i < 2 ? 1.0 : 0.68);
        }
        this.lastJointPass[i] = jIdx;
      }
    }

    // 3. Curve flange squeal driven by curvature & speed
    const flangeAmt = phys.absSpeedMPH > 4 ? clamp((Math.abs(curvature) - 0.0011) * 420 * (phys.absSpeedMPH / 30), 0, 1) : 0;
    this.flangeGain.gain.setTargetAtTime(flangeAmt * (isCabCam ? 0.032 : 0.055), now, 0.09);
    this.flangeOsc.frequency.setTargetAtTime((2480 + phys.absSpeedMPH * 12) * dopplerRatio, now, 0.08);
    this.flangeOsc2.frequency.setTargetAtTime((2730 + phys.absSpeedMPH * 9) * dopplerRatio, now, 0.08);

    // 4. Firebox roar/crackle (louder & brighter when firebox door swings open!)
    const heatNorm = clamp((phys.fireboxTempF - 250) / 850, 0.1, 1);
    const doorBoost = fireboxOpen ? 2.2 : 1.0;
    const fVol = clamp(heatNorm * (isCabCam ? 0.14 : 0.05) * doorBoost, 0.02, 0.34);
    this.fireboxGain.gain.setTargetAtTime(fVol, now, 0.18);
    this.fireboxFilter.frequency.setTargetAtTime(fireboxOpen ? 1850 : 620, now, 0.16);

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

    // Decay transient meters smoothly for live HUD display
    this.meters.chuff = Math.max(0, this.meters.chuff - dt * 2.2);
    this.meters.railJoints = Math.max(0, this.meters.railJoints - dt * 2.8);
    this.meters.flange = flangeAmt;
    const auxLive = Math.max(fVol * 2.5, brakeHiss, rainAmount * 0.55, phys.safetyValveActive ? 0.85 : 0, phys.effInjector ? 0.45 : 0, sandersOn ? 0.4 : 0);
    this.meters.fireboxAux = Math.max(auxLive, this.meters.fireboxAux - dt * 1.4);
  }

  public dispose(): void {
    [this.fireboxSrc, this.windSrc, this.hissSrc, this.flangeOsc, this.flangeOsc2].forEach((n) => {
      try { n?.stop(); } catch { /* ignore */ }
    });
  }
}
