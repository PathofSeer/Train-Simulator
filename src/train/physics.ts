import { clamp, lerp, smoothstep } from '../world/noise';
import type { RouteSample } from '../world/routeData';

export type ControlMode = 'easy' | 'driver';

export interface PhysicsInput {
  /** Optional headless simulation preset (defaults to 'driver'; 'easy' is used by scripts/sim.ts). */
  mode?: ControlMode;
  /** Optional combined lever for the 'easy' headless sim preset (-1 .. +1). */
  easyLever?: number;
  /** Regulator / throttle: 0 .. 1 */
  regulator: number;
  /** Reverser / cutoff: -0.75 .. +0.75 */
  reverser: number;
  /** Train brake command: 0 (released) .. 1 (full service) */
  brakeCmd: number;
  /** Sanders active (improves adhesion on low-grip rail) */
  sanders: boolean;
  /** Damper opening: 0 .. 1 */
  damper: number;
  /** Boiler water injector active */
  injector: boolean;
  /** Whistle currently blowing */
  whistle: boolean;
  /** Emergency brake active (from SPAD or emergency button) */
  emergencyBrake: boolean;
  /** Reverse Set Back after overshooting a station (capped at 10 MPH in Modern Core / Easy preset) */
  setBack?: boolean;
  /** Redline Overdrive engaged (boosts tractive effort & envelope at high fuel/water burn) */
  overdrive?: boolean;
  /** Streamlined 5-Control Modern Core (auto cutoff & damper, real slip & finite resources) */
  modernCore?: boolean;
}

export interface PhysicsModifiers {
  massTons: number;
  boilerLvl: number;
  brakesLvl: number;
  fireboxLvl: number;
  superheaterLvl: number;
  locoTractiveMul: number;
  locoGradeResistMul: number;
  locoBrakeMul: number;
  locoEffMul: number;
  locoSpeedBonusMPH?: number;
  snowdriftDragN: number;
}

export interface SteamPhysicsState {
  // Kinematics
  s: number;
  speedMs: number;          // signed (+ forward, - reverse)
  speedMPH: number;         // absolute or signed? signed * 2.23694
  absSpeedMPH: number;
  accelMs2: number;
  decelPeakMs2: number;     // peak braking decel since last stop (Callum heavy-brake callout)
  distanceDrivenM: number;

  // Forces (kN)
  tractiveForceKN: number;
  gradeForceKN: number;
  dragForceKN: number;
  brakeForceKN: number;
  adhesionLimitKN: number;

  // Adhesion & wheelslip
  railAdhesion: number;     // effective μ (0.11..0.32)
  sandLevel: number;        // 0..100%
  wheelSlip: number;        // 0..1 severity
  slipActive: boolean;

  // Boiler thermodynamics
  boilerPSI: number;        // 60..220 PSI (working 185, safety 195)
  safetyValveActive: boolean;
  fireboxTempF: number;     // 200..1150 °F
  coalBed: number;          // 0..100%
  waterLevel: number;       // 0..100% (low warn < 25%, critical < 10%)
  waterGlassPct: number;    // grade-affected sight glass reading (0..100%)
  dryCrownSec: number;      // continuous seconds with exposed crown sheet
  fusiblePlugBlown: boolean;// true once fusible plug melts from dry hot boiler
  lowWaterWarn: boolean;
  criticalWater: boolean;
  steamFlow: number;        // normalized 0..1.5
  cylinderCutoff: number;   // active effective cutoff (-0.75..+0.75)

  // Westinghouse air brake system (realistic bite, release lag & main reservoir supply)
  brakePipePSI: number;     // 0..90 PSI (90 = released, 0 = full emergency)
  brakeCylinderPSI: number; // 0..72 PSI (0 = released, 72 = full bite)
  mainReservoirPSI: number; // 40..115 PSI (steam compressor supply; starts at 110)
  lowAirWarn: boolean;      // true when mainReservoirPSI < 75 PSI

  // Effective applied controls (after Easy Mode auto-fireman)
  effRegulator: number;
  effReverser: number;
  effBrakeCmd: number;
  effDamper: number;
  effInjector: boolean;

  // Visual / audio helpers
  cabSwayPhase: number;
  wheelAngleRad: number;
  wheelTravelM: number;

