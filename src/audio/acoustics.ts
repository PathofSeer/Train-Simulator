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

interface ConvolverSlot {
  conv: ConvolverNode;
  wet: GainNode;
  connected: boolean;
  disconnectAt: number;
}

/**
 * Real-time acoustic environment crossfader for:
 *  - CAB: warm enclosed mahogany resonance, attenuated exterior wind
 *  - EXTERIOR (Chase/Trackside/Drone): crisp open air, wide valley ambience + Trackside Doppler
 *  - VIADUCT: hollow masonry bridge rumble & sharper rail deck resonance
 *  - TUNNEL: deep cavernous Ben Kestrel rock-bore reverb & booming low-mid reflections
 * Dynamically bypasses idle ConvolverNodes once their wet fade reaches silence.
 */
export class AcousticEnvironment {
  public readonly input: GainNode;
  public readonly dryGain: GainNode;
  public readonly eqLow: BiquadFilterNode;
  public readonly eqHigh: BiquadFilterNode;
  public readonly viaductRumbleGain: GainNode;
  public currentZone: AcousticZone = 'CAB';

  private destination: AudioNode;
  private slotCab: ConvolverSlot;
  private slotExt: ConvolverSlot;
  private slotTun: ConvolverSlot;
  private rumbleOsc: OscillatorNode;
  private ctx: AudioContext;

  constructor(ctx: AudioContext, destination: AudioNode, rumbleDestination: AudioNode = destination) {
    this.ctx = ctx;
    this.destination = destination;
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

    // 3 stereo convolution spaces (only active zone(s) stay connected in the audio graph)
    const convCab = ctx.createConvolver();
    convCab.buffer = buildImpulseResponse(ctx, 0.36, 3.8, 1800, [[0.012, 0.5], [0.029, 0.25]]);
    const wetCab = ctx.createGain();
    wetCab.gain.value = 0.28;
    convCab.connect(wetCab);
    this.slotCab = { conv: convCab, wet: wetCab, connected: false, disconnectAt: Infinity };

    const convExt = ctx.createConvolver();
    convExt.buffer = buildImpulseResponse(ctx, 1.45, 2.2, 1300, [[0.18, 0.35], [0.42, 0.24], [0.78, 0.14]]);
    const wetExt = ctx.createGain();
    wetExt.gain.value = 0.0;
    convExt.connect(wetExt);
    this.slotExt = { conv: convExt, wet: wetExt, connected: false, disconnectAt: Infinity };

    const convTun = ctx.createConvolver();
    convTun.buffer = buildImpulseResponse(ctx, 2.65, 1.55, 820, [[0.055, 0.6], [0.14, 0.48], [0.28, 0.32], [0.51, 0.2]]);
    const wetTun = ctx.createGain();
    wetTun.gain.value = 0.0;
    convTun.connect(wetTun);
    this.slotTun = { conv: convTun, wet: wetTun, connected: false, disconnectAt: Infinity };

    // Viaduct hollow masonry deck rumble generator (routed through envBus when supplied)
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
    this.viaductRumbleGain.connect(rumbleDestination);
    this.rumbleOsc.start();

    // Signal routing (start with ONLY the CAB convolver connected)
    this.input.connect(this.eqLow);
    this.eqLow.connect(this.eqHigh);
    this.eqHigh.connect(this.dryGain);
    this.dryGain.connect(destination);

    this.eqHigh.connect(this.slotCab.conv);
    this.slotCab.wet.connect(destination);
    this.slotCab.connected = true;
  }

