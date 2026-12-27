import type { RouteData } from '../world/routeData';
import type { LevelDef, LevelScoreBreakdown } from '../game/levelTypes';
import { LevelRunner, type LevelHudSnapshot } from '../game/runner';
import { sampleGradientAhead, type GradientStripSample } from '../game/scoring';
import {
  UPGRADE_CATALOG,
  defaultCareerSave,
  getActiveLoco,
  getDiscountedCost,
  loadCareerSave,
  saveCareer,
  type CareerSave,
  type LocoSpec,
  type MedalId,
  type UpgradeLevels,
} from '../career/runs';
import type { MomentId } from '../career/moments';
import type { SteamPhysics } from '../train/physics';
import { readStorageJSON, writeStorageJSON } from '../core/storage';
import { clamp } from '../world/noise';

const PROMPTS_KEY = 'highland_steam_1936_prompts_v1';
const MEDAL_RANK: Record<MedalId, number> = { none: 0, bronze: 1, silver: 2, gold: 3 };

/**
 * Pure career progression, level session state, persistence, and throttled gradient-strip cache.
 * Zero Three.js or DOM imports so game rules stay decoupled from rendering.
 */
export class GameSession {
  public careerSave: CareerSave;
  public activeRunMassTons = 300;
  public activeLevelDef: LevelDef | null = null;
  public activeLevelRunner: LevelRunner | null = null;
  public lastLevelSnap: LevelHudSnapshot | null = null;

  public readonly seenPrompts: Set<string>;
  private readonly route: RouteData;
  private cachedGradS = -Infinity;
  private cachedGradEndS = -Infinity;
  private cachedGrad: GradientStripSample[] = [];

  constructor(route: RouteData) {
    this.route = route;
    this.careerSave = loadCareerSave();
    const raw = readStorageJSON<unknown>(PROMPTS_KEY);
    this.seenPrompts = new Set<string>(Array.isArray(raw) ? (raw as string[]) : []);
  }

  public readonly persistPromptSeen = (id: string): void => {
    this.seenPrompts.add(id);
    writeStorageJSON(PROMPTS_KEY, [...this.seenPrompts]);
  };

  public applyPhysicsModifiers(physics: SteamPhysics): LocoSpec {
    const spec = getActiveLoco(this.careerSave);
    physics.mods.massTons = this.activeRunMassTons;
    physics.mods.boilerLvl = this.careerSave.upgrades.boiler;
    physics.mods.brakesLvl = this.careerSave.upgrades.brakes;
    physics.mods.fireboxLvl = this.careerSave.upgrades.firebox;
    physics.mods.superheaterLvl = this.careerSave.upgrades.superheater;
    physics.mods.locoTractiveMul = spec.tractiveMul;
    physics.mods.locoGradeResistMul = spec.gradeResistMul;
    physics.mods.locoBrakeMul = spec.brakeMul;
    physics.mods.locoEffMul = spec.efficiencyMul;
    physics.mods.locoSpeedBonusMPH = spec.speedBonusMPH;
    return spec;
  }

  public beginLevel(level: LevelDef): LevelRunner {
    this.activeLevelDef = level;
    this.activeLevelRunner = new LevelRunner(level, this.route, this.seenPrompts);
    this.lastLevelSnap = null;
    this.activeRunMassTons = level.massTons;
    this.invalidateGradientCache();
    return this.activeLevelRunner;
  }

  public clearLevel(): void {
    this.activeLevelDef = null;
    this.activeLevelRunner = null;
    this.lastLevelSnap = null;
    this.invalidateGradientCache();
  }

  public invalidateGradientCache(): void {
    this.cachedGradS = -Infinity;
    this.cachedGradEndS = -Infinity;
    this.cachedGrad = [];
  }

  /**
   * Only recomputes the 15-sample 1.5 km gradient strip when the loco moves >= 10 m or the finish changes.
   */
  public getGradientAhead(s: number): GradientStripSample[] {
    const runner = this.activeLevelRunner;
    if (!runner) return [];
    if (
      Math.abs(s - this.cachedGradS) >= 10
      || runner.endS !== this.cachedGradEndS
      || this.cachedGrad.length === 0
    ) {
      this.cachedGradS = s;
      this.cachedGradEndS = runner.endS;
      this.cachedGrad = sampleGradientAhead(this.route, s, runner.endS, 1500, 15);
    }
    return this.cachedGrad;
  }

