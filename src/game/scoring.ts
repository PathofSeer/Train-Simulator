import { clamp, expLerpFactor, wrapMod } from '../world/noise';
import { computeSignedStationOffset } from '../world/operationsLogic';
import { createRouteSample, type RouteData } from '../world/routeData';
import type {
  LevelAnchor,
  LevelDef,
  LevelScoreBreakdown,
  RepByMedal,
  ResolvedSignal,
  ResolvedSpeedZone,
  ScoreCategory,
} from './levelTypes';
import type { MedalId } from '../career/runs';

/**
 * Smoothed passenger-comfort meter based on changes in acceleration (jerk).
 * Rewards feathering/easing off the brake just before coming to a stop.
 */
export class ComfortTracker {
  public scorePct = 100;
  private emaAccel = 0;
  private prevEmaAccel = 0;
  private primed = false;

  public reset(): void {
    this.scorePct = 100;
    this.emaAccel = 0;
    this.prevEmaAccel = 0;
    this.primed = false;
  }

  public step(dt: number, accelMs2: number, absSpeedMPH: number): number {
    if (dt <= 0) return this.scorePct;
    if (!this.primed) {
      this.emaAccel = accelMs2;
      this.prevEmaAccel = accelMs2;
      this.primed = true;
      return this.scorePct;
    }

    const alpha = expLerpFactor(3.5, dt);
    this.prevEmaAccel = this.emaAccel;
    this.emaAccel += (accelMs2 - this.emaAccel) * alpha;

    if (absSpeedMPH < 0.25 && Math.abs(accelMs2) < 0.05) {
      return this.scorePct;
    }

    const jerk = Math.abs(this.emaAccel - this.prevEmaAccel) / dt;
    if (jerk > 0.55) {
      this.scorePct = clamp(this.scorePct - (jerk - 0.55) * dt * 10.5, 0, 100);
    }

    // Hard final stopping decel penalises slamming to a halt instead of easing off
    if (absSpeedMPH > 0.15 && absSpeedMPH < 6 && accelMs2 < -0.55) {
      this.scorePct = clamp(this.scorePct - (-accelMs2 - 0.55) * dt * 18, 0, 100);
    }

    return this.scorePct;
  }
}

export interface ScoreRunInput {
  level: LevelDef;
  failed: boolean;
  failReason?: string;
  stopOffsetM: number;    // signed: + short, - past
  elapsedSec: number;
  comfortPct: number;     // 0..100
  overspeedSec: number;
  spadCount: number;
  deerHit: boolean;
  shovelsUsed: number;
  overfireCount: number;
  timeAllowanceSec?: number;
  blowOffSec?: number;
  masteryTier?: 'none' | 'driver' | 'manual';
  priorCompletions?: number;
  prevMedal?: MedalId;
  saluteCount?: number;
  mailCaught?: number;
}

export interface LevelRewardOptions {
  masteryTier?: 'none' | 'driver' | 'manual';
  priorCompletions?: number;
  prevMedal?: MedalId;
}

export const REPEAT_PAYOUT_SCALES = [1, 0.5, 0.25] as const;

export function resolveMedal(total: number, medals: LevelDef['medals'], failed: boolean): MedalId {
  if (failed) return 'none';
  if (total >= medals.gold) return 'gold';
  if (total >= medals.silver) return 'silver';
  if (total >= medals.bronze) return 'bronze';
  return 'none';
}

export const DEFAULT_REP_BY_MEDAL: RepByMedal = {
  gold: 40,
  silver: 25,
  bronze: 10,
  none: 0,
  fail: -15,
};

function medalPayoutFrac(medal: MedalId): number {
  return medal === 'gold' ? 1 : medal === 'silver' ? 0.65 : medal === 'bronze' ? 0.35 : 0;
}

