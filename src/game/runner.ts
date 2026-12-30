import { wrapMod } from '../world/noise';
import type { RouteData } from '../world/routeData';
import type { SteamPhysicsState } from '../train/physics';
import { computeSignedStationOffset, resolveSpeedLimitAtS } from '../world/operationsLogic';
import type {
  LevelDef,
  LevelScoreBreakdown,
  MailCatcherDef,
  ResolvedSignal,
  ResolvedSpeedZone,
} from './levelTypes';
import type { MedalId, MasteryTier } from '../career/runs';
import {
  ComfortTracker,
  resolveLevelSignals,
  resolveLevelSpeedZones,
  scoreLevelRun,
} from './scoring';

export const PB_TRACE_STEP_SEC = 5.0;

/**
 * Pure helper interpolating Personal Best ghost distance ahead (m) and time delta (s, negative = ahead of PB).
 */
export function evaluatePbGhostPace(
  pbTrace: readonly number[] | undefined,
  elapsedSec: number,
  currentProgM: number,
): { pbDeltaSec: number | null; pbGhostDistAheadM: number | null } {
  if (!pbTrace || pbTrace.length < 2 || elapsedSec <= 0) {
    return { pbDeltaSec: null, pbGhostDistAheadM: null };
  }
  const fIdx = elapsedSec / PB_TRACE_STEP_SEC;
  const i0 = Math.min(pbTrace.length - 1, Math.floor(Math.max(0, fIdx)));
  const i1 = Math.min(pbTrace.length - 1, i0 + 1);
  const frac = i0 === i1 ? 0 : Math.max(0, Math.min(1, fIdx - i0));
  const ghostProgM = pbTrace[i0] + (pbTrace[i1] - pbTrace[i0]) * frac;
  const pbGhostDistAheadM = ghostProgM - currentProgM;

  let pbTimeAtCur = (pbTrace.length - 1) * PB_TRACE_STEP_SEC;
  if (currentProgM <= pbTrace[0]) {
    pbTimeAtCur = 0;
  } else {
    for (let i = 0; i < pbTrace.length - 1; i++) {
      const a = pbTrace[i];
      const b = pbTrace[i + 1];
      if (currentProgM <= b) {
        const span = Math.max(0.001, b - a);
        const t = Math.max(0, Math.min(1, (currentProgM - a) / span));
        pbTimeAtCur = (i + t) * PB_TRACE_STEP_SEC;
        break;
      }
    }
  }
  return { pbDeltaSec: elapsedSec - pbTimeAtCur, pbGhostDistAheadM };
}

export interface LevelHudSnapshot {
  levelId: string;
  title: string;
  elapsedSec: number;
  bookedTimeSec: number;
  paceDeltaSec: number | null;
  pbDeltaSec: number | null;
  pbGhostDistAheadM: number | null;
  comfortPct: number;
  comfortDropPulse: boolean;
  signedDistToFinishM: number;
  showApproachCountdown: boolean;
  activePrompt: { id: string; text: string } | null;
  mailApproach: { id: string; label: string; distM: number; minMPH: number; maxMPH: number; whistleTip: boolean } | null;
  shovelsUsed: number;
  overfireCount: number;
  finished: boolean;
  result: LevelScoreBreakdown | null;
}

export interface LevelRunnerCallbacks {
  onCallumSay(line: string): void;
  onPromptSeen(promptId: string): void;
  onFinish(result: LevelScoreBreakdown): void;
  onSignalAspect?(signalId: string, aspect: ResolvedSignal['aspect']): void;
  onWhistleSalute?(landmarkName: string): void;
  onMailCatch?(catcher: MailCatcherDef, withWhistleFlair: boolean): void;
}

export interface LevelModeContext {
  controlMode: 'easy' | 'driver';
  firemanMode: 'off' | 'advisory' | 'assisting';
  whistleHeld?: boolean;
}

export interface LevelRewardContext {
  priorCompletions?: number;
  prevMedal?: MedalId;
  pbTrace?: number[];
}

/**
 * Pure headless state machine for running a data-driven LevelDef
 * (works identically in browser and Node/tsx autopilot tests).
 */
