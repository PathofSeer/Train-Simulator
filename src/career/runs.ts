import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import { readStorageJSON, writeStorageJSON } from '../core/storage';

export interface UpgradeLevels {
  boiler: number;      // 0..3
  brakes: number;      // 0..3
  firebox: number;     // 0..3
  superheater: number; // 0..3
}

export type MedalId = 'none' | 'bronze' | 'silver' | 'gold';

export interface LocoSpec {
  id: string;
  name: string;
  wheelArr: string;
  cost: number;
  boilerHex: number;
  cabWoodHex: number;
  plateTitle: string;
  plateSub: string;
  desc: string;
  tractiveMul: number;
  gradeResistMul: number;
  brakeMul: number;
  efficiencyMul: number;
  speedBonusMPH: number;
}

export const LOCO_CATALOG: LocoSpec[] = [
  {
    id: 'highland42',
    name: 'Highland No. 42',
    wheelArr: '4-6-0 Mixed',
    cost: 0,
    boilerHex: 0x1e4d33,
    cabWoodHex: 0xffffff,
    plateTitle: 'HIGHLAND NO. 42',
    plateSub: 'CALEDONIAN • 1936',
    desc: 'Weathered Brunswick green workhorse — balanced across glen and pass.',
    tractiveMul: 1.0,
    gradeResistMul: 1.0,
    brakeMul: 1.0,
    efficiencyMul: 1.0,
    speedBonusMPH: 0,
  },
  {
    id: 'caledonian123',
    name: 'Caledonian Express No. 123',
    wheelArr: '4-4-0 Express',
    cost: 350,
    boilerHex: 0x3b6cb8,
    cabWoodHex: 0xebd2b0,
    plateTitle: 'NO. 123 EXPRESS',
    plateSub: 'PRUSSIAN BLUE • 1936',
    desc: 'Royal Prussian blue flyer with brisk acceleration & +10 MPH express clearance.',
    tractiveMul: 1.18,
    gradeResistMul: 0.96,
    brakeMul: 1.06,
    efficiencyMul: 1.05,
    speedBonusMPH: 10,
  },
  {
    id: 'bennevis88',
    name: 'Ben Nevis Mogul No. 88',
    wheelArr: '2-8-0 Freight',
    cost: 750,
    boilerHex: 0x9e2a28,
    cabWoodHex: 0xbaa089,
    plateTitle: 'NO. 88 MOGUL',
    plateSub: 'HIGHLAND FREIGHT',
    desc: 'Deep crimson mountain hauler — +35% grade pull & heavier Westinghouse brakes.',
    tractiveMul: 1.24,
    gradeResistMul: 1.35,
    brakeMul: 1.25,
    efficiencyMul: 0.98,
    speedBonusMPH: 0,
  },
  {
    id: 'sovereign1',
    name: 'Golden Sovereign No. 1',
    wheelArr: '4-6-2 Pacific',
    cost: 1400,
    boilerHex: 0x26262a,
    cabWoodHex: 0xf4dca8,
    plateTitle: 'NO. 1 SOVEREIGN',
    plateSub: 'FLAGSHIP PACIFIC',
    desc: 'Gloss black & gold-lined flagship — unmatched boiler efficiency & top speed.',
    tractiveMul: 1.34,
    gradeResistMul: 1.22,
    brakeMul: 1.28,
    efficiencyMul: 1.24,
    speedBonusMPH: 15,
  },
];

export interface UpgradeSpec {
  id: keyof UpgradeLevels;
  name: string;
  desc: string;
  tradeOff?: string;
  costs: [number, number, number];
}

export const UPGRADE_CATALOG: UpgradeSpec[] = [
  { id: 'boiler', name: 'Larger Boiler', desc: '+10 PSI safety valve & +12% steam generation per level.', tradeOff: '+6 t water mass & slower firebox warm-up (-12%/lvl).', costs: [120, 280, 550] },
  { id: 'brakes', name: 'Westinghouse Brakes', desc: '+14% braking force & +22% faster pipe release per level.', tradeOff: 'Sharper bite (+15%/lvl) — feather gently to keep comfort.', costs: [120, 280, 550] },
  { id: 'firebox', name: 'Efficient Firebox', desc: '-14% coal burn rate (Driver mode; Easy mode auto-fires).', tradeOff: 'Tighter overfire window (-3% bed, -10°F extra chill/lvl).', costs: [120, 280, 550] },
  { id: 'superheater', name: 'Superheater', desc: '+8% tractive effort & +7% high-speed steam efficiency per level.', tradeOff: 'Softer starts below 10 MPH (-6%/lvl condensate lag).', costs: [160, 360, 700] },
];

