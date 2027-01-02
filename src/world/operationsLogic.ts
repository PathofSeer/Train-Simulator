import { wrapMod } from './noise';

export type SignalAspect = 'green' | 'yellow' | 'red';

const MIN_PAY_DRIVE_RATIO = 0.6;
const MIN_PAY_DRIVE_M = 100;
const MISSED_STATION_OVERSHOOT_M = 400;
export const STOP_BOARD_LOCAL_Z = -9.0;

interface SpeedZoneLike {
  sStart: number;
  sEnd: number;
  limitMPH: number;
}

/**
 * Signed distance from current arc-length `s` to target station `targetS` along a closed loop.
 * Positive = short of the station; negative = past the station.
 */
export function computeSignedStationOffset(s: number, targetS: number, totalLength: number): number {
  const fwd = wrapMod(targetS - s, totalLength);
  const back = totalLength - fwd;
  return fwd <= back ? fwd : -back;
}

/**
 * Wrap-safe forward signal-crossing check shared by RailwayOperations and LevelRunner.
 */
export function detectSignalCrossing(
  prevS: number,
  currS: number,
  sigS: number,
  totalLength: number,
  speedMs: number,
  windowM = 60,
): boolean {
  if (speedMs <= 0.2) return false;
  const prevD = wrapMod(sigS - prevS, totalLength);
  const currD = wrapMod(sigS - currS, totalLength);
  return prevD < windowM && currD > totalLength - windowM;
}

/**
 * Format signed distance for timetable display (e.g. "4.14 km", "120 m", "12 m past").
 */
export function formatSignedStationDistance(signedOffsetM: number): string {
  if (signedOffsetM < -0.5) {
    return `${Math.round(-signedOffsetM)} m past`;
  }
  const m = Math.max(0, signedOffsetM);
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}

/**
 * Whether a completed station stop is eligible for Railway Pounds payout.
 */
export function isLegPayEligible(legTeleported: boolean, legDrivenM: number, legDistanceM: number): boolean {
  if (legTeleported) return false;
  return legDrivenM >= Math.max(MIN_PAY_DRIVE_M, legDistanceM * MIN_PAY_DRIVE_RATIO);
}

/**
 * Whether the train has passed sufficiently far beyond a station to count as missed.
 */
export function isMissedStation(signedOffsetM: number, legDistanceM: number): boolean {
  return legDistanceM > MISSED_STATION_OVERSHOOT_M && signedOffsetM < -MISSED_STATION_OVERSHOOT_M && signedOffsetM > -1200;
}

/**
 * Apply locomotive express speed bonus to open-line limits (>= 45 MPH) only.
 */
export function applySpeedBonus(baseLimitMPH: number, speedBonusMPH: number): number {
  if (speedBonusMPH <= 0 || baseLimitMPH < 45) return baseLimitMPH;
  return baseLimitMPH + speedBonusMPH;
}

/**
 * Resolve the effective posted speed limit at arc-length `sRaw` across wrapped zones,
 * applying any express locomotive speed bonus identically for HUD and level scoring.
 */
export function resolveSpeedLimitAtS(
  sRaw: number,
  zones: ReadonlyArray<SpeedZoneLike>,
  defaultLimitMPH: number,
  totalLength: number,
  speedBonusMPH = 0,
): number {
  const s = wrapMod(sRaw, totalLength);
  let limit = defaultLimitMPH;
  for (const z of zones) {
    const inZone = z.sStart <= z.sEnd
      ? (s >= z.sStart && s <= z.sEnd)
      : (s >= z.sStart || s <= z.sEnd);
    if (inZone && z.limitMPH < limit) limit = z.limitMPH;
  }
  return applySpeedBonus(limit, speedBonusMPH);
}

/**
 * Generate deduplicated 3D trackside speed-board specs matching active scripted level speed zones.
 */