export class LevelRunner {
  public readonly level: LevelDef;
  public readonly startS: number;
  public readonly endS: number;
  public readonly legLengthM: number;
  public readonly speedZones: ResolvedSpeedZone[];
  public readonly signals: ResolvedSignal[];
  public readonly comfort = new ComfortTracker();

  public elapsedSec = 0;
  public started = false;
  public finished = false;
  public result: LevelScoreBreakdown | null = null;
  public overspeedSec = 0;
  public blowOffSec = 0;
  public spadCount = 0;
  public deerHit = false;
  public deerCleared = false;
  public ghostDiscovered = false;
  public saluteCount = 0;
  public mailCaught = 0;

  private stopHoldSec = 0;
  private lastComfortRef = 100;
  private comfortPulseTimer = 0;
  private prevS: number | null = null;
  private spadSignalIds = new Set<string>();
  private calloutsDone = new Set<string>();
  private salutedLandmarks = new Set<string>();
  private caughtMailIds = new Set<string>();
  private whistledMailIds = new Set<string>();
  private readonly pbTrace?: readonly number[];
  private pbSamples: number[] = [0];
  private nextTraceSec = PB_TRACE_STEP_SEC;
  private readonly saluteLandmarks: Array<{ id: string; name: string; s: number }>;
  private seenPrompts: Set<string>;
  private activePrompt: { id: string; text: string } | null = null;
  private route: RouteData;
  private endPlatformLen: number;
  private endStationName: string;
  private speedBonusMPH = 0;
  private readonly priorCompletions: number;
  private readonly prevMedal: MedalId;
  private sawModeCtx = false;
  private usedEasyMode = false;
  private usedAssistingFireman = false;
  private readonly promptMap: Map<string, LevelDef['prompts'][number]>;
  private readonly deerEvt: LevelDef['events'][number] | undefined;
  private readonly hasGhostEvt: boolean;
  private readonly slowZone: ResolvedSpeedZone | undefined;

  constructor(
    level: LevelDef,
    route: RouteData,
    seenPrompts: Iterable<string> = [],
    rewardCtx?: LevelRewardContext,
  ) {
    this.level = level;
    this.route = route;
    const startSt = route.stations.find((x) => x.id === level.startStationId) ?? route.stations[0];
    const endSt = route.stations.find((x) => x.id === level.endStationId) ?? route.stations[1];
    this.startS = startSt.s;
    this.endS = endSt.s;
    this.legLengthM = wrapMod(this.endS - this.startS, route.totalLength);
    this.endPlatformLen = endSt.platformLen;
    this.endStationName = endSt.name;
    this.speedZones = resolveLevelSpeedZones(level, route);
    this.signals = resolveLevelSignals(level, route);
    this.seenPrompts = new Set(seenPrompts);
    this.priorCompletions = Math.max(0, Math.floor(rewardCtx?.priorCompletions ?? 0));
    this.prevMedal = rewardCtx?.prevMedal ?? 'none';
    this.pbTrace = rewardCtx?.pbTrace;
    this.promptMap = new Map(level.prompts.map((p) => [p.id, p]));
    this.deerEvt = level.events.find((e) => e.id === 'deer');
    this.hasGhostEvt = level.events.some((e) => e.id === 'ghost');
    this.slowZone = this.speedZones.find((z) => z.limitMPH > 20 && z.limitMPH <= 40);
    this.saluteLandmarks = [
      ...route.stations.map((st) => ({ id: `st_${st.id}`, name: st.name, s: st.s })),
      ...route.viaducts.map((v, i) => ({ id: `v_${i}`, name: v.name, s: v.sStart })),
      { id: 'harbour', name: 'Kestrel Harbour', s: route.landmarks.harbourS },
    ];
  }

  public getProgressTrace(): number[] {
    return [...this.pbSamples];
  }

  public setSpeedBonusMPH(bonus: number): void {
    this.speedBonusMPH = Math.max(0, bonus);
  }

  public getSpeedLimitMPH(s: number): number {
    return resolveSpeedLimitAtS(s, this.speedZones, this.level.defaultLimitMPH, this.route.totalLength, this.speedBonusMPH);
  }

