/**
 * Lightweight procedural Scottish Great Highland Bagpipes (drone + chanter melody)
 * drifting across Glenmore Stone Viaduct for the Sunrise Viaduct Piper moment!
 */
export class HighlandBagpipes {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private drones: OscillatorNode[] = [];
  private chanter: OscillatorNode | null = null;
  private active = false;
  private timer: number | null = null;
  private noteIdx = 0;

  // Classic Highland D-mixolydian / A-drone melody notes (Hz)
  private melody = [440, 493.88, 554.37, 493.88, 587.33, 554.37, 493.88, 440, 659.25, 587.33, 554.37, 493.88];

  public trigger(ctx: AudioContext, destination: AudioNode, durationSec = 9.5): void {
    if (this.active) return;
    this.active = true;
    this.ctx = ctx;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.065, ctx.currentTime + 1.4);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1450;
    lp.Q.value = 1.6;
    g.connect(lp);
    lp.connect(destination);
    this.masterGain = g;

    // Twin Highland drones (A2 & A3)
    this.drones = [110, 220].map((freq) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      const dg = ctx.createGain();
      dg.gain.value = 0.24;
      o.connect(dg);
      dg.connect(g);
      o.start();
      return o;
    });

    // Chanter voice
    const ch = ctx.createOscillator();
    ch.type = 'sawtooth';
    ch.frequency.value = this.melody[0];
    const cg = ctx.createGain();
    cg.gain.value = 0.42;
    ch.connect(cg);
    cg.connect(g);
    ch.start();
    this.chanter = ch;

    this.noteIdx = 0;
    this.timer = window.setInterval(() => {
      if (!this.chanter || !this.ctx) return;
      this.noteIdx = (this.noteIdx + 1) % this.melody.length;
      this.chanter.frequency.setTargetAtTime(this.melody[this.noteIdx], this.ctx.currentTime, 0.04);
    }, 520);

    window.setTimeout(() => this.stop(), durationSec * 1000);
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    const ctx = this.ctx;
    const g = this.masterGain;
    if (ctx && g) {
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.45);
    }
    const drones = this.drones;
    const ch = this.chanter;
    this.drones = [];
    this.chanter = null;
    window.setTimeout(() => {
      drones.forEach((d) => { try { d.stop(); } catch { /* ignore */ } });
      try { ch?.stop(); } catch { /* ignore */ }
      try { g?.disconnect(); } catch { /* ignore */ }
    }, 1100);
  }
}