export interface CareerRunDef {
  id: 'free' | 'school' | 'whisky' | 'doctor' | 'mail';
  title: string;
  subtitle: string;
  briefing: string;
  timePreset: TimeOfDayPreset;
  season: SeasonId;
  weather: WeatherPreset;
  massTons: number;
  startStationId: string;
  startStationIdx: number;
  levelId?: string;
  rewardBonus: number;
  smoothWeight: number;
  punctualityWeight?: number;
  bookedTimeSec?: number;
}

export const CAREER_RUNS: CareerRunDef[] = [
  {
    id: 'free',
    title: 'Free Roam',
    subtitle: 'Open Line • All Seasons',
    briefing: 'Drive the entire 20.4 km Highland loop at your own pace with full timetable, Cairn Moor water stop, and natural moments.',
    timePreset: 'dawn',
    season: 'summer',
    weather: 'mist',
    massTons: 300,
    startStationId: 'braehead',
    startStationIdx: 0,
    rewardBonus: 0,
    smoothWeight: 1,
  },
  {
    id: 'school',
    title: 'The School Train',
    subtitle: 'Braehead → Glenmore • Autumn Mist',
    briefing: 'Morning scholars wait along the glen. Keep braking silky smooth—comfort carries extra weight on this scored run.',
    timePreset: 'dawn',
    season: 'autumn',
    weather: 'mist',
    massTons: 280,
    startStationId: 'braehead',
    startStationIdx: 0,
    levelId: 'glenmore_stopper',
    rewardBonus: 140,
    smoothWeight: 1.5,
  },
  {
    id: 'whisky',
    title: 'Whisky Freight',
    subtitle: 'Cairn Moor → Pinecrest • Dusk Autumn Rain',
    briefing: 'A heavy 380-ton cask haulage on slick wet rails! Use sanders and steady cutoff through Ben Kestrel Spiral Tunnel and Kestrel Gorge.',
    timePreset: 'dusk',
    season: 'autumn',
    weather: 'rain',
    massTons: 380,
    startStationId: 'cairn_moor',
    startStationIdx: 2,
    levelId: 'spiral_ascent',
    rewardBonus: 210,
    smoothWeight: 1.2,
  },
  {
    id: 'doctor',
    title: "The Doctor's Rush",
    subtitle: 'Kestrel Falls → Braehead • Dusk Rain',
    briefing: 'Rush the country doctor home on slick wet rails. Punctuality carries extra weight—sanders and steady nerves save minutes.',
    timePreset: 'dusk',
    season: 'autumn',
    weather: 'rain',
    massTons: 290,
    startStationId: 'kestrel_falls',
    startStationIdx: 4,
    levelId: 'harbour_loop',
    rewardBonus: 260,
    smoothWeight: 1.0,
    punctualityWeight: 1.35,
  },
  {
    id: 'mail',
    title: 'The Night Mail',
    subtitle: 'Pinecrest → Kestrel Falls • Midnight Express',
    briefing: 'Express midnight mail rake (340 t) on a tighter 4:10 schedule beneath the Northern Lights — push through the snowdrift and tame the 3.4% descent.',
    timePreset: 'night',
    season: 'winter',
    weather: 'snow',
    massTons: 340,
    startStationId: 'pinecrest',
    startStationIdx: 3,
    levelId: 'summit_descent',
    rewardBonus: 320,
    smoothWeight: 1.1,
    punctualityWeight: 1.4,
    bookedTimeSec: 250,
  },
];

export type MasteryTier = 'none' | 'driver' | 'manual';

export interface CareerSave {
  version: 2;
  pounds: number;
  completedStops: number;
  bestSmoothScore: number;
  violations: number;
  reputation: number;        // 0..1000
  medals: Record<string, MedalId>;
  bestScores: Record<string, number>;
  completionCounts: Record<string, number>;
  masteryBadges: Record<string, 'driver' | 'manual'>;
  pbTraces: Record<string, number[]>;
  discoveredMoments: string[];
  logEntries: string[];
  upgrades: UpgradeLevels;
  ownedLocos: string[];
  activeLocoId: string;
  seenPrompts: string[];
}