  // Driver-mode firing timing & overfire tracking
  shovelCount: number;
  overfireCount: number;
  timeSinceShovelSec: number;
  overfirePenaltySec: number;

  // Positive mastery telemetry (Phase 19.2)
  primeFireSec: number;
  primeFireCount: number;
  inCutoffSweetSpot: boolean;
  overdriveActive: boolean;
}

/**
 * Pure helper: returns true when Driver cutoff sits within ±10% of the speed-matched expansion curve.
 */
export function isInCutoffSweetSpot(
  absSpeedMPH: number,
  effRegulator: number,
  effReverser: number,
): boolean {
  if (absSpeedMPH < 15 || effRegulator < 0.15) return false;
  const ideal = lerp(0.58, 0.28, clamp((absSpeedMPH - 15) / 35, 0, 1));
  return Math.abs(Math.abs(effReverser) - ideal) <= 0.10;
}

const ROTATIONAL_FACTOR = 1.08;       // Rotating wheels, rods, and bogie inertia
const LOCO_ADHESIVE_KG = 118_000;     // Adhesive weight (4-6-0 / 2-8-0 Highland traction class)
const GRAVITY = 9.81;
const MAX_SPEED_MS = 30.0;            // ~67 MPH stock level-track valve envelope
const MECHANICAL_SAFETY_MS = 42.0;    // ~94 MPH runaway ceiling on steep descents
const WORKING_PSI = 185;
const SAFETY_VALVE_PSI = 195;
const MAX_BRAKE_PIPE_PSI = 90;
const MAX_BRAKE_CYL_PSI = 72;
const MAX_SERVICE_BRAKE_N = 335_000;  // Calibrated to stop 300t safely even on steepest -5.95% bank
const MAX_EMERGENCY_BRAKE_N = 445_000;
const MS_TO_MPH = 2.236936;

export class SteamPhysics {
  public state: SteamPhysicsState;
  public mods: PhysicsModifiers = {
    massTons: 300,
    boilerLvl: 0,
    brakesLvl: 0,
    fireboxLvl: 0,
    superheaterLvl: 0,
    locoTractiveMul: 1.0,
    locoGradeResistMul: 1.0,
    locoBrakeMul: 1.0,
    locoEffMul: 1.0,
    snowdriftDragN: 0,
  };
  constructor(startS: number, modsOverride?: Partial<PhysicsModifiers>) {
    if (modsOverride) this.mods = { ...this.mods, ...modsOverride };
    this.state = this.createInitialState(startS);
  }

  private createInitialState(startS: number): SteamPhysicsState {
    return {
      s: startS,
      speedMs: 0,
      speedMPH: 0,
      absSpeedMPH: 0,
      accelMs2: 0,
      decelPeakMs2: 0,
      distanceDrivenM: 0,

      tractiveForceKN: 0,
      gradeForceKN: 0,
      dragForceKN: 0,
      brakeForceKN: 0,
      adhesionLimitKN: 260,

      railAdhesion: 0.22,
      sandLevel: 100,
      wheelSlip: 0,
      slipActive: false,

      boilerPSI: WORKING_PSI,
      safetyValveActive: false,
      fireboxTempF: 880,
      coalBed: 76,
      waterLevel: 78,
      waterGlassPct: 78,
      dryCrownSec: 0,
      fusiblePlugBlown: false,
      lowWaterWarn: false,
      criticalWater: false,
      steamFlow: 0.04,
      cylinderCutoff: 0.55,

      brakePipePSI: MAX_BRAKE_PIPE_PSI,
      brakeCylinderPSI: 0,
      mainReservoirPSI: 110,
      lowAirWarn: false,

      effRegulator: 0,
      effReverser: 0.55,
      effBrakeCmd: 0,
      effDamper: 0.55,
      effInjector: false,

      cabSwayPhase: 0,
      wheelAngleRad: 0,
      wheelTravelM: 0,

      shovelCount: 0,
      overfireCount: 0,
      timeSinceShovelSec: 12,
      overfirePenaltySec: 0,

      primeFireSec: 0,
      primeFireCount: 0,
      inCutoffSweetSpot: false,
      overdriveActive: false,
    };
  }

