/**
 * Headless simulation harness for Highland Steam 1936.
 * Runs buildRoute() and SteamPhysics directly in Node (zero DOM / WebGL).
 *
 * Speed-zone definitions mirror src/world/operations.ts (lines 203–213, 270–279)
 * so src/ remains completely untouched during Phase 0.
 */
import * as THREE from 'three';
import { pathToFileURL } from 'node:url';
import { buildRoute, type RouteData, type RouteSample } from '../src/world/routeData';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { wrapMod } from '../src/world/noise';

const DT = 1 / 60;
const MS_TO_MPH = 2.236936;
const MPH_TO_MS = 1 / MS_TO_MPH;

export interface SpeedZoneSpec {
  sStart: number;
  sEnd: number;
  limitMPH: number;
  reason: string;
}

export function buildMirroredSpeedZones(r: RouteData): SpeedZoneSpec[] {
  const zones: SpeedZoneSpec[] = [];
  for (const st of r.stations) {
    zones.push({ sStart: st.s - 180, sEnd: st.s + 140, limitMPH: 20, reason: st.name });
  }
  for (const v of r.viaducts) {
    zones.push({ sStart: v.sStart - 160, sEnd: v.sEnd + 80, limitMPH: 35, reason: v.name });
  }
  zones.push({ sStart: r.tunnel.sStart - 180, sEnd: r.tunnel.sEnd + 60, limitMPH: 35, reason: 'Ben Kestrel Spiral Tunnel' });
  zones.push({ sStart: 16400, sEnd: 19100, limitMPH: 40, reason: 'Summit Descent' });
  return zones;
}

export function getSpeedLimitMPH(zones: SpeedZoneSpec[], totalLength: number, sRaw: number): number {
  const s = wrapMod(sRaw, totalLength);
  let limit = 55;
  for (const z of zones) {
    if (s >= z.sStart && s <= z.sEnd && z.limitMPH < limit) {
      limit = z.limitMPH;
    }
  }
  return limit;
}

export interface StationGradeReport {
  id: string;
  name: string;
  s: number;
  elevationM: number;
  gradeAtCenterPct: number;
  maxAbsPlatformGradePct: number;
}

export interface RouteAuditReport {
  totalLengthM: number;
  sampleCount: number;
  sampleStepM: number;
  maxUphillPct: number;
  maxUphillS: number;
  maxUphillBiome: string;
  maxDownhillPct: number;
  maxDownhillS: number;
  maxDownhillBiome: string;
  maxAbsGradePct: number;
  stations: StationGradeReport[];
}

export function auditRoute(route: RouteData): RouteAuditReport {
  let maxUp = -Infinity;
  let maxUpS = 0;
  let maxUpBiome = '';
  let maxDown = Infinity;
  let maxDownS = 0;
  let maxDownBiome = '';

  for (const smp of route.samples) {
    const gPct = smp.grade * 100;
    if (gPct > maxUp) {
      maxUp = gPct;
      maxUpS = smp.s;
      maxUpBiome = smp.biome;
    }
    if (gPct < maxDown) {
      maxDown = gPct;
      maxDownS = smp.s;
      maxDownBiome = smp.biome;
    }
  }

  const stations: StationGradeReport[] = route.stations.map((st) => {
    const center = route.sampleAtS(st.s);
    const half = st.platformLen * 0.5;
    let maxAbs = 0;
    for (let ds = -half; ds <= half; ds += 2) {
      const smp = route.sampleAtS(st.s + ds);
      const absG = Math.abs(smp.grade * 100);
      if (absG > maxAbs) maxAbs = absG;
    }
    return {
      id: st.id,
      name: st.name,
      s: st.s,
      elevationM: center.pos.y,
      gradeAtCenterPct: center.grade * 100,
      maxAbsPlatformGradePct: maxAbs,
    };
  });

  return {
    totalLengthM: route.totalLength,
    sampleCount: route.samples.length,
    sampleStepM: route.sampleStep,
    maxUphillPct: maxUp,
    maxUphillS: maxUpS,
    maxUphillBiome: maxUpBiome,
    maxDownhillPct: maxDown,
    maxDownhillS: maxDownS,
    maxDownhillBiome: maxDownBiome,
    maxAbsGradePct: Math.max(Math.abs(maxUp), Math.abs(maxDown)),
    stations,
  };
}