  public reset(): void {
    this.elapsedSec = 0;
    this.started = false;
    this.finished = false;
    this.result = null;
    this.overspeedSec = 0;
    this.blowOffSec = 0;
    this.spadCount = 0;
    this.deerHit = false;
    this.deerCleared = false;
    this.ghostDiscovered = false;
    this.saluteCount = 0;
    this.mailCaught = 0;
    this.stopHoldSec = 0;
    this.lastComfortRef = 100;
    this.comfortPulseTimer = 0;
    this.prevS = null;
    this.sawModeCtx = false;
    this.usedEasyMode = false;
    this.usedAssistingFireman = false;
    this.spadSignalIds.clear();
    this.salutedLandmarks.clear();
    this.caughtMailIds.clear();
    this.whistledMailIds.clear();
    this.pbSamples = [0];
    this.nextTraceSec = PB_TRACE_STEP_SEC;
    const fresh = resolveLevelSignals(this.level, this.route);
    for (let i = 0; i < this.signals.length && i < fresh.length; i++) {
      this.signals[i].aspect = fresh[i].aspect;
    }
    this.calloutsDone.clear();
    this.activePrompt = null;
    this.comfort.reset();
  }

  private resolveMasteryTier(): MasteryTier {
    if (!this.sawModeCtx || this.usedEasyMode) return 'none';
    return this.usedAssistingFireman ? 'driver' : 'manual';
  }

  public recordSpad(signalId?: string): void {
    if (this.finished) return;
    if (signalId) {
      if (this.spadSignalIds.has(signalId)) return;
      this.spadSignalIds.add(signalId);
    }
    this.spadCount += 1;
  }

  public recordDeerHit(): void {
    if (!this.finished) this.deerHit = true;
  }

  public recordDeerCleared(): void {
    if (!this.finished) this.deerCleared = true;
  }

  public recordGhostDiscovered(): void {
    if (!this.finished) this.ghostDiscovered = true;
  }

  private getTimeAllowanceSec(): number {
    return this.ghostDiscovered && this.hasGhostEvt ? 40 : 0;
  }

  private callOnce(tag: string, line: string, cb: LevelRunnerCallbacks): void {
    if (this.calloutsDone.has(tag)) return;
    this.calloutsDone.add(tag);
    cb.onCallumSay(line);
  }