  /**
   * Shovel coal into the firebox. Well-timed firing (coal < 82% and >= 6 s since last shovel)
   * gives a light -10°F dip; overfiring smothers the bright fire (-48°F + brief heatGen penalty).
   * Shoveling inside the glowing sweet spot (46%..72%, >= 7 s) ignites an 8 s Prime Fire surge.
   * Returns true if the shovel triggered overfiring.
   */
  public shovelCoal(amount = 18): boolean {
    const st = this.state;
    const prevCoal = st.coalBed;
    const prevSince = st.timeSinceShovelSec;
    const overfireThreshold = 82 - this.mods.fireboxLvl * 3;
    const isOverfire = prevCoal >= overfireThreshold || prevSince < 6;
    st.coalBed = clamp(prevCoal + amount, 0, 100);
    st.shovelCount += 1;
    st.timeSinceShovelSec = 0;
    if (isOverfire) {
      st.overfireCount += 1;
      const chillF = 48 + this.mods.fireboxLvl * 10;
      st.fireboxTempF = Math.max(260, st.fireboxTempF - chillF);
      st.overfirePenaltySec = 8.0;
    } else {
      st.fireboxTempF = Math.max(260, st.fireboxTempF - 10);
      if (prevCoal >= 46 && prevCoal <= 72 && prevSince >= 7) {
        st.primeFireSec = 8.0;
        st.primeFireCount += 1;
      }
    }
    return isOverfire;
  }

  /** Clean deterministic state reset for launching or retrying a level. */
  public resetForLevelStart(startS: number): void {
    this.state = this.createInitialState(startS);
  }

  public refillSupplies(): void {
    this.state.coalBed = Math.max(this.state.coalBed, 85);
    this.state.waterLevel = Math.max(this.state.waterLevel, 88);
    this.state.sandLevel = 100;
  }

  /** Replace a melted fusible plug and re-light the boiler during Free Roam shed recovery. */
  public repairFusiblePlug(): void {
    const st = this.state;
    st.speedMs = 0;
    st.speedMPH = 0;
    st.absSpeedMPH = 0;
    st.accelMs2 = 0;
    st.fusiblePlugBlown = false;
    st.dryCrownSec = 0;
    st.waterLevel = Math.max(st.waterLevel, 78);
    st.waterGlassPct = st.waterLevel;
    st.coalBed = Math.max(st.coalBed, 76);
    st.boilerPSI = Math.max(st.boilerPSI, 165);
    st.fireboxTempF = Math.max(st.fireboxTempF, 820);
    st.lowWaterWarn = false;
    st.criticalWater = false;
    st.safetyValveActive = false;
    st.brakePipePSI = MAX_BRAKE_PIPE_PSI;
    st.brakeCylinderPSI = 0;
    st.mainReservoirPSI = 110;
    st.lowAirWarn = false;
    st.overdriveActive = false;
  }

  public resetSmoothStopTracker(): void {
    this.state.decelPeakMs2 = 0;
  }

  public jumpToS(newS: number, zeroSpeed = true): void {
    this.state.s = newS;
    if (zeroSpeed) {
      this.state.speedMs = 0;
      this.state.speedMPH = 0;
      this.state.absSpeedMPH = 0;
      this.state.accelMs2 = 0;
      this.state.wheelSlip = 0;
      this.state.slipActive = false;
      this.state.brakePipePSI = MAX_BRAKE_PIPE_PSI;
      this.state.brakeCylinderPSI = 0;
      this.state.mainReservoirPSI = 110;
      this.state.lowAirWarn = false;
      this.state.dryCrownSec = 0;
      this.state.fusiblePlugBlown = false;
      this.state.overdriveActive = false;
      this.resetSmoothStopTracker();
    }
  }

