import type { MedalId } from '../career/runs';
import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import type { SignalAspect } from '../world/operations';

export type LevelAnchor = 'start' | 'end' | 'viaduct0' | 'viaduct1' | 'tunnel' | 'harbour' | 'summit' | 'abs';

export interface LevelSpeedZoneDef {
  id: string;
  /** Arc-length start in meters relative to anchor (or absolute if anchor === 'abs'). */
  offsetStartM: number;
  /** Arc-length end in meters relative to anchor (or absolute if anchor === 'abs'). */
  offsetEndM: number;
  anchor: LevelAnchor;
  limitMPH: number;
  reason: string;
}

export interface LevelSignalDef {
  id: string;
  label: string;
  anchor: LevelAnchor;
  offsetM: number;
  aspect: SignalAspect;
  approachClearBelowMPH?: number;
  approachClearDistM?: number;
}

export interface LevelEventDef {
  id: 'deer' | 'piper' | 'snowdrift' | 'ghost' | 'aurora';
  s: number;
  description: string;
}

export interface LevelPromptDef {
  id: 'start' | 'limit' | 'whistle' | 'brake';
  text: string;
}

export interface RepByMedal {
  gold: number;
  silver: number;
  bronze: number;
  none: number;
  fail: number;
}

export interface MailCatcherDef {
  id: string;
  label: string;
  s: number;
  minMPH: number;
  maxMPH: number;
}

export interface LevelDef {
  id: string;
  title: string;
  subtitle: string;
  briefing: string;
  startStationId: string;
  endStationId: string;
  timePreset: TimeOfDayPreset;
  season: SeasonId;
  weather: WeatherPreset;
  massTons: number;
  bookedTimeSec: number;
  defaultLimitMPH: number;
  brakingBoardOffsetsM: number[];
  speedZones: LevelSpeedZoneDef[];
  signals: LevelSignalDef[];
  events: LevelEventDef[];
  prompts: LevelPromptDef[];
  mailCatchers?: MailCatcherDef[];
  medals: {
    bronze: number;
    silver: number;
    gold: number;
  };
  careerRunId?: 'school' | 'whisky' | 'doctor' | 'mail';
  rewardBonus?: number;
  repByMedal?: RepByMedal;
  smoothWeight?: number;
  punctualityWeight?: number;
  waterRefillAtFinish?: boolean;
  briefCallout?: string;
}

export type ScoreCategory = 'stopAccuracy' | 'punctuality' | 'comfort' | 'discipline';

export interface LevelScoreBreakdown {
  levelId: string;
  completed: boolean;
  failed: boolean;
  failReason?: string;
  total: number;
  medal: MedalId;
  stopAccuracy: number;   // 0..maxStop
  maxStop: number;
  stopOffsetM: number;    // signed: + short, - past
  punctuality: number;    // 0..maxPunctuality
  maxPunctuality: number;
  timeDeltaSec: number;   // signed: + late, - early
  comfort: number;        // 0..maxComfort
  maxComfort: number;
  comfortPct: number;     // 0..100
  discipline: number;     // 0..maxDiscipline
  maxDiscipline: number;
  overspeedSec: number;
  spadCount: number;
  deerHit: boolean;
  elapsedSec: number;
  shovelsUsed: number;
  overfireCount: number;
  weakestCategory: ScoreCategory;
  callumTip: string;
  repDelta?: number;
  poundsAwarded?: number;
  blowOffSec?: number;
  masteryTier?: 'none' | 'driver' | 'manual';
  masteryBonusPounds?: number;
  repeatMultiplier?: number;
  saluteCount?: number;
  saluteBonusRep?: number;
  mailCaught?: number;
  mailBonusPounds?: number;
  mailBonusRep?: number;
}

export interface ResolvedSpeedZone {
  sStart: number;
  sEnd: number;
  limitMPH: number;
  reason: string;
}

export interface ResolvedSignal {
  id: string;
  label: string;
  s: number;
  aspect: SignalAspect;
  approachClearBelowMPH?: number;
  approachClearDistM?: number;
}