  private setSlotTarget(slot: ConvolverSlot, targetGain: number, now: number, tc: number): void {
    if (targetGain > 0.001) {
      slot.disconnectAt = Infinity;
      if (!slot.connected) {
        slot.wet.gain.setValueAtTime(0, now);
        this.eqHigh.connect(slot.conv);
        slot.wet.connect(this.destination);
        slot.connected = true;
      }
      slot.wet.gain.setTargetAtTime(targetGain, now, tc);
    } else if (slot.connected) {
      slot.wet.gain.setTargetAtTime(0, now, tc);
      if (slot.disconnectAt === Infinity) {
        slot.disconnectAt = now + tc * 5;
      }
      if (now >= slot.disconnectAt) {
        try { this.eqHigh.disconnect(slot.conv); } catch { /* ignore */ }
        try { slot.wet.disconnect(); } catch { /* ignore */ }
        slot.connected = false;
        slot.disconnectAt = Infinity;
      }
    }
  }

  public getActiveConvolvers(): { cab: boolean; ext: boolean; tun: boolean } {
    return {
      cab: this.slotCab.connected,
      ext: this.slotExt.connected,
      tun: this.slotTun.connected,
    };
  }

  public get activeConvolverCount(): number {
    return (this.slotCab.connected ? 1 : 0)
      + (this.slotExt.connected ? 1 : 0)
      + (this.slotTun.connected ? 1 : 0);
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
      this.setSlotTarget(this.slotCab, 0.0, now, tc);
      this.setSlotTarget(this.slotExt, 0.0, now, tc);
      this.setSlotTarget(this.slotTun, 0.74, now, tc);
      this.viaductRumbleGain.gain.setTargetAtTime(0, now, tc);
    } else if (zone === 'VIADUCT') {
      this.eqLow.gain.setTargetAtTime(4.2, now, tc);
      this.eqHigh.frequency.setTargetAtTime(isCabCam ? 4200 : 7800, now, tc);
      this.dryGain.gain.setTargetAtTime(0.88, now, tc);
      this.setSlotTarget(this.slotCab, isCabCam ? 0.14 : 0.0, now, tc);
      this.setSlotTarget(this.slotExt, 0.32, now, tc);
      this.setSlotTarget(this.slotTun, 0.0, now, tc);
      const rAmt = Math.min(0.14, (speedMPH / 35) * 0.13);
      this.viaductRumbleGain.gain.setTargetAtTime(rAmt, now, tc);
      this.rumbleOsc.frequency.setTargetAtTime(46 + speedMPH * 0.65, now, 0.15);
    } else if (zone === 'CAB') {
      this.eqLow.gain.setTargetAtTime(2.6, now, tc);
      this.eqHigh.frequency.setTargetAtTime(2800, now, tc);
      this.dryGain.gain.setTargetAtTime(0.86, now, tc);
      this.setSlotTarget(this.slotCab, 0.30, now, tc);
      this.setSlotTarget(this.slotExt, 0.0, now, tc);
      this.setSlotTarget(this.slotTun, 0.0, now, tc);
      this.viaductRumbleGain.gain.setTargetAtTime(0, now, tc);
    } else {
      // EXTERIOR (Chase / Trackside / Drone)
      this.eqLow.gain.setTargetAtTime(0.5, now, tc);
      this.eqHigh.frequency.setTargetAtTime(9200, now, tc);
      this.dryGain.gain.setTargetAtTime(0.92, now, tc);
      this.setSlotTarget(this.slotCab, 0.0, now, tc);
      this.setSlotTarget(this.slotExt, 0.30, now, tc);
      this.setSlotTarget(this.slotTun, 0.0, now, tc);
      this.viaductRumbleGain.gain.setTargetAtTime(0, now, tc);
    }
    return zone;
  }

  public dispose(): void {
    try { this.rumbleOsc.stop(); } catch { /* ignore */ }
    for (const slot of [this.slotCab, this.slotExt, this.slotTun]) {
      if (slot.connected) {
        try { this.eqHigh.disconnect(slot.conv); } catch { /* ignore */ }
        try { slot.wet.disconnect(); } catch { /* ignore */ }
        slot.connected = false;
        slot.disconnectAt = Infinity;
      }
    }
  }
}