  public persistLevelResult(
    res: LevelScoreBreakdown,
    addPounds: (amount: number) => void,
    onWaterRefill: () => void
  ): void {
    const saveKeys = [res.levelId];
    if (this.activeLevelDef?.careerRunId && this.activeLevelDef.careerRunId !== res.levelId) {
      saveKeys.push(this.activeLevelDef.careerRunId);
    }
    const prevMedal = this.careerSave.medals[res.levelId] ?? 'none';
    for (const key of saveKeys) {
      const prevBest = this.careerSave.bestScores[key] ?? -1;
      if (!res.failed && res.total > prevBest) this.careerSave.bestScores[key] = res.total;
      const pm = this.careerSave.medals[key] ?? 'none';
      if (!res.failed && MEDAL_RANK[res.medal] > MEDAL_RANK[pm]) this.careerSave.medals[key] = res.medal;
    }
    if (typeof res.repDelta === 'number' && res.repDelta !== 0) {
      this.careerSave.reputation = clamp(this.careerSave.reputation + res.repDelta, 0, 1000);
    }
    if (typeof res.poundsAwarded === 'number' && res.poundsAwarded > 0) {
      addPounds(res.poundsAwarded);
    }
    if (!res.failed && this.activeLevelDef?.waterRefillAtFinish) {
      onWaterRefill();
    }
    if (!res.failed) {
      const repStr = (res.repDelta ?? 0) >= 0 ? `+${res.repDelta ?? 0}` : `${res.repDelta}`;
      const payStr = (res.poundsAwarded ?? 0) > 0 ? `, +£${res.poundsAwarded}` : '';
      this.careerSave.logEntries.push(
        `${this.activeLevelDef?.title ?? res.levelId}: ${res.total}/100 (${res.medal.toUpperCase()}, ${repStr} Rep${payStr})`,
      );
    } else if (MEDAL_RANK[prevMedal] >= 0) {
      this.careerSave.logEntries.push(
        `${this.activeLevelDef?.title ?? res.levelId}: FAILED (${res.repDelta ?? 0} Rep)`,
      );
    }
    saveCareer(this.careerSave);
  }

  public recordMomentDiscovery(id: MomentId, logEntry: string): void {
    if (!this.careerSave.discoveredMoments.includes(id)) {
      this.careerSave.discoveredMoments.push(id);
      this.careerSave.logEntries.push(logEntry);
      this.careerSave.reputation = Math.min(1000, this.careerSave.reputation + 20);
      saveCareer(this.careerSave);
    }
  }

  public applyReputationPenalty(repLoss: number, message: string): void {
    this.careerSave.reputation = Math.max(0, this.careerSave.reputation - repLoss);
    this.careerSave.logEntries.push(message);
    saveCareer(this.careerSave);
  }

  public buyUpgrade(id: keyof UpgradeLevels, spendPounds: (cost: number) => boolean): string | null {
    const spec = UPGRADE_CATALOG.find((u) => u.id === id);
    if (!spec) return null;
    const lvl = this.careerSave.upgrades[id] ?? 0;
    if (lvl >= 3) return null;
    const cost = getDiscountedCost(spec.costs[lvl], this.careerSave.reputation);
    if (!spendPounds(cost)) return null;
    this.careerSave.upgrades[id] = lvl + 1;
    saveCareer(this.careerSave);
    return `Installed ${spec.name} Lv ${lvl + 1}!`;
  }

  public buyOrSelectLoco(locoSpec: LocoSpec, spendPounds: (cost: number) => boolean): { ok: boolean; msg: string; kind: 'good' | 'info' } {
    const owned = this.careerSave.ownedLocos.includes(locoSpec.id);
    let msg: string;
    let kind: 'good' | 'info' = 'info';
    if (!owned) {
      const cost = getDiscountedCost(locoSpec.cost, this.careerSave.reputation);
      if (!spendPounds(cost)) return { ok: false, msg: '', kind: 'info' };
      this.careerSave.ownedLocos.push(locoSpec.id);
      msg = `Purchased ${locoSpec.name}!`;
      kind = 'good';
    } else {
      msg = `Switched to ${locoSpec.name}`;
    }
    this.careerSave.activeLocoId = locoSpec.id;
    saveCareer(this.careerSave);
    return { ok: true, msg, kind };
  }

  public resetCareer(): void {
    this.careerSave = defaultCareerSave();
    saveCareer(this.careerSave);
  }
}