export function computeLevelRewards(
  level: LevelDef,
  medal: MedalId,
  failed: boolean,
  opts?: LevelRewardOptions,
): { repDelta: number; poundsAwarded: number; masteryBonusPounds: number; repeatMultiplier: number } {
  const repTable = level.repByMedal ?? DEFAULT_REP_BY_MEDAL;
  if (failed) {
    return { repDelta: repTable.fail, poundsAwarded: 0, masteryBonusPounds: 0, repeatMultiplier: 1 };
  }
  const prior = Math.max(0, Math.floor(opts?.priorCompletions ?? 0));
  const repeatMultiplier = prior === 0 ? REPEAT_PAYOUT_SCALES[0] : prior === 1 ? REPEAT_PAYOUT_SCALES[1] : REPEAT_PAYOUT_SCALES[2];
  const prevMedal: MedalId = opts?.prevMedal ?? 'none';

  const bonus = level.rewardBonus ?? 0;
  const frac = medalPayoutFrac(medal);
  const prevFrac = medalPayoutFrac(prevMedal);
  const baseRepeatPounds = Math.round(bonus * frac * repeatMultiplier);
  const upgradeDeltaPounds = frac > prevFrac ? Math.round(bonus * (frac - prevFrac)) : 0;
  const preMasteryPounds = Math.max(baseRepeatPounds, upgradeDeltaPounds);

  const hasMastery = (opts?.masteryTier === 'driver' || opts?.masteryTier === 'manual') && medal !== 'none';
  const masteryBonusPounds = hasMastery ? Math.round(preMasteryPounds * 0.25) : 0;
  const poundsAwarded = preMasteryPounds + masteryBonusPounds;

  const baseRep = repTable[medal];
  const repDelta = medal === 'none'
    ? baseRep
    : Math.max(Math.round(baseRep * repeatMultiplier), Math.max(0, baseRep - repTable[prevMedal]));

  return { repDelta, poundsAwarded, masteryBonusPounds, repeatMultiplier };
}

function buildCallumTip(
  weakest: ScoreCategory,
  input: ScoreRunInput,
): string {
  if (input.failed) {
    if (input.failReason && /fusible plug/i.test(input.failReason)) {
      return "Your crown sheet ran dry and melted the fusible plug! Keep an eye on the sight glass and crack the injector early.";
    }
    return "You sailed right past the platform! Start easing the air on at the 400 m board next run.";
  }
  if (weakest === 'stopAccuracy') {
    if (input.stopOffsetM < -2) {
      return `You pulled up ${Math.round(-input.stopOffsetM)} m past the mark—begin braking gently at the 400 m board.`;
    }
    return `You stopped ${Math.round(input.stopOffsetM)} m short—ease off the brake at 10 MPH and coast cleanly to the board.`;
  }
  if (weakest === 'punctuality') {
    const allowance = input.timeAllowanceSec ?? 0;
    const effectiveElapsed = input.elapsedSec > input.level.bookedTimeSec
      ? Math.max(input.level.bookedTimeSec, input.elapsedSec - allowance)
      : input.elapsedSec;
    const delta = effectiveElapsed - input.level.bookedTimeSec;
    if (delta > 0) {
      return `About ${Math.round(delta)} s behind the book—hold closer to the posted limits along the open line.`;
    }
    return `About ${Math.round(-delta)} s early—ease back on the regulator and save your steam for the approach.`;
  }
  if (weakest === 'comfort') {
    return "Mind the passengers' teacups! Feather the air brake off just before the wheels stop turning.";
  }
  if (input.spadCount > 0) {
    return "You passed a danger board—mind the yellow caution arm and bring her down early.";
  }
  if (input.deerHit) {
    return "Next run, give the chime whistle a sharp blast (H) as soon as you spot the stag on the line.";
  }
  if (input.overspeedSec > 0.5) {
    const hasViaduct = input.level.speedZones.some((z) => z.anchor === 'viaduct0' || z.anchor === 'viaduct1');
    return hasViaduct
      ? "Watch the 35 MPH viaduct board ahead—throttle down before the arches next time."
      : "Watch the posted line speed boards ahead—ease the regulator before the limit drops.";
  }
  if (input.overfireCount > 0) {
    return "Easy on the shovel—give the bright fire a breather between rounds so you don't smother her.";
  }
  if ((input.blowOffSec ?? 0) > 6) {
    return "Your safety valves lifted with the damper open—trim the damper below 50% once you near 190 PSI to save steam.";
  }
  return "Grand bit of engine driving! One more smooth run and you'll have the shed talking.";
}

