export type AcousticZone = 'CAB' | 'EXTERIOR' | 'VIADUCT' | 'TUNNEL';

function buildImpulseResponse(
  ctx: AudioContext,
  durationSec: number,
  decay: number,
  toneLP: number,
  earlyEchoes: Array<[number, number]>
): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * durationSec);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let lp = 0;
    const alpha = Math.min(1, toneLP / ctx.sampleRate * 6.28);
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      const n = (Math.random() * 2 - 1) * Math.pow(1 - t / durationSec, decay);
      lp += (n - lp) * alpha;
      out[i] = lp * 0.55;
    }
    for (const [delaySec, gain] of earlyEchoes) {
      const idx = Math.floor((delaySec + (ch === 1 ? 0.011 : 0)) * ctx.sampleRate);
      if (idx >= 0 && idx < len) out[idx] += gain * (ch === 1 ? -0.9 : 1);
    }
  }
  return buf;
}

/**
 * Real-time acoustic environment crossfader for:
 *  - CAB: warm enclosed mahogany resonance, attenuated exterior wind
 *  - EXTERIOR (Chase/Trackside/Drone): crisp open air, wide valley ambience + Trackside Doppler
 *  - VIADUCT: hollow masonry bridge rumble & sharper rail deck resonance
 *  - TUNNEL: deep cavernous Ben Kestrel rock-bore reverb & booming low-mid reflections
 */
export class AcousticEnvironment {
  public readonly input: GainNode;
  public readonly dryGain: GainNode;
  public readonly eqLow: BiquadFilterNode;
  public readonly eqHigh: BiquadFilterNode;
  public readonly viaductRumbleGain: GainNode;
  public currentZone: AcousticZone = 'CAB';

  private convCab: ConvolverNode;
  private convExt: ConvolverNode;
  private convTun: ConvolverNode;
  private wetCab: GainNode;
  private wetExt: GainNode;
  private wetTun: GainNode;
  private rumbleOsc: OscillatorNode;
  private ctx: AudioContext;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.input = ctx.createGain();

    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 180;
    this.eqLow.gain.value = 2;

    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'lowpass';
    this.eqHigh.frequency.value = 3400;
    this.eqHigh.Q.value = 0.7;

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0.85;

    // 3 real-time stereo convolution spaces
    this.convCab = ctx.createConvolver();
    this.convCab.buffer = buildImpulseResponse(ctx, 0.36, 3.8, 1800, [[0.012, 0.5], [0.029, 0.25]]);
    this.wetCab = ctx.createGain();
    this.wetCab.gain.value = 0.24;

    this.convExt = ctx.createConvolver();
    this.convExt.buffer = buildImpulseResponse(ctx, 1.45, 2.2, 1300, [[0.18, 0.35], [0.42, 0.24], [0.78, 0.14]]);
    this.wetExt = ctx.createGain();
    this.wetExt.gain.value = 0.08;

    this.convTun = ctx.createConvolver();
    this.convTun.buffer = buildImpulseResponse(ctx, 2.65, 1.55, 820, [[0.055, 0.6], [0.14, 0.48], [0.28, 0.32], [0.51, 0.2]]);
    this.wetTun = ctx.createGain();
    this.wetTun.gain.value = 0.0;

    // Viaduct hollow masonry deck rumble generator
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 140;
    this.viaductRumbleGain = ctx.createGain();
    this.viaductRumbleGain.gain.value = 0;
    this.rumbleOsc = ctx.createOscillator();
    this.rumbleOsc.type = 'sawtooth';
    this.rumbleOsc.frequency.value = 54;
    this.rumbleOsc.connect(rumbleFilter);
    rumbleFilter.connect(this.viaductRumbleGain);
    this.viaductRumbleGain.connect(destination);
    this.rumbleOsc.start();

    // Signal routing
    this.input.connect(this.eqLow);
    this.eqLow.connect(this.eqHigh);
    this.eqHigh.connect(this.dryGain);
    this.dryGain.connect(destination);

    this.eqHigh.connect(this.convCab);
    this.convCab.connect(this.wetCab);
    this.wetCab.connect(destination);

    this.eqHigh.connect(this.convExt);
    this.convExt.connect(this.wetExt);
    this.wetExt.connect(destination);

    this.eqHigh.connect(this.convTun);
    this.convTun.connect(this.wetTun);
    this.wetTun.connect(destination);
  }

  public update(inTunnel: boolean, onBridge: boolean, isCabCam: boolean, speedMPH: number): AcousticZone {
    const zone: AcousticZone = inTunnel
      ? 'TUNNEL'
      : onBridge
        ? 'VIADUCT'
        : isCabCam
          ? 'CAB'
          : 'EXTERIOR';
    this.currentZone = zone;

    const now = this.ctx.currentTime;
    const tc = 0.22;

    if (zone === 'TUNNEL') {
      this.eqLow.gain.setTargetAtTime(6.8, now, tc);
      this.eqHigh.frequency.setTargetAtTime(1650, now, tc);
      this.dryGain.gain.setTargetAtTime(0.68, now, tc);
      this.wetCab.gain.setTargetAtTime(0.06, now, tc);
      this.wetExt.gain.setTargetAtTime(0.05, now, tc);
      this.wetTun.gain.setTargetAtTime(0.72, now, tc);
      this.viaductRumbleGain.gain.setTargetAtTime(0, now, tc);
    } else if (zone === 'VIADUCT') {
      this.eqLow.gain.setTargetAtTime(4.2, now, tc);
      this.eqHigh.frequency.setTargetAtTime(isCabCam ? 4200 : 7800, now, tc);
      this.dryGain.gain.setTargetAtTime(0.88, now, tc);
      this.wetCab.gain.setTargetAtTime(isCabCam ? 0.16 : 0.0, now, tc);
      this.wetExt.gain.setTargetAtTime(0.32, now, tc);
      this.wetTun.gain.setTargetAtTime(0.04, now, tc);
      const rAmt = Math.min(0.14, (speedMPH / 35) * 0.13);
      this.viaductRumbleGain.gain.setTargetAtTime(rAmt, now, tc);
      this.rumbleOsc.frequency.setTargetAtTime(46 + speedMPH * 0.65, now, 0.15);
    } else if (zone === 'CAB') {
      this.eqLow.gain.setTargetAtTime(2.6, now, tc);
      this.eqHigh.frequency.setTargetAtTime(2800, now, tc);
      this.dryGain.gain.setTargetAtTime(0.86, now, tc);
      this.wetCab.gain.setTargetAtTime(0.28, now, tc);
      this.wetExt.gain.setTargetAtTime(0.04, now, tc);
      this.wetTun.gain.setTargetAtTime(0.0, now, tc);
      this.viaductRumbleGain.gain.setTargetAtTime(0, now, tc);
    } else {
      // EXTERIOR (Chase / Trackside / Drone)
      this.eqLow.gain.setTargetAtTime(0.5, now, tc);
      this.eqHigh.frequency.setTargetAtTime(9200, now, tc);
      this.dryGain.gain.setTargetAtTime(0.92, now, tc);
      this.wetCab.gain.setTargetAtTime(0.0, now, tc);
      this.wetExt.gain.setTargetAtTime(0.28, now, tc);
      this.wetTun.gain.setTargetAtTime(0.0, now, tc);
      this.viaductRumbleGain.gain.setTargetAtTime(0, now, tc);
    }
    return zone;
  }

  public dispose(): void {
    try { this.rumbleOsc.stop(); } catch { /* ignore */ }
  }
}