  public step(
    dtRaw: number,
    input: PhysicsInput,
    sample: RouteSample,
    totalLength: number,
    railWetness = 0,
    snowCover = 0
  ): void {
    const dt = clamp(dtRaw, 0, 0.05);
    if (dt <= 0) return;

    const st = this.state;
    const absV = Math.abs(st.speedMs);
    const absMPH = absV * MS_TO_MPH;

    // ------------------------------------------------------------------
    // 1. Resolve effective controls (Easy Mode vs Modern Core vs Pro Steam)
    // ------------------------------------------------------------------
    if (input.mode === 'easy') {
      const lev = clamp(input.easyLever ?? 0, -1, 1);
      if (lev > 0.04) {
        st.effRegulator = clamp((lev - 0.04) / 0.96, 0, 1);
        st.effBrakeCmd = 0;
      } else if (lev < -0.04) {
        st.effRegulator = 0;
        st.effBrakeCmd = clamp((-lev - 0.04) / 0.96, 0, 1);
      } else {
        st.effRegulator = 0;
        st.effBrakeCmd = 0;
      }
      // Auto-cutoff notches back smoothly with speed for effortless power & economy (reverse when Set Back is active)
      st.effReverser = input.setBack
        ? -0.55
        : lerp(0.68, 0.30, clamp(absMPH / 45, 0, 1));
      // Auto-fireman keeps coal, damper, and water safely in the sweet spot (scales with Larger Boiler headroom)
      const easySafetyPsi = SAFETY_VALVE_PSI + this.mods.boilerLvl * 10;
      if (st.coalBed < 56) st.coalBed = clamp(st.coalBed + 22 * dt, 0, 100);
      st.effDamper = st.boilerPSI < easySafetyPsi - 19 ? 0.78 : st.boilerPSI > easySafetyPsi - 5 ? 0.25 : 0.52;
      st.effInjector = st.waterLevel < 68 || (st.boilerPSI > easySafetyPsi - 5 && st.waterLevel < 88);
    } else if (input.modernCore) {
      // Modern 5-Control Core: auto cutoff & damper, real adhesion/wheelslip & finite coal/water
      st.effRegulator = clamp(input.regulator, 0, 1);
      st.effBrakeCmd = clamp(input.brakeCmd, 0, 1);
      st.effInjector = input.injector;
      st.effReverser = input.setBack
        ? -0.55
        : lerp(0.68, 0.30, clamp(absMPH / 45, 0, 1));
      const coreSafetyPsi = SAFETY_VALVE_PSI + this.mods.boilerLvl * 10;
      const wantOverdrive = Boolean(input.overdrive) && st.boilerPSI > 135 && st.effRegulator > 0.05 && !input.emergencyBrake;
      st.effDamper = wantOverdrive
        ? 0.95
        : st.boilerPSI < coreSafetyPsi - 18
          ? 0.82
          : st.boilerPSI > coreSafetyPsi - 5
            ? 0.22
            : 0.52;
    } else {
      st.effRegulator = clamp(input.regulator, 0, 1);
      st.effReverser = clamp(input.reverser, -0.75, 0.75);
      st.effBrakeCmd = clamp(input.brakeCmd, 0, 1);
      st.effDamper = clamp(input.damper, 0, 1);
      st.effInjector = input.injector;
    }

    if (input.emergencyBrake) {
      st.effRegulator = 0;
      st.effBrakeCmd = 1;
    }
    const overdriveActive = Boolean(input.overdrive) && st.boilerPSI > 135 && st.effRegulator > 0.05 && !input.emergencyBrake;
    st.overdriveActive = overdriveActive;
    st.cylinderCutoff = st.effReverser;

    // ------------------------------------------------------------------
    // 2. Boiler thermodynamics (firebox, coal bed, water, PSI, safety valve)
    // ------------------------------------------------------------------
    const absCutoff = Math.abs(st.effReverser);
    const speedFactor = clamp(absV / 14, 0, 1.35);
    const draftBoost = 0.4 + st.effDamper * 0.9 + st.effRegulator * speedFactor * 0.85;
    const overdriveBurnMul = overdriveActive ? 1.65 : 1.0;

    // Coal burn rate rises with damper and steam draft (tuned so ~5 min run needs <=14 timed shovels)
    st.timeSinceShovelSec += dt;
    st.overfirePenaltySec = Math.max(0, st.overfirePenaltySec - dt);
    st.primeFireSec = Math.max(0, st.primeFireSec - dt);
    st.inCutoffSweetSpot = isInCutoffSweetSpot(absMPH, st.effRegulator, st.effReverser);
    const fireboxMul = Math.max(0.55, 1 - this.mods.fireboxLvl * 0.14) / Math.max(0.75, this.mods.locoEffMul);
    const burnRate = (0.22 + draftBoost * 0.39) * (st.coalBed > 2 ? 1 : 0.15) * fireboxMul * overdriveBurnMul;
    st.coalBed = clamp(st.coalBed - burnRate * dt, 0, 100);

    // Target firebox temperature driven by coal bed + air draft (Larger Boiler warms more slowly)
    const targetTempF = 240 + Math.pow(st.coalBed / 100, 0.55) * (540 + draftBoost * 240);
    const thermalRate = 0.28 * Math.max(0.55, 1 - this.mods.boilerLvl * 0.12);
    st.fireboxTempF = lerp(st.fireboxTempF, clamp(targetTempF, 220, 1150), Math.min(1, dt * thermalRate));

    // Water injector replenishes water (slightly draws boiler steam & cools slightly)
    const injectRate = st.effInjector && st.boilerPSI > 85 ? 2.4 : 0;
    const superheatSteamMul = 1 - clamp(speedFactor * 0.75, 0, 1) * this.mods.superheaterLvl * 0.07;
    const steamDraw =
      (0.03 +
        st.effRegulator * (0.28 + absCutoff * 0.72) * (0.35 + speedFactor * 0.95) *
          (st.boilerPSI / WORKING_PSI)) *
        superheatSteamMul +
      (input.whistle ? 0.16 : 0) +
      (st.effInjector ? 0.08 : 0);
    st.steamFlow = steamDraw;

    // Boil-off water consumption vs injector replenishment + grade-affected sight glass
    const waterEvap = (steamDraw * 0.92 * overdriveBurnMul + (st.safetyValveActive ? 0.45 : 0));
    st.waterLevel = clamp(st.waterLevel + (injectRate - waterEvap) * dt, 0, 100);
    const gradeSloshPct = clamp(sample.grade * 260, -10, 10);
    st.waterGlassPct = clamp(st.waterLevel + gradeSloshPct, 0, 100);
    st.lowWaterWarn = st.waterLevel < 25;
    st.criticalWater = st.waterLevel < 10;

    // Fusible plug: exposed rear crown sheet (< 5% in sight glass) with hot fire (> 600°F)
    if (!st.fusiblePlugBlown && st.waterGlassPct < 5 && st.fireboxTempF > 600) {
      st.dryCrownSec += dt;
      if (st.dryCrownSec >= 8) {
        st.fusiblePlugBlown = true;
      }
    } else if (!st.fusiblePlugBlown) {
      st.dryCrownSec = Math.max(0, st.dryCrownSec - dt * 2);
    }

    // Steam pressure generation minus consumption & safety valve blow-off (Larger Boiler raises threshold!)
    const safetyPsi = SAFETY_VALVE_PSI + this.mods.boilerLvl * 10;
    const overfireMul = st.overfirePenaltySec > 0 ? 0.78 : 1.0;
    const primeFireMul = st.primeFireSec > 0 ? 1.06 : 1.0;
    if (st.fusiblePlugBlown) {
      st.coalBed = 0;
      st.fireboxTempF = lerp(st.fireboxTempF, 260, Math.min(1, dt * 1.8));
      st.boilerPSI -= 14 * dt;
      st.safetyValveActive = false;
    } else {
      const heatGen = Math.max(0, (st.fireboxTempF - 380) / 560) * 4.2 * (1 + this.mods.boilerLvl * 0.12) * overfireMul * primeFireMul;
      const dryPenalty = st.criticalWater ? 0.22 : st.lowWaterWarn ? 0.72 : 1.0;
      const injCool = st.effInjector ? 1.1 : 0;
      const pressureCons = steamDraw * 4.9 + injCool;
      st.boilerPSI += (heatGen * dryPenalty - pressureCons) * dt;

      if (st.boilerPSI >= safetyPsi) {
        st.safetyValveActive = true;
      } else if (st.boilerPSI <= safetyPsi - 2.5) {
        st.safetyValveActive = false;
      }
      if (st.safetyValveActive) {
        st.boilerPSI -= Math.max(0, st.boilerPSI - safetyPsi) * 1.4 * dt + 1.8 * dt;
      }
    }
    st.boilerPSI = clamp(st.boilerPSI, 45, safetyPsi + 20);

    // ------------------------------------------------------------------
    // 3. Westinghouse air brake pipe, main reservoir & cylinder lag
    // ------------------------------------------------------------------
    // Steam-driven compressor recharges main reservoir whenever boiler steam > 70 PSI
    if (st.boilerPSI > 70) {
      const compRate = 2.2 + this.mods.brakesLvl * 0.55;
      st.mainReservoirPSI = Math.min(115, st.mainReservoirPSI + compRate * dt);
    }

    const rawTargetPipePSI = input.emergencyBrake
      ? 0
      : MAX_BRAKE_PIPE_PSI * (1 - st.effBrakeCmd * 0.72);
    // Depleted main reservoir cannot inflate the brake pipe above its own pressure
    const targetPipePSI = rawTargetPipePSI > st.brakePipePSI
      ? Math.min(rawTargetPipePSI, st.mainReservoirPSI)
      : rawTargetPipePSI;
    const lowAirRateMul = st.mainReservoirPSI < 75
      ? lerp(0.35, 1.0, clamp((st.mainReservoirPSI - 40) / 35, 0, 1))
      : 1.0;
    const pipeRate = input.emergencyBrake
      ? 165
      : targetPipePSI < st.brakePipePSI
        ? 44 * (1 + this.mods.brakesLvl * 0.15) // sharper apply bite with upgrade (watch comfort!)
        : 32 * (1 + this.mods.brakesLvl * 0.22) * lowAirRateMul; // slower release when reservoir is low
    if (st.brakePipePSI < targetPipePSI) {
      const prevPipe = st.brakePipePSI;
      st.brakePipePSI = Math.min(targetPipePSI, st.brakePipePSI + pipeRate * dt);
      const dPipe = Math.max(0, st.brakePipePSI - prevPipe);
      if (dPipe > 0) {
        st.mainReservoirPSI = Math.max(40, st.mainReservoirPSI - dPipe * 0.22);
      }
    } else if (st.brakePipePSI > rawTargetPipePSI) {
      st.brakePipePSI = Math.max(rawTargetPipePSI, st.brakePipePSI - pipeRate * dt);
    }
    st.lowAirWarn = st.mainReservoirPSI < 75;

    const pipeDropRatio = clamp((MAX_BRAKE_PIPE_PSI - st.brakePipePSI) / (MAX_BRAKE_PIPE_PSI * 0.72), 0, 1.35);
    const airCapMul = st.mainReservoirPSI < 72
      ? clamp((st.mainReservoirPSI - 40) / 32, 0.38, 1.0)
      : 1.0;
    const targetCylPSI = clamp(pipeDropRatio * MAX_BRAKE_CYL_PSI, 0, MAX_BRAKE_CYL_PSI * airCapMul);
    st.brakeCylinderPSI = lerp(st.brakeCylinderPSI, targetCylPSI, Math.min(1, dt * (input.emergencyBrake ? 5.5 : 2.8)));

    // ------------------------------------------------------------------
    // 4. Rail adhesion & wet/steep-grade wheelslip + Sanders
    // ------------------------------------------------------------------
    // Damp mist & live rain/snow weather lowers adhesion near Loch Shore, Harbour, and steep/curved sections
    const dampBiome = sample.biome === 'loch_shore' || sample.biome === 'harbour' || sample.onBridge;
    const weatherLoss = Math.min(0.085, railWetness * 0.062 + snowCover * 0.048);
    const baseMu = Math.max(0.095, (dampBiome ? 0.165 : Math.abs(sample.grade) > 0.018 ? 0.175 : 0.225) - weatherLoss);
    const curveLoss = Math.min(0.03, Math.abs(sample.curvature) * 10);
    const usingSand = input.sanders && st.sandLevel > 0;
    if (usingSand) {
      st.sandLevel = clamp(st.sandLevel - 3.6 * dt, 0, 100);
    }
    const sandBonus = usingSand ? 0.085 : 0;
    st.railAdhesion = clamp(baseMu - curveLoss + sandBonus, 0.11, 0.30);

    // ------------------------------------------------------------------
    // 5. Forces: Tractive effort, Gradient gravity, Curve + Aero drag, Brakes
    // ------------------------------------------------------------------
    const dirSign = st.effReverser >= 0 ? 1 : -1;
    const pFactor = clamp((st.boilerPSI - 45) / (WORKING_PSI - 45), 0, 1.15);
    const cutoffFactor = clamp(Math.pow(absCutoff / 0.75, 0.78), 0, 1);

    // Starting TE (~210 kN at full PSI + full cutoff, tapers smoothly with piston velocity & valve back-pressure)
    const speedTaper = 1 / (1 + Math.pow(absV / 17.5, 1.35) * (0.45 + absCutoff * 0.65));
    const overdriveEnvelopeMs = overdriveActive ? 14 / MS_TO_MPH : 0;
    const envelopeMs = MAX_SPEED_MS + (this.mods.locoSpeedBonusMPH ?? 0) / MS_TO_MPH + overdriveEnvelopeMs;
    const valveTaper = 1 - smoothstep(envelopeMs - 3.2, envelopeMs, absV);
    // Low-cutoff efficiency boost at higher speeds
    const highSpeedBonus = absCutoff < 0.45 && absV > 8 ? 1.12 : 1.0;
    const overdriveTeMul = overdriveActive ? 1.18 : 1.0;
    let rawTractiveN =
      st.effRegulator * cutoffFactor * pFactor * speedTaper * highSpeedBonus * valveTaper * 218_000 * overdriveTeMul;

    // Climb-only tractive & adhesion bonus (keeps gravity honest uphill and downhill)
    const climbFactor = clamp(sample.grade / 0.015, 0, 1);
    const climbBonusMul = lerp(1.0, Math.max(0.75, this.mods.locoGradeResistMul), climbFactor);
    const superheatMul = this.mods.superheaterLvl > 0
      ? lerp(
          1 - this.mods.superheaterLvl * 0.06,
          1 + this.mods.superheaterLvl * 0.08,
          smoothstep(0, 4.5, absV),
        )
      : 1.0;
    const teScale = this.mods.locoTractiveMul * superheatMul * climbBonusMul;

    // Adhesion limit (kN)
    const adhLimitN = LOCO_ADHESIVE_KG * GRAVITY * st.railAdhesion * climbBonusMul;
    st.adhesionLimitKN = adhLimitN / 1000;

    // Easy-mode gentle start: keep tractive effort below adhesion on dry/mist rail
    const gentleWeather = railWetness <= 0.25 && snowCover <= 0.05;
    if (input.mode === 'easy' && !input.modernCore && !overdriveActive && gentleWeather && st.effRegulator > 0) {
      const tePerUnitReg = cutoffFactor * pFactor * speedTaper * highSpeedBonus * valveTaper * 218_000 * Math.max(1, teScale);
      if (tePerUnitReg > 0) {
        const safeReg = (adhLimitN * 0.90) / tePerUnitReg;
        if (st.effRegulator > safeReg) {
          st.effRegulator = clamp(safeReg, 0, 1);
          rawTractiveN =
            st.effRegulator * cutoffFactor * pFactor * speedTaper * highSpeedBonus * valveTaper * 218_000;
        }
      }
    }

    // Wheelslip check: high torque (scaled by loco & superheater!) exceeding rail grip at low speed or damp grades
    const scaledTractiveN = rawTractiveN * teScale;
    if (scaledTractiveN > adhLimitN * 0.96 && st.effRegulator > 0.25 && absV < 14) {
      const excess = clamp((scaledTractiveN - adhLimitN * 0.92) / (adhLimitN * 0.45), 0, 1);
      st.wheelSlip = clamp(lerp(st.wheelSlip, 0.35 + excess * 0.65, dt * 6), 0, 1);
      st.slipActive = true;
    } else {
      st.wheelSlip = clamp(st.wheelSlip - dt * 2.4, 0, 1);
      st.slipActive = st.wheelSlip > 0.12;
    }

    // Effective tractive force drops significantly during active wheelslip until eased/sanded
    const slipPenalty = st.slipActive ? lerp(1.0, 0.42, st.wheelSlip) : 1.0;
    const appliedTractiveN = dirSign * Math.min(scaledTractiveN, adhLimitN * 1.06) * slipPenalty;

    // Gradient gravity force (+ uphill resists forward motion; Larger Boiler adds +6t/lvl water mass)
    const massKg = (this.mods.massTons + this.mods.boilerLvl * 6) * 1000;
    const gradeSin = Math.sin(Math.atan(sample.grade));
    const gradeResistanceN = massKg * GRAVITY * gradeSin;

    // Davis rolling + aerodynamic drag + curve flange resistance + snowdrift breakthrough drag!
    const staticRollingN = 4200 + Math.abs(sample.curvature) * 1.15 * massKg + this.mods.snowdriftDragN;
    const dynamicDragN = 290 * absV + 29.5 * absV * absV;
    const davisN = staticRollingN + dynamicDragN;

    // Braking force from Westinghouse brake cylinder pressure
    const brakeRatio = st.brakeCylinderPSI / MAX_BRAKE_CYL_PSI;
    const brakeUpgMul = 1 + this.mods.brakesLvl * 0.14;
    const maxBrakeN = (input.emergencyBrake ? MAX_EMERGENCY_BRAKE_N : MAX_SERVICE_BRAKE_N) * this.mods.locoBrakeMul * brakeUpgMul;
    const brakeMagN = brakeRatio * maxBrakeN;

    st.tractiveForceKN = appliedTractiveN / 1000;
    st.gradeForceKN = -gradeResistanceN / 1000;
    st.brakeForceKN = brakeMagN / 1000;

    // Integrate velocity with clean static-friction + rolling-resistance holding at zero speed
    const driveNetN = appliedTractiveN - gradeResistanceN;
    const staticHoldCapacityN = brakeMagN + staticRollingN;
    if (absV <= 0.005 && staticHoldCapacityN >= Math.abs(driveNetN)) {
      st.dragForceKN = 0;
      st.speedMs = 0;
      st.accelMs2 = 0;
    } else {
      const resistSign = absV > 0.005 ? Math.sign(st.speedMs) : Math.sign(driveNetN);
      const dragSignedN = absV > 0.005 ? -resistSign * davisN : -resistSign * staticRollingN;
      const brakeSignedN = -resistSign * brakeMagN;
      const totalN = driveNetN + dragSignedN + brakeSignedN;
      st.dragForceKN = dragSignedN / 1000;
      const effectiveMassKg = massKg * ROTATIONAL_FACTOR;
      const rawA = totalN / effectiveMassKg;
      const prevV = st.speedMs;
      const maxRevMs = (input.mode === 'easy' || input.modernCore) && input.setBack ? -10 / MS_TO_MPH : -10.5;
      const nextV = prevV + rawA * dt;
      if (prevV !== 0 && Math.sign(nextV) !== Math.sign(prevV) && staticHoldCapacityN >= Math.abs(driveNetN)) {
        st.speedMs = 0;
        st.accelMs2 = 0;
      } else {
        st.speedMs = clamp(nextV, maxRevMs, MECHANICAL_SAFETY_MS);
        st.accelMs2 = st.speedMs === nextV ? rawA : (st.speedMs - prevV) / dt;
      }
    }

    // Track peak braking deceleration for Callum's heavy-brake callout
    if (st.speedMs > 0.25 && st.accelMs2 < -0.05) {
      const decel = -st.accelMs2;
      if (decel > st.decelPeakMs2) st.decelPeakMs2 = decel;
    }

    // Advance along closed 20.44 km route loop
    const deltaS = st.speedMs * dt;
    st.s = ((st.s + deltaS) % totalLength + totalLength) % totalLength;
    st.distanceDrivenM += Math.abs(deltaS);
    st.speedMPH = st.speedMs * MS_TO_MPH;
    st.absSpeedMPH = Math.abs(st.speedMPH);

    // Subtle cab sway, linear travel for coaches/tender, and 6-ft (0.915m) driver rotation (+ wheelslip overspin!)
    st.cabSwayPhase += dt * (1.2 + st.absSpeedMPH * 0.14);
    st.wheelTravelM += deltaS;
    const slipSpin = st.slipActive ? Math.sign(st.effReverser || 1) * st.wheelSlip * 11.5 * dt : 0;
    st.wheelAngleRad += deltaS / 0.915 + slipSpin;
  }
}