export function scoreLevelRun(input: ScoreRunInput): LevelScoreBreakdown {
  const absOff = Math.abs(input.stopOffsetM);
  const stopFrac = absOff <= 2 ? 1 : absOff >= 25 ? 0 : 1 - (absOff - 2) / 23;

  const allowance = input.timeAllowanceSec ?? 0;
  const effectiveElapsed = input.elapsedSec > input.level.bookedTimeSec
    ? Math.max(input.level.bookedTimeSec, input.elapsedSec - allowance)
    : input.elapsedSec;
  const timeDeltaSec = effectiveElapsed - input.level.bookedTimeSec;
  const absDelta = Math.abs(timeDeltaSec);
  const puncFrac = absDelta <= 15 ? 1 : absDelta >= 90 ? 0 : 1 - (absDelta - 15) / 75;

  const comfortPct = Math.round(clamp(input.comfortPct, 0, 100));
  const comfortFrac = comfortPct / 100;

  const blowOffSec = Math.max(0, input.blowOffSec ?? 0);
  const overfirePenalty = Math.min(6, Math.max(0, input.overfireCount) * 1.5);
  const blowOffPenalty = Math.min(4, Math.max(0, blowOffSec - 6) * 0.15);
  const discPenalty =
    input.overspeedSec * 0.5 +
    input.spadCount * 10 +
    (input.deerHit ? 8 : 0) +
    overfirePenalty +
    blowOffPenalty;
  const discFrac = clamp(15 - discPenalty, 0, 15) / 15;

  const sw = input.level.smoothWeight ?? 1;
  const pw = input.level.punctualityWeight ?? 1;
  const rawWeights: [number, number, number, number] = [40, 20 * pw, 25 * sw, 15];
  const wSum = rawWeights[0] + rawWeights[1] + rawWeights[2] + rawWeights[3];
  const exact = rawWeights.map((w) => (w / wSum) * 100);
  const maxes = exact.map((v) => Math.floor(v));
  let rem = 100 - (maxes[0] + maxes[1] + maxes[2] + maxes[3]);
  const order = [0, 1, 2, 3].sort((a, b) => (exact[b] - maxes[b]) - (exact[a] - maxes[a]));
  for (let i = 0; i < rem; i++) {
    maxes[order[i % 4]] += 1;
  }
  const [maxStop, maxPunctuality, maxComfort, maxDiscipline] = maxes;

  const stopAccuracy = Math.min(maxStop, Math.round(stopFrac * maxStop));
  const punctuality = Math.min(maxPunctuality, Math.round(puncFrac * maxPunctuality));
  const comfort = Math.min(maxComfort, Math.round(comfortFrac * maxComfort));
  const discipline = Math.min(maxDiscipline, Math.round(discFrac * maxDiscipline));

  const total = input.failed ? 0 : clamp(stopAccuracy + punctuality + comfort + discipline, 0, 100);
  const medal = resolveMedal(total, input.level.medals, input.failed);
  const { repDelta, poundsAwarded, masteryBonusPounds, repeatMultiplier } = computeLevelRewards(
    input.level,
    medal,
    input.failed,
    {
      masteryTier: input.masteryTier,
      priorCompletions: input.priorCompletions,
      prevMedal: input.prevMedal,
    },
  );

  const ratios: Array<[ScoreCategory, number]> = [
    ['stopAccuracy', stopFrac],
    ['punctuality', puncFrac],
    ['comfort', comfortFrac],
    ['discipline', discFrac],
  ];
  ratios.sort((a, b) => a[1] - b[1]);
  const weakestCategory = ratios[0][0];
  const callumTip = buildCallumTip(weakestCategory, input);

  const saluteCount = Math.max(0, Math.floor(input.saluteCount ?? 0));
  const saluteBonusRep = !input.failed ? saluteCount * 5 : 0;
  const mailCaught = Math.max(0, Math.floor(input.mailCaught ?? 0));
  const mailBonusPounds = !input.failed ? mailCaught * 25 : 0;
  const mailBonusRep = !input.failed ? mailCaught * 10 : 0;

  return {
    levelId: input.level.id,
    completed: !input.failed,
    failed: input.failed,
    failReason: input.failReason,
    total,
    medal,
    stopAccuracy,
    maxStop,
    stopOffsetM: input.stopOffsetM,
    punctuality,
    maxPunctuality,
    timeDeltaSec,
    comfort,
    maxComfort,
    comfortPct,
    discipline,
    maxDiscipline,
    overspeedSec: input.overspeedSec,
    spadCount: input.spadCount,
    deerHit: input.deerHit,
    elapsedSec: input.elapsedSec,
    shovelsUsed: input.shovelsUsed,
    overfireCount: input.overfireCount,
    weakestCategory,
    callumTip,
    repDelta: repDelta + saluteBonusRep + mailBonusRep,
    poundsAwarded: poundsAwarded + mailBonusPounds,
    blowOffSec,
    masteryTier: input.masteryTier ?? 'none',
    masteryBonusPounds,
    repeatMultiplier,
    saluteCount,
    saluteBonusRep,
    mailCaught,
    mailBonusPounds,
    mailBonusRep,
  };
}

