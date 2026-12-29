import type { AcousticZone } from './acoustics';

/**
 * Variable-Pull Scottish Highland Chime Whistle with Stereo Multi-Tap Valley Echo.
 *  - Partial cord pull (0.15..0.55): soft breathy steam quill
 *  - Full cord pull (0.55..1.0 / key H / HUD button): full resonant 3-tone Highland chord (G4-B4-D5)
 *  - Live boiler PSI modulates pitch & brightness realistically
 *  - Outdoor blasts ring across glens via stereo feedback delay + low-pass damping
 */
export class ChimeWhistle {
  public meter = 0;

  private ctx: AudioContext;
  private dryGain: GainNode;
  private mainGain: GainNode;
  private breathGain: GainNode;
  private filter: BiquadFilterNode;
  private oscs: OscillatorNode[] = [];
  private baseFreqs = [392.0, 493.88, 587.33]; // Warm G4-B4-D5 Caledonian chime chord
  private echoSend: GainNode;
  private echoFbL: GainNode;
  private echoFbR: GainNode;
  private echoLpL: BiquadFilterNode;
  private echoLpR: BiquadFilterNode;
  private breathSrc: AudioBufferSourceNode;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.mainGain = ctx.createGain();
    this.mainGain.gain.value = 0;

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 1600;
    this.filter.Q.value = 1.4;

    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0.85;

    const gains = [0.55, 0.28, 0.36];
    this.baseFreqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 1 ? 'triangle' : 'sawtooth';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = gains[i];
      osc.connect(g);
      g.connect(this.filter);
      osc.start();
      this.oscs.push(osc);
    });

    // Breathy steam quill noise layer
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.breathSrc = ctx.createBufferSource();
    this.breathSrc.buffer = buf;
    this.breathSrc.loop = true;
    const bFilter = ctx.createBiquadFilter();
    bFilter.type = 'bandpass';
    bFilter.frequency.value = 1850;
    bFilter.Q.value = 0.9;
    this.breathGain = ctx.createGain();
    this.breathGain.gain.value = 0;
    this.breathSrc.connect(bFilter);
    bFilter.connect(this.breathGain);
    this.breathGain.connect(this.mainGain);
    this.breathSrc.start();

    this.filter.connect(this.mainGain);
    this.mainGain.connect(this.dryGain);
    this.dryGain.connect(destination);

    // Stereo Multi-Tap Valley Echo Delay Network (low-pass damping inside feedback loop!)
    this.echoSend = ctx.createGain();
    this.echoSend.gain.value = 0.45;
    this.echoLpL = ctx.createBiquadFilter();
    this.echoLpL.type = 'lowpass';
    this.echoLpL.frequency.value = 1350;
    this.echoLpL.Q.value = 0.7;
    this.echoLpR = ctx.createBiquadFilter();
    this.echoLpR.type = 'lowpass';
    this.echoLpR.frequency.value = 1350;
    this.echoLpR.Q.value = 0.7;

    const delayL = ctx.createDelay(2.0);
    delayL.delayTime.value = 0.44;
    const delayR = ctx.createDelay(2.0);
    delayR.delayTime.value = 0.67;

    this.echoFbL = ctx.createGain();
    this.echoFbL.gain.value = 0.44;
    this.echoFbR = ctx.createGain();
    this.echoFbR.gain.value = 0.38;

    const panL = ctx.createStereoPanner();
    panL.pan.value = -0.65;
    const panR = ctx.createStereoPanner();
    panR.pan.value = 0.65;

    this.mainGain.connect(this.echoSend);
    this.echoSend.connect(delayL);
    this.echoSend.connect(delayR);
    delayL.connect(this.echoLpL);
    this.echoLpL.connect(this.echoFbL);
    this.echoFbL.connect(delayR); // ping-pong glen reflections darken per bounce
    delayR.connect(this.echoLpR);
    this.echoLpR.connect(this.echoFbR);
    this.echoFbR.connect(delayL);

    delayL.connect(panL);
    delayR.connect(panR);
    panL.connect(destination);
    panR.connect(destination);
  }

  public update(dt: number, pullDepth: number, boilerPSI: number, zone: AcousticZone, dopplerRatio = 1.0): void {
    const now = this.ctx.currentTime;
    const p = Math.max(0, Math.min(1, pullDepth));
    const psiRatio = Math.max(0.75, Math.min(1.12, 0.88 + (boilerPSI / 195) * 0.16));

    // Partial pull = airy quill, full pull = booming resonant chord
    const toneLevel = p < 0.04 ? 0 : Math.pow(p, 1.35) * 0.24 * Math.min(1.1, boilerPSI / 140);
    const breathLevel = p < 0.04 ? 0 : (0.04 + (1 - Math.abs(p - 0.35)) * 0.04) * Math.min(1, p * 2.5);

    this.mainGain.gain.setTargetAtTime(toneLevel, now, p > 0.04 ? 0.045 : 0.09);
    this.breathGain.gain.setTargetAtTime(breathLevel, now, 0.04);
    this.filter.frequency.setTargetAtTime(880 + p * 1450, now, 0.06);

    const pitchScale = psiRatio * dopplerRatio * (0.97 + p * 0.04);
    this.oscs.forEach((osc, i) => {
      osc.frequency.setTargetAtTime(this.baseFreqs[i] * pitchScale, now, 0.05);
    });

    // Valley echo swells outdoors, softens in cab, trims in tunnel (convTun supplies rock-bore reverb)
    const echoAmt = zone === 'EXTERIOR' ? 0.58 : zone === 'VIADUCT' ? 0.52 : zone === 'TUNNEL' ? 0.16 : 0.22;
    this.echoSend.gain.setTargetAtTime(echoAmt, now, 0.25);
    const lpFreq = zone === 'TUNNEL' ? 950 : 1380;
    this.echoLpL.frequency.setTargetAtTime(lpFreq, now, 0.25);
    this.echoLpR.frequency.setTargetAtTime(lpFreq, now, 0.25);

    // Smooth telemetry decay so echo tail reads visibly on the meter!
    const targetM = p > 0.04 ? p : Math.max(0, this.meter - dt * 0.42);
    this.meter = Math.max(0, Math.min(1, targetM));
  }

  public reset(): void {
    const now = this.ctx.currentTime;
    this.mainGain.gain.setTargetAtTime(0, now, 0.03);
    this.breathGain.gain.setTargetAtTime(0, now, 0.03);
    this.meter = 0;
  }

  public dispose(): void {
    this.oscs.forEach((o) => { try { o.stop(); } catch { /* ignore */ } });
    try { this.breathSrc.stop(); } catch { /* ignore */ }
  }
}
