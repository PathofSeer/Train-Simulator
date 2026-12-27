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
    subtitle: 'Cairn Moor → Pinecrest • Golden Hour',
    briefing: 'A heavy 360-ton cask haulage! Master your cutoff through Ben Kestrel Spiral Tunnel and across Kestrel Gorge Viaduct.',
    timePreset: 'golden',
    season: 'spring',
    weather: 'clear',
    massTons: 360,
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
    subtitle: 'Pinecrest → Kestrel Falls • Winter Snow',
    briefing: 'Midnight mail express beneath the Northern Lights. Push through the summit snowdrift and ride the 3.4% brake descent.',
    timePreset: 'night',
    season: 'winter',
    weather: 'snow',
    massTons: 320,
    startStationId: 'pinecrest',
    startStationIdx: 3,
    levelId: 'summit_descent',
    rewardBonus: 320,
    smoothWeight: 1.1,
  },
];

export interface CareerSave {
  reputation: number;        // 0..1000
  medals: Record<string, MedalId>;
  bestScores: Record<string, number>;
  discoveredMoments: string[];
  logEntries: string[];
  upgrades: UpgradeLevels;
  ownedLocos: string[];
  activeLocoId: string;
}

const CAREER_KEY = 'highland_steam_1936_career_v1';

export function defaultCareerSave(): CareerSave {
  return {
    reputation: 50,
    medals: {},
    bestScores: {},
    discoveredMoments: [],
    logEntries: ['1936 — Signed on as driver on the Caledonian Heritage Line.'],
    upgrades: { boiler: 0, brakes: 0, firebox: 0, superheater: 0 },
    ownedLocos: ['highland42'],
    activeLocoId: 'highland42',
  };
}

export function loadCareerSave(): CareerSave {
  const base = defaultCareerSave();
  const d = readStorageJSON<Partial<CareerSave>>(CAREER_KEY);
  if (!d) return base;
  if (typeof d.reputation === 'number') base.reputation = d.reputation;
  if (d.medals) base.medals = d.medals;
  if (d.bestScores) base.bestScores = d.bestScores;
  if (Array.isArray(d.discoveredMoments)) base.discoveredMoments = d.discoveredMoments;
  if (Array.isArray(d.logEntries)) base.logEntries = d.logEntries;
  if (d.upgrades) base.upgrades = { ...base.upgrades, ...d.upgrades };
  if (Array.isArray(d.ownedLocos) && d.ownedLocos.length) base.ownedLocos = d.ownedLocos;
  if (typeof d.activeLocoId === 'string') base.activeLocoId = d.activeLocoId;
  return base;
}

export function saveCareer(save: CareerSave): void {
  writeStorageJSON(CAREER_KEY, save);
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