export const CAREER_V2_KEY = 'highland_steam_1936_save_v2';
export const LEGACY_CAREER_KEY = 'highland_steam_1936_career_v1';
export const LEGACY_OPS_KEY = 'highland_steam_1936_save_v1';
export const LEGACY_PROMPTS_KEY = 'highland_steam_1936_prompts_v1';
export const MAX_LOG_ENTRIES = 40;

const VALID_MEDALS = new Set<MedalId>(['none', 'bronze', 'silver', 'gold']);
const VALID_MOMENTS = new Set<string>(['deer', 'piper', 'snowdrift', 'ghost', 'aurora']);
const VALID_LOCO_IDS = new Set<string>(LOCO_CATALOG.map((l) => l.id));
const DEFAULT_LOG_ENTRY = '1936 — Signed on as driver on the Caledonian Heritage Line.';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function clampFiniteInt(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function defaultCareerSave(): CareerSave {
  return {
    version: 2,
    pounds: 100,
    completedStops: 0,
    bestSmoothScore: 0,
    violations: 0,
    reputation: 50,
    medals: {},
    bestScores: {},
    completionCounts: {},
    masteryBadges: {},
    pbTraces: {},
    discoveredMoments: [],
    logEntries: [DEFAULT_LOG_ENTRY],
    upgrades: { boiler: 0, brakes: 0, firebox: 0, superheater: 0 },
    ownedLocos: ['highland42'],
    activeLocoId: 'highland42',
    seenPrompts: [],
  };
}

export function sanitizeCareerSave(
  raw: unknown,
  legacyOps?: unknown,
  legacyPrompts?: unknown,
): CareerSave {
  const base = defaultCareerSave();
  const d = isRecord(raw) ? raw : {};
  const ops = isRecord(legacyOps) ? legacyOps : {};

  base.pounds = clampFiniteInt(
    d.pounds,
    0,
    1_000_000,
    clampFiniteInt(ops.pounds, 0, 1_000_000, base.pounds),
  );
  base.completedStops = clampFiniteInt(
    d.completedStops,
    0,
    1_000_000,
    clampFiniteInt(ops.completedStops, 0, 1_000_000, base.completedStops),
  );
  base.bestSmoothScore = clampFiniteInt(
    d.bestSmoothScore,
    0,
    100,
    clampFiniteInt(ops.bestSmoothScore, 0, 100, base.bestSmoothScore),
  );
  base.violations = clampFiniteInt(
    d.violations,
    0,
    1_000_000,
    clampFiniteInt(ops.violations, 0, 1_000_000, base.violations),
  );
  base.reputation = clampFiniteInt(d.reputation, 0, 1000, base.reputation);

  if (isRecord(d.medals)) {
    for (const [k, v] of Object.entries(d.medals)) {
      if (typeof v === 'string' && VALID_MEDALS.has(v as MedalId)) {
        base.medals[k] = v as MedalId;
      }
    }
  }

  if (isRecord(d.bestScores)) {
    for (const [k, v] of Object.entries(d.bestScores)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        base.bestScores[k] = Math.max(0, Math.min(100, Math.round(v)));
      }
    }
  }

  if (isRecord(d.completionCounts)) {
    for (const [k, v] of Object.entries(d.completionCounts)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        base.completionCounts[k] = Math.round(v);
      }
    }
  }

  if (isRecord(d.masteryBadges)) {
    for (const [k, v] of Object.entries(d.masteryBadges)) {
      if (v === 'driver' || v === 'manual') {
        base.masteryBadges[k] = v;
      }
    }
  }

  if (isRecord(d.pbTraces)) {
    for (const [k, v] of Object.entries(d.pbTraces)) {
      if (!Array.isArray(v)) continue;
      const clean: number[] = [];
      for (const item of v) {
        if (typeof item === 'number' && Number.isFinite(item) && item >= 0) {
          clean.push(Math.round(Math.min(30000, item) * 10) / 10);
          if (clean.length >= 150) break;
        }
      }
      if (clean.length >= 2) {
        base.pbTraces[k] = clean;
      }
    }
  }

  if (Array.isArray(d.discoveredMoments)) {
    const seen = new Set<string>();
    for (const m of d.discoveredMoments) {
      if (typeof m === 'string' && VALID_MOMENTS.has(m)) seen.add(m);
    }
    base.discoveredMoments = [...seen];
  }

  if (Array.isArray(d.logEntries)) {
    const cleanLogs = d.logEntries
      .filter((e): e is string => typeof e === 'string')
      .map((e) => e.trim())
      .filter((e) => e.length > 0);
    if (cleanLogs.length > 0) {
      base.logEntries = cleanLogs.slice(-MAX_LOG_ENTRIES);
    }
  }

  if (isRecord(d.upgrades)) {
    base.upgrades = {
      boiler: clampFiniteInt(d.upgrades.boiler, 0, 3, 0),
      brakes: clampFiniteInt(d.upgrades.brakes, 0, 3, 0),
      firebox: clampFiniteInt(d.upgrades.firebox, 0, 3, 0),
      superheater: clampFiniteInt(d.upgrades.superheater, 0, 3, 0),
    };
  }

  const owned = new Set<string>(['highland42']);
  if (Array.isArray(d.ownedLocos)) {
    for (const id of d.ownedLocos) {
      if (typeof id === 'string' && VALID_LOCO_IDS.has(id)) owned.add(id);
    }
  }
  base.ownedLocos = [...owned];

  if (typeof d.activeLocoId === 'string' && owned.has(d.activeLocoId)) {
    base.activeLocoId = d.activeLocoId;
  } else {
    base.activeLocoId = 'highland42';
  }

  const rawPrompts = Array.isArray(d.seenPrompts)
    ? d.seenPrompts
    : Array.isArray(legacyPrompts)
      ? legacyPrompts
      : [];
  const promptSet = new Set<string>();
  for (const p of rawPrompts) {
    if (typeof p === 'string') {
      const trimmed = p.trim();
      if (trimmed.length > 0) promptSet.add(trimmed);
    }
  }
  base.seenPrompts = [...promptSet];

  return base;
}

