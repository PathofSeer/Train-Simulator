import { clamp } from '../world/noise';
import type { RouteData } from '../world/routeData';
import type {
  LevelDef,
  LevelScoreBreakdown,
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

    const alpha = Math.min(1, dt * 3.5);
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
}

export function resolveMedal(total: number, medals: LevelDef['medals'], failed: boolean): MedalId {
  if (failed) return 'none';
  if (total >= medals.gold) return 'gold';
  if (total >= medals.silver) return 'silver';
  if (total >= medals.bronze) return 'bronze';
  return 'none';
}

function buildCallumTip(
  weakest: ScoreCategory,
  input: ScoreRunInput,
): string {
  if (input.failed) {
    return "You sailed right past the platform! Start easing the air on at the 400 m board next run.";
  }
  if (weakest === 'stopAccuracy') {
    if (input.stopOffsetM < -2) {
      return `You pulled up ${Math.round(-input.stopOffsetM)} m past the mark—begin braking gently at the 400 m board.`;
    }
    return `You stopped ${Math.round(input.stopOffsetM)} m short—ease off the brake at 10 MPH and coast cleanly to the board.`;
  }
  if (weakest === 'punctuality') {
    const delta = input.elapsedSec - input.level.bookedTimeSec;
    if (delta > 0) {
      return `About ${Math.round(delta)} s behind the book—hold closer to the line limits along the open loch climb.`;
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
    return "Watch the 35 MPH viaduct board ahead—throttle down before the arches next time.";
  }
  if (input.overfireCount > 0) {
    return "Easy on the shovel—give the bright fire a breather between rounds so you don't smother her.";
  }
  return "Grand bit of engine driving! One more smooth run and you'll have the shed talking.";
}

export function scoreLevelRun(input: ScoreRunInput): LevelScoreBreakdown {
  const absOff = Math.abs(input.stopOffsetM);
  const stopFrac = absOff <= 2 ? 1 : absOff >= 25 ? 0 : 1 - (absOff - 2) / 23;
  const stopAccuracy = Math.round(stopFrac * 40);

  const timeDeltaSec = input.elapsedSec - input.level.bookedTimeSec;
  const absDelta = Math.abs(timeDeltaSec);
  const puncFrac = absDelta <= 15 ? 1 : absDelta >= 90 ? 0 : 1 - (absDelta - 15) / 75;
  const punctuality = Math.round(puncFrac * 20);

  const comfortPct = Math.round(clamp(input.comfortPct, 0, 100));
  const comfort = Math.round((comfortPct / 100) * 25);

  const discPenalty =
    input.overspeedSec * 0.5 +
    input.spadCount * 10 +
    (input.deerHit ? 8 : 0);
  const discipline = Math.round(clamp(15 - discPenalty, 0, 15));

  const total = input.failed ? 0 : clamp(stopAccuracy + punctuality + comfort + discipline, 0, 100);
  const medal = resolveMedal(total, input.level.medals, input.failed);

  const ratios: Array<[ScoreCategory, number]> = [
    ['stopAccuracy', stopAccuracy / 40],
    ['punctuality', punctuality / 20],
    ['comfort', comfort / 25],
    ['discipline', discipline / 15],
  ];
  ratios.sort((a, b) => a[1] - b[1]);
  const weakestCategory = ratios[0][0];
  const callumTip = buildCallumTip(weakestCategory, input);

  return {
    levelId: input.level.id,
    completed: !input.failed,
    failed: input.failed,
    failReason: input.failReason,
    total,
    medal,
    stopAccuracy,
    stopOffsetM: input.stopOffsetM,
    punctuality,
    timeDeltaSec,
    comfort,
    comfortPct,
    discipline,
    overspeedSec: input.overspeedSec,
    spadCount: input.spadCount,
    deerHit: input.deerHit,
    elapsedSec: input.elapsedSec,
    shovelsUsed: input.shovelsUsed,
    overfireCount: input.overfireCount,
    weakestCategory,
    callumTip,
  };
}

function resolveAnchor(
  level: LevelDef,
  route: RouteData,
  anchor: 'start' | 'end' | 'viaduct0' | 'abs',
): number {
  if (anchor === 'abs') return 0;
  if (anchor === 'viaduct0') return route.viaducts[0].sStart;
  const stId = anchor === 'start' ? level.startStationId : level.endStationId;
  const st = route.stations.find((x) => x.id === stId) ?? route.stations[0];
  return st.s;
}

export function resolveLevelSpeedZones(level: LevelDef, route: RouteData): ResolvedSpeedZone[] {
  return level.speedZones.map((z) => {
    const base = resolveAnchor(level, route, z.anchor);
    if (z.anchor === 'viaduct0') {
      return {
        sStart: route.viaducts[0].sStart + z.offsetStartM,
        sEnd: route.viaducts[0].sEnd + z.offsetEndM,
        limitMPH: z.limitMPH,
        reason: z.reason,
      };
    }
    return {
      sStart: base + z.offsetStartM,
      sEnd: base + z.offsetEndM,
      limitMPH: z.limitMPH,
      reason: z.reason,
    };
  });
}

export function resolveLevelSignals(level: LevelDef, route: RouteData): ResolvedSignal[] {
  return level.signals.map((sg) => {
    const base = resolveAnchor(level, route, sg.anchor);
    return { id: sg.id, label: sg.label, s: base + sg.offsetM, aspect: sg.aspect };
  });
}

export interface GradientStripSample {
  distM: number;
  gradePct: number;
  onBridge: boolean;
  isStop: boolean;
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
  for (let i = 0; i < steps; i++) {
    const distM = i * stepM;
    const sampleS = s + distM;
    const smp = route.sampleAtS(sampleS);
    const isStop = Math.abs(sampleS - endStationS) <= stepM * 0.6;
    out.push({
      distM,
      gradePct: smp.grade * 100,
      onBridge: smp.onBridge,
      isStop,
    });
  }
  return out;
}