  public step(
    dt: number,
    phys: SteamPhysicsState,
    cb: LevelRunnerCallbacks,
    modeCtx?: LevelModeContext,
  ): LevelHudSnapshot {
    const total = this.route.totalLength;
    const prevS = this.prevS ?? phys.s;
    this.prevS = phys.s;
    const signedDist = computeSignedStationOffset(phys.s, this.endS, total);
    const limitMPH = this.getSpeedLimitMPH(phys.s);
    const deerEvt = this.deerEvt;
    const distToDeer = deerEvt ? computeSignedStationOffset(phys.s, deerEvt.s, total) : Infinity;

    if (!this.finished) {
      if (!this.started && (phys.distanceDrivenM > 0.5 || phys.absSpeedMPH > 0.4)) {
        this.started = true;
      }
      if (modeCtx) {
        this.sawModeCtx = true;
        if (modeCtx.controlMode === 'easy') this.usedEasyMode = true;
        if (modeCtx.firemanMode === 'assisting') this.usedAssistingFireman = true;
      }
      if (this.started) {
        this.elapsedSec += dt;
        const curProgForTrace = Math.max(0, Math.min(this.legLengthM, this.legLengthM - signedDist));
        while (this.elapsedSec >= this.nextTraceSec && this.pbSamples.length < 150) {
          this.pbSamples.push(Math.round(curProgForTrace * 10) / 10);
          this.nextTraceSec += PB_TRACE_STEP_SEC;
        }
        if (phys.safetyValveActive && phys.effDamper > 0.5) {
          this.blowOffSec += dt;
        }
      }

      // Approach-controlled scripted signals & deduplicated wrap-safe SPAD check
      for (const sig of this.signals) {
        const currD = wrapMod(sig.s - phys.s, total);
        if (
          sig.aspect === 'red'
          && sig.approachClearBelowMPH !== undefined
          && currD > 0
          && currD <= (sig.approachClearDistM ?? 420)
          && phys.absSpeedMPH < sig.approachClearBelowMPH
        ) {
          sig.aspect = 'yellow';
          cb.onSignalAspect?.(sig.id, 'yellow');
          this.callOnce(`sig_clear_${sig.id}`, `${sig.label} cleared to Caution — carry on carefully!`, cb);
        }
        const prevD = wrapMod(sig.s - prevS, total);
        const crossed = prevD < 60 && currD > total - 60 && phys.speedMs > 0.2;
        if (crossed && sig.aspect === 'red') {
          this.recordSpad(sig.id);
        }
      }

      const prevComfort = this.comfort.scorePct;
      this.comfort.step(dt, phys.accelMs2, phys.absSpeedMPH);
      if (this.comfort.scorePct < prevComfort - 0.1) {
        if (this.lastComfortRef - this.comfort.scorePct >= 1.5) {
          this.comfortPulseTimer = 0.65;
          this.lastComfortRef = this.comfort.scorePct;
        }
      } else {
        this.lastComfortRef = this.comfort.scorePct;
      }
      this.comfortPulseTimer = Math.max(0, this.comfortPulseTimer - dt);

      if (phys.absSpeedMPH > limitMPH + 3) {
        this.overspeedSec += dt;
      }

      // First-run contextual prompts (short, only when relevant, marked seen once cleared)
      this.activePrompt = null;
      const pick = (id: 'start' | 'whistle' | 'limit' | 'brake') => {
        if (this.seenPrompts.has(id)) return;
        const p = this.promptMap.get(id);
        if (p) this.activePrompt = p;
      };
      if (!this.started && phys.absSpeedMPH < 1.2) {
        pick('start');
      } else if (this.started && !this.seenPrompts.has('start')) {
        this.seenPrompts.add('start');
        cb.onPromptSeen('start');
      }

      if (!this.activePrompt && deerEvt && !this.deerCleared && !this.deerHit && distToDeer > 10 && distToDeer < 260) {
        pick('whistle');
      } else if (deerEvt && (this.deerCleared || this.deerHit || distToDeer < -30) && !this.seenPrompts.has('whistle')) {
        this.seenPrompts.add('whistle');
        cb.onPromptSeen('whistle');
      }

      const slowZone = this.slowZone;
      const distToSlow = slowZone ? computeSignedStationOffset(phys.s, slowZone.sStart, this.route.totalLength) : Infinity;
      if (!this.activePrompt && slowZone && distToSlow > -40 && distToSlow < 360) {
        pick('limit');
      } else if (slowZone && distToSlow < -200 && !this.seenPrompts.has('limit')) {
        this.seenPrompts.add('limit');
        cb.onPromptSeen('limit');
      }

      if (!this.activePrompt && signedDist > 120 && signedDist <= 460) {
        pick('brake');
      } else if (signedDist <= 40 && !this.seenPrompts.has('brake')) {
        this.seenPrompts.add('brake');
        cb.onPromptSeen('brake');
      }

      // Callum approach mentor callouts (leg-aware!)
      if (this.started && signedDist < 1050 && signedDist > 800) {
        this.callOnce('app_1000', `One kilometre to ${this.endStationName}, driver—mind the caution board ahead.`, cb);
      }
      if (this.started && signedDist <= 420 && signedDist > 260) {
        this.callOnce('app_400', "400 m board! Ease the air on smoothly and feather off before stopping.", cb);
      }
      if (this.started && slowZone && distToSlow > 40 && distToSlow < 260) {
        this.callOnce('slow_zone', `${slowZone.reason} coming up—hold her steady at ${slowZone.limitMPH} MPH.`, cb);
      }

      // Highland Whistle Salutes approaching stations, viaducts, and Kestrel Harbour (+5 Rep each, optional)
      if (this.started && modeCtx?.whistleHeld) {
        const progressedM = wrapMod(phys.s - this.startS, total);
        for (const lm of this.saluteLandmarks) {
          if (this.salutedLandmarks.has(lm.id)) continue;
          if (lm.id === `st_${this.level.startStationId}` && progressedM < 300) continue;
          const distLm = computeSignedStationOffset(phys.s, lm.s, total);
          if (distLm > 0 && distLm <= 180) {
            this.salutedLandmarks.add(lm.id);
            this.saluteCount += 1;
            cb.onWhistleSalute?.(lm.name);
          }
        }
      }

      // 1936 Royal Mail TPO Catchers (optional positive mid-leg hook; zero miss penalty)
      let mailApproach: LevelHudSnapshot['mailApproach'] = null;
      const catchers = this.level.mailCatchers;
      if (catchers && catchers.length > 0) {
        let bestDist = Infinity;
        for (const c of catchers) {
          if (this.caughtMailIds.has(c.id)) continue;
          const distM = computeSignedStationOffset(phys.s, c.s, total);
          const prevDist = computeSignedStationOffset(prevS, c.s, total);
          if (distM > 0 && distM <= 180 && modeCtx?.whistleHeld) {
            this.whistledMailIds.add(c.id);
          }
          if (distM > 0 && distM <= 280 && distM < bestDist) {
            bestDist = distM;
            mailApproach = {
              id: c.id,
              label: c.label,
              distM,
              minMPH: c.minMPH,
              maxMPH: c.maxMPH,
              whistleTip: modeCtx?.controlMode === 'driver',
            };
          }
          if (this.started && prevDist > 0 && distM <= 0 && (prevDist - distM) < 80 && phys.speedMs > 0.2) {
            const inWindow = phys.absSpeedMPH >= c.minMPH && phys.absSpeedMPH <= c.maxMPH;
            const whistled = this.whistledMailIds.has(c.id);
            const isDriver = modeCtx?.controlMode === 'driver';
            const caught = isDriver ? (inWindow || (whistled && phys.absSpeedMPH >= 8)) : inWindow;
            if (caught) {
              this.caughtMailIds.add(c.id);
              this.mailCaught += 1;
              cb.onMailCatch?.(c, whistled);
            }
          }
        }
      }

      // Fusible plug fail condition (crown sheet ran dry with hot fire)
      const timeAllowanceSec = this.getTimeAllowanceSec();
      const masteryTier = this.resolveMasteryTier();
      if (phys.fusiblePlugBlown) {
        this.finished = true;
        this.result = scoreLevelRun({
          level: this.level,
          failed: true,
          failReason: 'Fusible plug melted — boiler crown sheet ran dry!',
          stopOffsetM: signedDist,
          elapsedSec: this.elapsedSec,
          comfortPct: this.comfort.scorePct,
          overspeedSec: this.overspeedSec,
          spadCount: this.spadCount,
          deerHit: this.deerHit,
          shovelsUsed: phys.shovelCount,
          overfireCount: phys.overfireCount,
          blowOffSec: this.blowOffSec,
          masteryTier,
          priorCompletions: this.priorCompletions,
          prevMedal: this.prevMedal,
          timeAllowanceSec,
          saluteCount: this.saluteCount,
          mailCaught: this.mailCaught,
        });
        cb.onCallumSay(this.result.callumTip);
        cb.onFinish(this.result);
      } else if (this.started && signedDist < -400 && signedDist > -1200) {
        this.finished = true;
        this.result = scoreLevelRun({
          level: this.level,
          failed: true,
          failReason: `Overshot ${this.endStationName} (>400 m past)`,
          stopOffsetM: signedDist,
          elapsedSec: this.elapsedSec,
          comfortPct: this.comfort.scorePct,
          overspeedSec: this.overspeedSec,
          spadCount: this.spadCount,
          deerHit: this.deerHit,
          shovelsUsed: phys.shovelCount,
          overfireCount: phys.overfireCount,
          blowOffSec: this.blowOffSec,
          masteryTier,
          priorCompletions: this.priorCompletions,
          prevMedal: this.prevMedal,
          timeAllowanceSec,
          saluteCount: this.saluteCount,
          mailCaught: this.mailCaught,
        });
        cb.onCallumSay(this.result.callumTip);
        cb.onFinish(this.result);
      } else if (
        this.started &&
        signedDist >= -Math.max(45, this.endPlatformLen * 0.56) &&
        signedDist <= 28 &&
        phys.absSpeedMPH < 0.85
      ) {
        this.stopHoldSec += dt;
        if (this.stopHoldSec >= 1.5) {
          this.finished = true;
          const finalProgM = Math.max(0, Math.min(this.legLengthM, this.legLengthM - signedDist));
          if (this.pbSamples.length < 150) {
            this.pbSamples.push(Math.round(finalProgM * 10) / 10);
          }
          this.result = scoreLevelRun({
            level: this.level,
            failed: false,
            stopOffsetM: signedDist,
            elapsedSec: this.elapsedSec,
            comfortPct: this.comfort.scorePct,
            overspeedSec: this.overspeedSec,
            spadCount: this.spadCount,
            deerHit: this.deerHit,
            shovelsUsed: phys.shovelCount,
            overfireCount: phys.overfireCount,
            blowOffSec: this.blowOffSec,
            masteryTier,
            priorCompletions: this.priorCompletions,
            prevMedal: this.prevMedal,
            timeAllowanceSec,
            saluteCount: this.saluteCount,
            mailCaught: this.mailCaught,
          });
          cb.onCallumSay(this.result.callumTip);
          cb.onFinish(this.result);
        }
      } else {
        this.stopHoldSec = Math.max(0, this.stopHoldSec - dt);
      }

      const allowance = this.getTimeAllowanceSec();
      const currentProgM = Math.max(0, Math.min(this.legLengthM, this.legLengthM - signedDist));
      const progress = Math.max(0, Math.min(1, currentProgM / Math.max(1, this.legLengthM)));
      const paceDeltaSec = this.started && this.elapsedSec >= 8
        ? this.elapsedSec - (this.level.bookedTimeSec + allowance) * progress
        : null;
      const pbPace = this.started
        ? evaluatePbGhostPace(this.pbTrace, this.elapsedSec, currentProgM)
        : { pbDeltaSec: null, pbGhostDistAheadM: null };

      return {
        levelId: this.level.id,
        title: this.level.title,
        elapsedSec: this.elapsedSec,
        bookedTimeSec: this.level.bookedTimeSec,
        paceDeltaSec,
        pbDeltaSec: pbPace.pbDeltaSec,
        pbGhostDistAheadM: pbPace.pbGhostDistAheadM,
        comfortPct: Math.round(this.comfort.scorePct),
        comfortDropPulse: this.comfortPulseTimer > 0,
        signedDistToFinishM: signedDist,
        showApproachCountdown: this.started && signedDist <= 500,
        activePrompt: this.activePrompt,
        mailApproach,
        shovelsUsed: phys.shovelCount,
        overfireCount: phys.overfireCount,
        finished: this.finished,
        result: this.result,
      };
    }

    const allowance = this.getTimeAllowanceSec();
    const currentProgM = Math.max(0, Math.min(this.legLengthM, this.legLengthM - signedDist));
    const progress = Math.max(0, Math.min(1, currentProgM / Math.max(1, this.legLengthM)));
    const paceDeltaSec = this.started && this.elapsedSec >= 8
      ? this.elapsedSec - (this.level.bookedTimeSec + allowance) * progress
      : null;
    const pbPace = this.started
      ? evaluatePbGhostPace(this.pbTrace, this.elapsedSec, currentProgM)
      : { pbDeltaSec: null, pbGhostDistAheadM: null };

    return {
      levelId: this.level.id,
      title: this.level.title,
      elapsedSec: this.elapsedSec,
      bookedTimeSec: this.level.bookedTimeSec,
      paceDeltaSec,
      pbDeltaSec: pbPace.pbDeltaSec,
      pbGhostDistAheadM: pbPace.pbGhostDistAheadM,
      comfortPct: Math.round(this.comfort.scorePct),
      comfortDropPulse: this.comfortPulseTimer > 0,
      signedDistToFinishM: signedDist,
      showApproachCountdown: this.started && signedDist <= 500,
      activePrompt: this.activePrompt,
      mailApproach: null,
      shovelsUsed: phys.shovelCount,
      overfireCount: phys.overfireCount,
      finished: this.finished,
      result: this.result,
    };
  }
}