function resolveAnchor(
  level: LevelDef,
  route: RouteData,
  anchor: LevelAnchor,
): number {
  if (anchor === 'abs') return 0;
  if (anchor === 'viaduct0') return route.viaducts[0].sStart;
  if (anchor === 'viaduct1') return (route.viaducts[1] ?? route.viaducts[0]).sStart;
  if (anchor === 'tunnel') return route.tunnel.sStart;
  if (anchor === 'harbour') return route.landmarks.harbourS;
  if (anchor === 'summit') return route.landmarks.summitS;
  const stId = anchor === 'start' ? level.startStationId : level.endStationId;
  const st = route.stations.find((x) => x.id === stId) ?? route.stations[0];
  return st.s;
}

export function resolveLevelSpeedZones(level: LevelDef, route: RouteData): ResolvedSpeedZone[] {
  const len = route.totalLength;
  return level.speedZones.map((z) => {
    if (z.anchor === 'viaduct0') {
      return {
        sStart: wrapMod(route.viaducts[0].sStart + z.offsetStartM, len),
        sEnd: wrapMod(route.viaducts[0].sEnd + z.offsetEndM, len),
        limitMPH: z.limitMPH,
        reason: z.reason,
      };
    }
    if (z.anchor === 'viaduct1') {
      const v = route.viaducts[1] ?? route.viaducts[0];
      return {
        sStart: wrapMod(v.sStart + z.offsetStartM, len),
        sEnd: wrapMod(v.sEnd + z.offsetEndM, len),
        limitMPH: z.limitMPH,
        reason: z.reason,
      };
    }
    if (z.anchor === 'tunnel') {
      return {
        sStart: wrapMod(route.tunnel.sStart + z.offsetStartM, len),
        sEnd: wrapMod(route.tunnel.sEnd + z.offsetEndM, len),
        limitMPH: z.limitMPH,
        reason: z.reason,
      };
    }
    const base = resolveAnchor(level, route, z.anchor);
    return {
      sStart: wrapMod(base + z.offsetStartM, len),
      sEnd: wrapMod(base + z.offsetEndM, len),
      limitMPH: z.limitMPH,
      reason: z.reason,
    };
  });
}

export function resolveLevelSignals(level: LevelDef, route: RouteData): ResolvedSignal[] {
  const len = route.totalLength;
  return level.signals.map((sg) => {
    const base = resolveAnchor(level, route, sg.anchor);
    return {
      id: sg.id,
      label: sg.label,
      s: wrapMod(base + sg.offsetM, len),
      aspect: sg.aspect,
      approachClearBelowMPH: sg.approachClearBelowMPH,
      approachClearDistM: sg.approachClearDistM,
    };
  });
}

export interface GradientStripSample {
  distM: number;
  gradePct: number;
  onBridge: boolean;
  isStop: boolean;
  inTunnel?: boolean;
}

/**
 * Sample route gradient for the next `rangeM` meters (default 1500 m) ahead of `s`.
 */
export function sampleGradientAhead(
  route: RouteData,
  s: number,
  endStationS: number,
  rangeM = 1500,
  steps = 15,
): GradientStripSample[] {
  const stepM = rangeM / steps;
  const out: GradientStripSample[] = [];
  const smp = createRouteSample();
  for (let i = 0; i < steps; i++) {
    const distM = i * stepM;
    const sampleS = wrapMod(s + distM, route.totalLength);
    route.sampleAtSInto(sampleS, smp);
    const isStop = Math.abs(computeSignedStationOffset(sampleS, endStationS, route.totalLength)) <= stepM * 0.6;
    out.push({
      distM,
      gradePct: smp.grade * 100,
      onBridge: smp.onBridge,
      isStop,
      inTunnel: smp.inTunnel,
    });
  }
  return out;
}