export function loadCareerSave(): CareerSave {
  const v2 = readStorageJSON<unknown>(CAREER_V2_KEY);
  if (isRecord(v2)) {
    return sanitizeCareerSave(v2);
  }
  const legacyCareer = readStorageJSON<unknown>(LEGACY_CAREER_KEY);
  const legacyOps = readStorageJSON<unknown>(LEGACY_OPS_KEY);
  const legacyPrompts = readStorageJSON<unknown>(LEGACY_PROMPTS_KEY);
  if (isRecord(legacyCareer) || isRecord(legacyOps) || Array.isArray(legacyPrompts)) {
    const migrated = sanitizeCareerSave(legacyCareer, legacyOps, legacyPrompts);
    saveCareer(migrated);
    return migrated;
  }
  return defaultCareerSave();
}

export function saveCareer(save: CareerSave): void {
  save.version = 2;
  if (save.logEntries.length > MAX_LOG_ENTRIES) {
    save.logEntries = save.logEntries.slice(-MAX_LOG_ENTRIES);
  }
  writeStorageJSON(CAREER_V2_KEY, save);
}

export function getActiveLoco(save: CareerSave): LocoSpec {
  return LOCO_CATALOG.find((l) => l.id === save.activeLocoId) ?? LOCO_CATALOG[0];
}

export interface DriverRank {
  title: string;
  minRep: number;
  discountPct: number;
}

const DRIVER_RANKS: DriverRank[] = [
  { title: 'Royal Mail Master', minRep: 600, discountPct: 20 },
  { title: 'Highland Express', minRep: 350, discountPct: 15 },
  { title: 'Shed Driver', minRep: 150, discountPct: 10 },
  { title: 'Relief Fireman', minRep: 0, discountPct: 0 },
];

export function getDriverRank(reputation: number): DriverRank {
  for (const r of DRIVER_RANKS) {
    if (reputation >= r.minRep) return r;
  }
  return DRIVER_RANKS[DRIVER_RANKS.length - 1];
}

export function getDiscountedCost(baseCost: number, reputation: number): number {
  if (baseCost <= 0) return 0;
  const rank = getDriverRank(reputation);
  return Math.round(baseCost * (1 - rank.discountPct / 100));
}
