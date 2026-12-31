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
import type { SaveData } from '../world/operations';
import { clamp } from '../world/noise';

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
    this.seenPrompts = new Set<string>(this.careerSave.seenPrompts);
  }

  public getOperationsSaveData(): SaveData {
    return {
      pounds: this.careerSave.pounds,
      completedStops: this.careerSave.completedStops,
      bestSmoothScore: this.careerSave.bestSmoothScore,
      violations: this.careerSave.violations,
    };
  }

  public syncOperationsSaveData(d: SaveData): void {
    this.careerSave.pounds = Math.max(0, Math.round(d.pounds));
    this.careerSave.completedStops = Math.max(0, Math.round(d.completedStops));
    this.careerSave.bestSmoothScore = clamp(Math.round(d.bestSmoothScore), 0, 100);
    this.careerSave.violations = Math.max(0, Math.round(d.violations));
    saveCareer(this.careerSave);
  }

  public readonly persistPromptSeen = (id: string): void => {
    if (this.seenPrompts.has(id)) return;
    this.seenPrompts.add(id);
    this.careerSave.seenPrompts = [...this.seenPrompts];
    saveCareer(this.careerSave);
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

  public getSaveKeyForLevel(level?: LevelDef | null): string {
    const def = level ?? this.activeLevelDef;
    return def?.careerRunId ?? def?.id ?? '';
  }

  public beginLevel(level: LevelDef): LevelRunner {
    this.activeLevelDef = level;
    const saveKey = this.getSaveKeyForLevel(level);
    this.activeLevelRunner = new LevelRunner(level, this.route, this.seenPrompts, {
      priorCompletions: this.careerSave.completionCounts[saveKey] ?? 0,
      prevMedal: this.careerSave.medals[saveKey] ?? 'none',
      pbTrace: this.careerSave.pbTraces[saveKey],
    });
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
   * Accepts fallbackEndS so Free Roam can populate the top #horizon-bar ribbon too.
   */
  public getGradientAhead(s: number, fallbackEndS?: number): GradientStripSample[] {
    const runner = this.activeLevelRunner;
    const endS = runner ? runner.endS : fallbackEndS;
    if (endS === undefined) return [];
    if (
      Math.abs(s - this.cachedGradS) >= 10
      || endS !== this.cachedGradEndS
      || this.cachedGrad.length === 0
    ) {
      this.cachedGradS = s;
      this.cachedGradEndS = endS;
      this.cachedGrad = sampleGradientAhead(this.route, s, endS, 1500, 15);
    }
    return this.cachedGrad;
  }

  public persistLevelResult(
    res: LevelScoreBreakdown,
    addPounds: (amount: number) => void,
    onWaterRefill: () => void
  ): { isNewPb: boolean; hadPriorBest: boolean } {
    const saveKey = this.activeLevelDef?.careerRunId ?? res.levelId;
    const prevMedal = this.careerSave.medals[saveKey] ?? 'none';
    const prevBest = this.careerSave.bestScores[saveKey] ?? -1;
    const hadPriorBest = prevBest >= 0;
    const isNewPb = !res.failed && res.total > prevBest;
    if (isNewPb) {
      this.careerSave.bestScores[saveKey] = res.total;
      const trace = this.activeLevelRunner?.getProgressTrace() ?? [];
      if (trace.length >= 2) {
        this.careerSave.pbTraces[saveKey] = trace.slice(0, 150);
      }
    }
    if (!res.failed && MEDAL_RANK[res.medal] > MEDAL_RANK[prevMedal]) {
      this.careerSave.medals[saveKey] = res.medal;
    }
    if (!res.failed) {
      this.careerSave.completionCounts[saveKey] = (this.careerSave.completionCounts[saveKey] ?? 0) + 1;
      if (res.masteryTier === 'manual') {
        this.careerSave.masteryBadges[saveKey] = 'manual';
      } else if (res.masteryTier === 'driver' && this.careerSave.masteryBadges[saveKey] !== 'manual') {
        this.careerSave.masteryBadges[saveKey] = 'driver';
      }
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
      const masteryStr = res.masteryTier === 'manual'
        ? ' [MANUAL]'
        : res.masteryTier === 'driver'
          ? ' [MASTER]'
          : '';
      this.careerSave.logEntries.push(
        `${this.activeLevelDef?.title ?? res.levelId}: ${res.total}/100 (${res.medal.toUpperCase()}${masteryStr}, ${repStr} Rep${payStr})`,
      );
    } else if (MEDAL_RANK[prevMedal] >= 0) {
      this.careerSave.logEntries.push(
        `${this.activeLevelDef?.title ?? res.levelId}: FAILED (${res.repDelta ?? 0} Rep)`,
      );
    }
    saveCareer(this.careerSave);
    return { isNewPb, hadPriorBest };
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
    this.seenPrompts.clear();
    saveCareer(this.careerSave);
  }
}