export function buildScriptedSpeedBoardSpecs(
  zones: ReadonlyArray<SpeedZoneLike>,
  defaultLimitMPH: number,
  totalLength: number,
): Array<{ s: number; mph: number }> {
  const raw: Array<{ s: number; mph: number }> = [];
  for (const z of zones) {
    raw.push({ s: wrapMod(z.sStart - 5, totalLength), mph: z.limitMPH });
    const exitLimit = resolveSpeedLimitAtS(z.sEnd + 20, zones, defaultLimitMPH, totalLength, 0);
    if (exitLimit > z.limitMPH) {
      raw.push({ s: wrapMod(z.sEnd + 5, totalLength), mph: exitLimit });
    }
  }

  const dedup: Array<{ s: number; mph: number }> = [];
  for (const b of raw) {
    const existing = dedup.find((e) => Math.abs(computeSignedStationOffset(b.s, e.s, totalLength)) < 20);
    if (existing) {
      if (b.mph < existing.mph) existing.mph = b.mph;
    } else {
      dedup.push({ s: b.s, mph: b.mph });
    }
  }
  return dedup;
}

export interface HorizonMarker {
  kind: 'speed_drop' | 'viaduct' | 'tunnel' | 'mail' | 'signal' | 'stop';
  distM: number;
  label?: string;
  aspect?: 'green' | 'yellow' | 'red';
}

interface CollectHorizonInput {
  s: number;
  totalLength: number;
  speedZones: ReadonlyArray<SpeedZoneLike>;
  defaultLimitMPH: number;
  speedBonusMPH: number;
  viaducts: ReadonlyArray<{ sStart: number; sEnd: number }>;
  tunnelStartS: number;
  mailCatchers?: ReadonlyArray<{ s: number; label: string }>;
  upcomingSignal?: { distanceM: number; aspect: 'green' | 'yellow' | 'red' } | null;
  signedDistToStationM: number;
  rangeM?: number;
}

/**
 * Collect upcoming markers within `rangeM` (default 1500 m) ahead of `s` for the compact Horizon Ribbon.
 */
export function collectHorizonMarkers(input: CollectHorizonInput): HorizonMarker[] {
  const rangeM = input.rangeM ?? 1500;
  const total = input.totalLength;
  const markers: HorizonMarker[] = [];

  // Speed-limit drop points (with bonus parity)
  for (const z of input.speedZones) {
    const distM = wrapMod(z.sStart - input.s, total);
    if (distM <= 0 || distM > rangeM) continue;
    const prevLimit = resolveSpeedLimitAtS(z.sStart - 10, input.speedZones, input.defaultLimitMPH, total, input.speedBonusMPH);
    const nextLimit = applySpeedBonus(z.limitMPH, input.speedBonusMPH);
    if (nextLimit < prevLimit) {
      markers.push({ kind: 'speed_drop', distM, label: `▼${nextLimit}` });
    }
  }

  for (const v of input.viaducts) {
    const distM = wrapMod(v.sStart - input.s, total);
    if (distM > 0 && distM <= rangeM) {
      markers.push({ kind: 'viaduct', distM, label: 'V' });
    }
  }

  const tunDist = wrapMod(input.tunnelStartS - input.s, total);
  if (tunDist > 0 && tunDist <= rangeM) {
    markers.push({ kind: 'tunnel', distM: tunDist, label: 'T' });
  }

  if (input.mailCatchers) {
    for (const c of input.mailCatchers) {
      const distM = wrapMod(c.s - input.s, total);
      if (distM > 0 && distM <= rangeM) {
        markers.push({ kind: 'mail', distM, label: 'M' });
      }
    }
  }

  if (input.upcomingSignal && input.upcomingSignal.distanceM > 0 && input.upcomingSignal.distanceM <= rangeM) {
    markers.push({
      kind: 'signal',
      distM: input.upcomingSignal.distanceM,
      aspect: input.upcomingSignal.aspect,
    });
  }

  if (input.signedDistToStationM >= -60 && input.signedDistToStationM <= rangeM) {
    markers.push({
      kind: 'stop',
      distM: Math.max(0, input.signedDistToStationM),
      label: 'STOP',
    });
  }

  return markers;
}