export function makeLevelSample(): RouteSample {
  return {
    s: 0,
    pos: new THREE.Vector3(0, 0, 0),
    tan: new THREE.Vector3(1, 0, 0),
    right: new THREE.Vector3(0, 0, 1),
    up: new THREE.Vector3(0, 1, 0),
    flatRight: new THREE.Vector3(0, 0, 1),
    grade: 0,
    curvature: 0,
    bankAngle: 0,
    biome: 'peat_moor',
    inTunnel: false,
    onBridge: false,
    bridgeDepth: 0,
    isStation: false,
  };
}

function defaultInput(overrides: Partial<PhysicsInput> = {}): PhysicsInput {
  return {
    mode: 'easy',
    easyLever: 0,
    regulator: 0,
    reverser: 0.55,
    brakeCmd: 0,
    sanders: false,
    damper: 0.55,
    injector: false,
    whistle: false,
    emergencyBrake: false,
    ...overrides,
  };
}

export interface FullPowerLapReport {
  completed: boolean;
  stalled: boolean;
  elapsedSec: number;
  distanceM: number;
  timeOverLimitSec: number;
  timeOverFineSec: number;
  blowOffSec: number;
  blowOffSharePct: number;
  minPressurePSI: number;
  maxPressurePSI: number;
  minCoalPct: number;
  minWaterPct: number;
  wheelslipSec: number;
  avgSpeedMPH: number;
  maxSpeedMPH: number;
}

export function runFullPowerLap(route: RouteData, maxTimeSec = 3600): FullPowerLapReport {
  const zones = buildMirroredSpeedZones(route);
  const startS = route.stations[0].s;
  const physics = new SteamPhysics(startS);
  const input = defaultInput({ mode: 'easy', easyLever: 1.0 });

  let elapsed = 0;
  let overLimitSec = 0;
  let overFineSec = 0;
  let blowOffSec = 0;
  let wheelslipSec = 0;
  let minPsi = physics.state.boilerPSI;
  let maxPsi = physics.state.boilerPSI;
  let minCoal = physics.state.coalBed;
  let minWater = physics.state.waterLevel;
  let maxSpeed = 0;
  let stalled = false;
  let completed = false;
  let stallTimer = 0;

  while (elapsed < maxTimeSec) {
    const sample = route.sampleAtS(physics.state.s);
    physics.step(DT, input, sample, route.totalLength, 0, 0);
    elapsed += DT;

    const st = physics.state;
    const limit = getSpeedLimitMPH(zones, route.totalLength, st.s);
    if (st.absSpeedMPH > limit) overLimitSec += DT;
    if (st.absSpeedMPH > limit + 3) overFineSec += DT;
    if (st.safetyValveActive) blowOffSec += DT;
    if (st.slipActive) wheelslipSec += DT;

    if (st.boilerPSI < minPsi) minPsi = st.boilerPSI;
    if (st.boilerPSI > maxPsi) maxPsi = st.boilerPSI;
    if (st.coalBed < minCoal) minCoal = st.coalBed;
    if (st.waterLevel < minWater) minWater = st.waterLevel;
    if (st.absSpeedMPH > maxSpeed) maxSpeed = st.absSpeedMPH;

    if (elapsed > 15 && st.absSpeedMPH < 0.2) {
      stallTimer += DT;
      if (stallTimer >= 5) {
        stalled = true;
        break;
      }
    } else {
      stallTimer = 0;
    }

    if (st.distanceDrivenM >= route.totalLength) {
      completed = true;
      break;
    }
  }

  const dist = physics.state.distanceDrivenM;
  const avgSpeedMPH = elapsed > 0 ? (dist / elapsed) * MS_TO_MPH : 0;

  return {
    completed,
    stalled,
    elapsedSec: elapsed,
    distanceM: dist,
    timeOverLimitSec: overLimitSec,
    timeOverFineSec: overFineSec,
    blowOffSec,
    blowOffSharePct: elapsed > 0 ? (blowOffSec / elapsed) * 100 : 0,
    minPressurePSI: minPsi,
    maxPressurePSI: maxPsi,
    minCoalPct: minCoal,
    minWaterPct: minWater,
    wheelslipSec,
    avgSpeedMPH,
    maxSpeedMPH: maxSpeed,
  };
}

