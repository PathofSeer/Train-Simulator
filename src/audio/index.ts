import { AcousticEnvironment, type AcousticZone } from './acoustics';
import { ChimeWhistle } from './whistle';
import { SteamLayers, type LayerBuffers } from './layers';
import { HighlandBagpipes } from './bagpipes';
import type { SteamPhysicsState } from '../train/physics';
import { clamp } from '../world/noise';
import { readStorageJSON, writeStorageJSON } from '../core/storage';

export interface AudioMixerSettings {
  master: number;
  steam: number;
  whistle: number;
  env: number;
  muted: boolean;
}

export interface AudioTelemetry {
  contextState: AudioContextState | 'locked';
  zone: AcousticZone;
  samplesLoaded: number;
  samplesTotal: number;
  chuff: number;
  railJoints: number;
  flange: number;
  whistleEcho: number;
  fireboxAux: number;
}

export interface AudioUpdateParams {
  dt: number;
  phys: SteamPhysicsState;
  whistlePull: number;    // 0 .. 1 variable pull depth
  inTunnel: boolean;
  onBridge: boolean;
  isCabCam: boolean;
  isTracksideCam: boolean;
  curvature: number;
  elevM: number;
  fireboxOpen: boolean;
  sandersOn: boolean;
  dopplerRatio?: number;
  rainAmount?: number;
  windStrength?: number;
}

const AUDIO_SAVE_KEY = 'highland_steam_1936_audio_v1';
const TOTAL_SAMPLES = 6;