export interface BrakingResult {
  startMPH: number;
  kind: 'service' | 'emergency';
  massTons: number;
  distanceM: number;
  timeSec: number;
}

export function measureBrakingDistance(
  startMPH: number,
  kind: 'service' | 'emergency',
  massTons = 300,
): BrakingResult {
  const sample = makeLevelSample();
  const physics = new SteamPhysics(0);
  physics.mods.massTons = massTons;
  physics.state.speedMs = startMPH * MPH_TO_MS;
  physics.state.speedMPH = startMPH;
  physics.state.absSpeedMPH = startMPH;
  physics.state.brakePipePSI = 90;
  physics.state.brakeCylinderPSI = 0;
  physics.state.distanceDrivenM = 0;

  const input = defaultInput({
    mode: 'driver',
    regulator: 0,
    reverser: 0.4,
    brakeCmd: 1,
    emergencyBrake: kind === 'emergency',
  });

  let elapsed = 0;
  while (physics.state.speedMs > 0.05 && elapsed < 300) {
    physics.step(DT, input, sample, 100_000, 0, 0);
    elapsed += DT;
  }

  return {
    startMPH,
    kind,
    massTons,
    distanceM: physics.state.distanceDrivenM,
    timeSec: elapsed,
  };
}

export function measureAccelToSpeed(targetMPH: number, massTons: number): { timeSec: number; distanceM: number } {
  const sample = makeLevelSample();
  const physics = new SteamPhysics(0);
  physics.mods.massTons = massTons;
  physics.state.boilerPSI = 185;
  physics.state.fireboxTempF = 920;
  physics.state.coalBed = 80;
  physics.state.waterLevel = 80;

  const input = defaultInput({ mode: 'easy', easyLever: 1.0 });
  let elapsed = 0;
  while (physics.state.absSpeedMPH < targetMPH && elapsed < 300) {
    physics.step(DT, input, sample, 100_000, 0, 0);
    elapsed += DT;
  }
  return { timeSec: elapsed, distanceM: physics.state.distanceDrivenM };
}

export interface Phase1ProbeReport {
  heavyDrawPsiAt60s: number;
  heavyDrawPsiAt90s: number;
  cruise40MphMinPsi120s: number;
  cruise40MphEndPsi120s: number;
  restRecovery145To190Sec: number | null;
  accel30Mph280tSec: number;
  accel30Mph360tSec: number;
  accel30RatioPct: number;
  stop40Mph280tM: number;
  stop40Mph360tM: number;
  stop40RatioPct: number;
  stop40Mph280tSec: number;
  stop40Mph360tSec: number;
  stop40TimeRatioPct: number;
  easyStartClearSlipSec: number;
  easyStartMistSlipSec: number;
  gradeForceUpDeltaKN: number;
  gradeForceDownDeltaKN: number;
}

export function runPhase1Probes(route: RouteData): Phase1ProbeReport {
  const level = makeLevelSample();

  // 1. Heavy draw: 185 psi, full regulator, cutoff 0.70, damper 0.75, coal >= 65%, water maintained
  const pDraw = new SteamPhysics(0);
  pDraw.state.boilerPSI = 185;
  pDraw.state.fireboxTempF = 900;
  pDraw.state.coalBed = 80;
  pDraw.state.waterLevel = 80;
  let psi60 = 0;
  let psi90 = 0;
  for (let i = 1; i <= 90 * 60; i++) {
    if (pDraw.state.coalBed < 65) pDraw.state.coalBed = 80;
    const inj = pDraw.state.waterLevel < 70;
    pDraw.step(DT, defaultInput({ mode: 'driver', regulator: 1, reverser: 0.7, damper: 0.75, injector: inj }), level, 100_000, 0, 0);
    if (i === 60 * 60) psi60 = pDraw.state.boilerPSI;
    if (i === 90 * 60) psi90 = pDraw.state.boilerPSI;
  }

  // 2. Cruise at cutoff 0.40 and 40 mph for 120 s (speed pinned to 40 mph, boiler stepped normally)
  const pCruise = new SteamPhysics(0);
  pCruise.state.boilerPSI = 185;
  pCruise.state.fireboxTempF = 900;
  pCruise.state.coalBed = 80;
  pCruise.state.waterLevel = 80;
  let minCruisePsi = pCruise.state.boilerPSI;
  for (let i = 1; i <= 120 * 60; i++) {
    pCruise.state.speedMs = 40 * MPH_TO_MS;
    pCruise.state.speedMPH = 40;
    pCruise.state.absSpeedMPH = 40;
    if (pCruise.state.coalBed < 65) pCruise.state.coalBed = 80;
    const inj = pCruise.state.waterLevel < 70;
    pCruise.step(DT, defaultInput({ mode: 'driver', regulator: 0.75, reverser: 0.4, damper: 0.75, injector: inj }), level, 100_000, 0, 0);
    if (pCruise.state.boilerPSI < minCruisePsi) minCruisePsi = pCruise.state.boilerPSI;
  }

  // 3. Recovery at rest from 145 to 190 psi (damper 0.75)
  const pRec = new SteamPhysics(0);
  pRec.state.boilerPSI = 145;
  pRec.state.fireboxTempF = 840;
  pRec.state.coalBed = 80;
  pRec.state.waterLevel = 80;
  let recSec: number | null = null;
  for (let i = 1; i <= 180 * 60; i++) {
    pRec.step(DT, defaultInput({ mode: 'driver', regulator: 0, reverser: 0.4, brakeCmd: 1, damper: 0.75 }), level, 100_000, 0, 0);
    if (recSec === null && pRec.state.boilerPSI >= 190) {
      recSec = i * DT;
      break;
    }
  }

  // 4. Weight comparison: 280t vs 360t
  const a280 = measureAccelToSpeed(30, 280);
  const a360 = measureAccelToSpeed(30, 360);
  const s280 = measureBrakingDistance(40, 'service', 280);
  const s360 = measureBrakingDistance(40, 'service', 360);

  // 5. Full-power Easy start at Braehead in clear (wet=0) and mist (wet=0.204)
  const measureStartSlip = (wetness: number): number => {
    const p = new SteamPhysics(route.stations[0].s);
    const inp = defaultInput({ mode: 'easy', easyLever: 1.0 });
    let slip = 0;
    for (let i = 0; i < 30 * 60; i++) {
      p.step(DT, inp, route.sampleAtS(p.state.s), route.totalLength, wetness, 0);
      if (p.state.slipActive) slip += DT;
    }
    return slip;
  };

  // 6. Gravity honesty: compare gradeForceKN at +2% and -2% for gradeResistMul 1.0 vs 1.35
  const gradeDiff = (grade: number): number => {
    const s = makeLevelSample();
    s.grade = grade;
    const p1 = new SteamPhysics(0);
    p1.mods.locoGradeResistMul = 1.0;
    p1.step(DT, defaultInput(), s, 100_000, 0, 0);
    const p2 = new SteamPhysics(0);
    p2.mods.locoGradeResistMul = 1.35;
    p2.step(DT, defaultInput(), s, 100_000, 0, 0);
    return Math.abs(p1.state.gradeForceKN - p2.state.gradeForceKN);
  };

  return {
    heavyDrawPsiAt60s: psi60,
    heavyDrawPsiAt90s: psi90,
    cruise40MphMinPsi120s: minCruisePsi,
    cruise40MphEndPsi120s: pCruise.state.boilerPSI,
    restRecovery145To190Sec: recSec,
    accel30Mph280tSec: a280.timeSec,
    accel30Mph360tSec: a360.timeSec,
    accel30RatioPct: ((a360.timeSec - a280.timeSec) / a280.timeSec) * 100,
    stop40Mph280tM: s280.distanceM,
    stop40Mph360tM: s360.distanceM,
    stop40RatioPct: ((s360.distanceM - s280.distanceM) / s280.distanceM) * 100,
    stop40Mph280tSec: s280.timeSec,
    stop40Mph360tSec: s360.timeSec,
    stop40TimeRatioPct: ((s360.timeSec - s280.timeSec) / s280.timeSec) * 100,
    easyStartClearSlipSec: measureStartSlip(0),
    easyStartMistSlipSec: measureStartSlip(0.204), // WeatherSystem mist steady-state: 0.85 * 0.24
    gradeForceUpDeltaKN: gradeDiff(0.02),
    gradeForceDownDeltaKN: gradeDiff(-0.02),
  };
}