const AUDIO_BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/audio/`;
const AUDIO_FILES: Array<[keyof LayerBuffers, string]> = [
  ['chuff', `${AUDIO_BASE}steam_chuff.wav`],
  ['firebox', `${AUDIO_BASE}firebox_loop.wav`],
  ['wind', `${AUDIO_BASE}wind_highland_loop.wav`],
  ['railClack', `${AUDIO_BASE}rail_clack.wav`],
  ['shovelCoal', `${AUDIO_BASE}shovel_coal.wav`],
  ['leverClank', `${AUDIO_BASE}lever_clank.wav`],
];

/**
 * Full Milestone 4 Layered Recorded/Hybrid Steam Soundscape Engine.
 *  - Safe iOS Safari / Chrome unlock on first user gesture
 *  - Smooth zero-click mute & visibilitychange fade-out
 *  - Persistent Master / Steam / Whistle / Environment mixer buses
 *  - Real-time Cab / Exterior / Viaduct / Tunnel acoustic environments
 */
export class SteamAudioEngine {
  public mixer: AudioMixerSettings = {
    master: 0.78,
    steam: 0.90,
    whistle: 0.85,
    env: 0.75,
    muted: false,
  };

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private steamBus: GainNode | null = null;
  private whistleBus: GainNode | null = null;
  private envBus: GainNode | null = null;
  private acoustics: AcousticEnvironment | null = null;
  private whistle: ChimeWhistle | null = null;
  private layers: SteamLayers | null = null;
  private buffers: LayerBuffers = {
    chuff: null, firebox: null, wind: null,
    railClack: null, shovelCoal: null, leverClank: null,
  };
  private samplesLoaded = 0;
  private unlocked = false;
  private loadingStarted = false;
  private lastZone: AcousticZone = 'CAB';
  private hidden = false;
  private paused = false;
  private pauseSuspendTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.loadMixer();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
  }

  private loadMixer(): void {
    const d = readStorageJSON<Partial<AudioMixerSettings>>(AUDIO_SAVE_KEY);
    if (!d) return;
    if (typeof d.master === 'number') this.mixer.master = clamp(d.master, 0, 1);
    if (typeof d.steam === 'number') this.mixer.steam = clamp(d.steam, 0, 1);
    if (typeof d.whistle === 'number') this.mixer.whistle = clamp(d.whistle, 0, 1);
    if (typeof d.env === 'number') this.mixer.env = clamp(d.env, 0, 1);
    if (typeof d.muted === 'boolean') this.mixer.muted = d.muted;
  }

  private saveMixer(): void {
    writeStorageJSON(AUDIO_SAVE_KEY, this.mixer);
  }

  public setMixer(patch: Partial<AudioMixerSettings>): void {
    this.mixer = { ...this.mixer, ...patch };
    this.saveMixer();
    this.applyBusGains();
  }

  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.applyBusGains();
    if (this.pauseSuspendTimer !== null) {
      clearTimeout(this.pauseSuspendTimer);
      this.pauseSuspendTimer = null;
    }
    if (paused) {
      this.whistle?.reset();
      this.bagpipes.stop(false);
      this.pauseSuspendTimer = setTimeout(() => {
        this.pauseSuspendTimer = null;
        if (this.paused && this.ctx?.state === 'running') {
          void this.ctx.suspend().catch(() => { /* ignore */ });
        }
      }, 140);
    } else if (!this.hidden && this.unlocked && this.ctx?.state === 'suspended') {
      void this.ctx.resume().catch(() => { /* ignore */ });
    }
  }

  private applyBusGains(): void {
    if (!this.ctx || !this.masterGain || !this.steamBus || !this.whistleBus || !this.envBus) return;
    const now = this.ctx.currentTime;
    const m = (this.mixer.muted || this.hidden || this.paused) ? 0 : this.mixer.master;
    this.masterGain.gain.setTargetAtTime(m, now, 0.04);
    this.steamBus.gain.setTargetAtTime(this.mixer.steam, now, 0.05);
    this.whistleBus.gain.setTargetAtTime(this.mixer.whistle, now, 0.05);
    this.envBus.gain.setTargetAtTime(this.mixer.env, now, 0.05);
  }

  private handleVisibility = (): void => {
    this.hidden = typeof document !== 'undefined' ? document.hidden : false;
    this.applyBusGains();
    if (this.ctx) {
      if (this.hidden && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => { /* ignore */ });
      } else if (!this.hidden && !this.paused && this.unlocked && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => { /* ignore */ });
      }
    }
  };

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended' && !this.hidden && !this.paused) {
        void this.ctx.resume().catch(() => { /* ignore */ });
      }
      return;
    }
    try {
      const g = globalThis as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const AC = g.AudioContext || g.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      if (ctx.state === 'suspended' && !this.hidden && !this.paused) {
        void ctx.resume().catch(() => { /* ignore */ });
      }
      this.ctx = ctx;

      // Soft master limiter to prevent clipping when chuff + whistle + tunnel reverb stack
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.008;
      comp.release.value = 0.14;

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = 0;
      comp.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      this.steamBus = ctx.createGain();
      this.whistleBus = ctx.createGain();
      this.envBus = ctx.createGain();

      // Viaduct rumble feeds envBus so muting Environment silences bridge rumble too
      this.acoustics = new AcousticEnvironment(ctx, comp, this.envBus);

      this.steamBus.connect(this.acoustics.input);
      this.envBus.connect(this.acoustics.input);
      this.whistleBus.connect(this.acoustics.input);

      this.whistle = new ChimeWhistle(ctx, this.whistleBus);
      this.layers = new SteamLayers(ctx, this.steamBus, this.envBus, this.buffers);

      this.unlocked = true;
      this.applyBusGains();

      if (!this.loadingStarted) {
        this.loadingStarted = true;
        void this.loadLocalWavAssets();
      }
    } catch {
      // Ignore if AudioContext blocked
    }
  }

  private async loadLocalWavAssets(): Promise<void> {
    if (!this.ctx) return;
    await Promise.all(
      AUDIO_FILES.map(async ([key, url]) => {
        try {
          const resp = await fetch(url);
          if (!resp.ok) return;
          const arr = await resp.arrayBuffer();
          if (!this.ctx) return;
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers[key] = decoded;
          this.samplesLoaded++;
          this.layers?.attachLoopBuffers(this.buffers);
        } catch {
          // Graceful procedural DSP fallback already active
        }
      })
    );
  }

  public playShovelCoal(): void {
    this.layers?.playShovelCoal();
  }

  public playLeverClank(pitch = 1.0): void {
    this.layers?.playLeverClank(pitch);
  }

  public playMailCatch(): void {
    this.layers?.playMailCatch();
  }

  public playStationArrivalFanfare(isPinpoint: boolean): void {
    this.layers?.playStationArrivalFanfare(isPinpoint);
  }

  private bagpipes = new HighlandBagpipes();
  public playBagpipes(): void {
    this.unlock();
    if (!this.ctx || !this.envBus) return;
    this.bagpipes.trigger(this.ctx, this.envBus, 10.5);
  }

  public reset(phys?: SteamPhysicsState): void {
    this.layers?.reset(phys);
    this.whistle?.reset();
    this.bagpipes.stop(true);
  }

  public update(p: AudioUpdateParams): void {
    const zone: AcousticZone = p.inTunnel
      ? 'TUNNEL'
      : p.onBridge
        ? 'VIADUCT'
        : p.isCabCam
          ? 'CAB'
          : 'EXTERIOR';
    this.lastZone = zone;

    if (!this.ctx || !this.acoustics || !this.whistle || !this.layers) return;

    this.acoustics.update(p.inTunnel, p.onBridge, p.isCabCam, p.phys.absSpeedMPH);
    const doppler = p.isTracksideCam ? (p.dopplerRatio ?? 1.0) : 1.0;
    this.whistle.update(p.dt, p.whistlePull, p.phys.boilerPSI, zone, doppler);
    this.layers.update(
      p.dt,
      p.phys,
      p.curvature,
      p.elevM,
      p.isCabCam,
      p.fireboxOpen,
      p.sandersOn,
      doppler,
      p.inTunnel ? 0 : (p.rainAmount ?? 0),
      p.windStrength ?? 0.45
    );
  }

  public getTelemetry(): AudioTelemetry {
    return {
      contextState: this.ctx ? this.ctx.state : 'locked',
      zone: this.lastZone,
      samplesLoaded: this.samplesLoaded,
      samplesTotal: TOTAL_SAMPLES,
      chuff: this.layers?.meters.chuff ?? 0,
      railJoints: this.layers?.meters.railJoints ?? 0,
      flange: this.layers?.meters.flange ?? 0,
      whistleEcho: this.whistle?.meter ?? 0,
      fireboxAux: this.layers?.meters.fireboxAux ?? 0,
    };
  }

  public dispose(): void {
    if (this.pauseSuspendTimer !== null) {
      clearTimeout(this.pauseSuspendTimer);
      this.pauseSuspendTimer = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibility);
    }
    this.bagpipes.dispose();
    this.acoustics?.dispose();
    this.whistle?.dispose();
    this.layers?.dispose();
    if (this.ctx) void this.ctx.close().catch(() => { /* ignore */ });
  }
}