function fmtMMSS(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatReport(): string {
  const route = buildRoute();
  const audit = auditRoute(route);
  const lap = runFullPowerLap(route);
  const brakeSpeeds = [20, 30, 40, 55];
  const brakes: BrakingResult[] = [];
  for (const mph of brakeSpeeds) {
    brakes.push(measureBrakingDistance(mph, 'service', 300));
    brakes.push(measureBrakingDistance(mph, 'emergency', 300));
  }
  const probes = runPhase1Probes(route);

  const lines: string[] = [];
  lines.push('# Highland Steam 1936 — Simulation Output');
  lines.push('');
  lines.push('## Route Audit');
  lines.push(`- Total length: ${(audit.totalLengthM / 1000).toFixed(2)} km (${audit.totalLengthM.toFixed(1)} m)`);
  lines.push(`- Samples: ${audit.sampleCount} (step ${audit.sampleStepM.toFixed(2)} m)`);
  lines.push(`- Max uphill grade: +${audit.maxUphillPct.toFixed(2)}% at s=${audit.maxUphillS.toFixed(0)} m (${audit.maxUphillBiome})`);
  lines.push(`- Max downhill grade: ${audit.maxDownhillPct.toFixed(2)}% at s=${audit.maxDownhillS.toFixed(0)} m (${audit.maxDownhillBiome})`);
  lines.push(`- Max |grade|: ${audit.maxAbsGradePct.toFixed(2)}%`);
  lines.push('');
  lines.push('| Station | s (m) | Elev (m) | Grade at center | Max \\|grade\\| on platform |');
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  for (const st of audit.stations) {
    lines.push(`| ${st.name} | ${st.s.toFixed(0)} | ${st.elevationM.toFixed(1)} | ${st.gradeAtCenterPct >= 0 ? '+' : ''}${st.gradeAtCenterPct.toFixed(2)}% | ${st.maxAbsPlatformGradePct.toFixed(2)}% |`);
  }
  lines.push('');
  lines.push('## Full-Power Easy Lap (Braehead, 300 t, clear/dry, no sanders)');
  lines.push(`- Completed: ${lap.completed ? 'yes' : 'no'} | Stalled: ${lap.stalled ? 'yes' : 'no'}`);
  lines.push(`- Lap time: ${lap.elapsedSec.toFixed(1)} s (${fmtMMSS(lap.elapsedSec)})`);
  lines.push(`- Distance: ${lap.distanceM.toFixed(1)} m`);
  lines.push(`- Avg / Max speed: ${lap.avgSpeedMPH.toFixed(1)} / ${lap.maxSpeedMPH.toFixed(1)} MPH`);
  lines.push(`- Time over speed limit: ${lap.timeOverLimitSec.toFixed(1)} s (fine threshold +3 MPH: ${lap.timeOverFineSec.toFixed(1)} s)`);
  lines.push(`- Boiler blow-off: ${lap.blowOffSec.toFixed(1)} s (${lap.blowOffSharePct.toFixed(1)}% of lap)`);
  lines.push(`- Min / Max boiler pressure: ${lap.minPressurePSI.toFixed(1)} / ${lap.maxPressurePSI.toFixed(1)} PSI`);
  lines.push(`- Min coal / water: ${lap.minCoalPct.toFixed(1)}% / ${lap.minWaterPct.toFixed(1)}%`);
  lines.push(`- Wheelslip time: ${lap.wheelslipSec.toFixed(1)} s`);
  lines.push('');
  lines.push('## Braking Distances (Level Dry Track, 300 t)');
  lines.push('| Speed (MPH) | Service (m) | Service (s) | Emergency (m) | Emergency (s) |');
  lines.push('| ---: | ---: | ---: | ---: | ---: |');
  for (const mph of brakeSpeeds) {
    const svc = brakes.find((b) => b.startMPH === mph && b.kind === 'service')!;
    const emg = brakes.find((b) => b.startMPH === mph && b.kind === 'emergency')!;
    lines.push(`| ${mph} | ${svc.distanceM.toFixed(1)} | ${svc.timeSec.toFixed(1)} | ${emg.distanceM.toFixed(1)} | ${emg.timeSec.toFixed(1)} |`);
  }
  lines.push('');
  lines.push('## Phase 1 Baseline Probes (Read-Only)');
  lines.push(`- Heavy draw (185 PSI, reg 1.0, cutoff 0.70, damper 0.75): ${probes.heavyDrawPsiAt60s.toFixed(1)} PSI @ 60 s, ${probes.heavyDrawPsiAt90s.toFixed(1)} PSI @ 90 s`);
  lines.push(`- Cruise (40 MPH, cutoff 0.40, 120 s): min ${probes.cruise40MphMinPsi120s.toFixed(1)} PSI, end ${probes.cruise40MphEndPsi120s.toFixed(1)} PSI`);
  lines.push(`- Rest recovery (145 → 190 PSI, damper 0.75): ${probes.restRecovery145To190Sec === null ? '>180 s' : `${probes.restRecovery145To190Sec.toFixed(1)} s`}`);
  lines.push(`- 0 → 30 MPH (280 t vs 360 t): ${probes.accel30Mph280tSec.toFixed(2)} s vs ${probes.accel30Mph360tSec.toFixed(2)} s (${probes.accel30RatioPct >= 0 ? '+' : ''}${probes.accel30RatioPct.toFixed(1)}%)`);
  lines.push(`- Stop from 40 MPH (280 t vs 360 t): ${probes.stop40Mph280tM.toFixed(1)} m / ${probes.stop40Mph280tSec.toFixed(1)} s vs ${probes.stop40Mph360tM.toFixed(1)} m / ${probes.stop40Mph360tSec.toFixed(1)} s (${probes.stop40RatioPct >= 0 ? '+' : ''}${probes.stop40RatioPct.toFixed(1)}% dist, ${probes.stop40TimeRatioPct >= 0 ? '+' : ''}${probes.stop40TimeRatioPct.toFixed(1)}% time)`);
  lines.push(`- Easy full-power start slip (first 30 s at Braehead): clear ${probes.easyStartClearSlipSec.toFixed(2)} s, mist ${probes.easyStartMistSlipSec.toFixed(2)} s`);
  lines.push(`- Gravity honesty delta (locoGradeResistMul 1.0 vs 1.35): +2% ${probes.gradeForceUpDeltaKN.toFixed(4)} kN, -2% ${probes.gradeForceDownDeltaKN.toFixed(4)} kN`);
  return lines.join('\n');
}

const isEntry = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isEntry) {
  console.log(formatReport());
}
