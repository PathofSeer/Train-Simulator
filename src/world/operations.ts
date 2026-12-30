import * as THREE from 'three';
import { wrapMod } from './noise';
import type { RouteData, StationDef } from './routeData';
import type { SteamPhysics } from '../train/physics';
import {
  STOP_BOARD_LOCAL_Z,
  buildScriptedSpeedBoardSpecs,
  computeSignedStationOffset,
  isLegPayEligible,
  isMissedStation,
  resolveSpeedLimitAtS,
} from './operationsLogic';
import type { MailCatcherDef } from '../game/levelTypes';
import { ComfortTracker } from '../game/scoring';
import { disposeObject3D } from './geometryMerge';

export type SignalAspect = 'green' | 'yellow' | 'red';

export interface SemaphoreSignal {
  id: string;
  label: string;
  s: number;
  aspect: SignalAspect;
  clearedByStop: boolean;
  redWaitTimer: number;
  spadTriggered: boolean;
  armGroup: THREE.Group;
  lampMat: THREE.MeshBasicMaterial;
  lampLight?: THREE.PointLight;
}

export interface SpeedZone {
  sStart: number;
  sEnd: number;
  limitMPH: number;
  reason: string;
}

export interface SaveData {
  pounds: number;
  completedStops: number;
  bestSmoothScore: number;
  violations: number;
}

export interface OperationsTelemetry {
  pounds: number;
  completedStops: number;
  speedLimitMPH: number;
  overspeeding: boolean;
  nextStation: StationDef;
  distanceToStationM: number;
  signedDistanceToStationM: number;
  overshootM: number;
  canSetBack: boolean;
  countdownSec: number;
  inStopZone: boolean;
  boardingProgress: number; // 0..1
  boardingActive: boolean;
  upcomingSignal: {
    label: string;
    aspect: SignalAspect;
    distanceM: number;
    waitingSec: number;
  } | null;
  violations: number;
  lastScoreSummary: string;
  toast: { text: string; kind: 'info' | 'warn' | 'bad' | 'good' } | null;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function makeSpeedBoardTexture(mph: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f5ebd1';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#9e261b';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#1b140d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 116px Georgia, serif';
  ctx.fillText(String(mph), 128, 122);
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillStyle = '#5c2c18';
  ctx.fillText('MPH', 128, 190);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeStopMarkerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f4ebd2';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#24170c';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 112);
  ctx.fillStyle = '#9e261b';
  ctx.font = 'bold 54px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP', 128, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBrakingBoardTexture(distM: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f4ebd2';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#9e261b';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, 236, 172);
  ctx.fillStyle = '#1b140d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 88px Georgia, serif';
  ctx.fillText(String(distM), 128, 86);
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillStyle = '#9e261b';
  ctx.fillText('M TO STOP', 128, 148);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeMailBoardTexture(minMPH: number, maxMPH: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f6c844';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#24170c';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, 236, 172);
  ctx.fillStyle = '#1b140d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText('MAIL CATCH', 128, 56);
  ctx.fillStyle = '#8b1f14';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText('250m', 128, 106);
  ctx.fillStyle = '#1b140d';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText(`${minMPH}-${maxMPH} MPH`, 128, 152);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makePrecisionPipTexture(distM: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8f0dc';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#9e261b';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, 116, 116);
  ctx.fillStyle = '#1b140d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 46px Georgia, serif';
  ctx.fillText(`${distM}m`, 64, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBullseyeStripeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#26211c';
  ctx.fillRect(0, 0, 64, 256);
  ctx.fillStyle = '#ffd257';
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(64, y);
    ctx.lineTo(64, y + 16);
    ctx.lineTo(0, y + 16);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(6, 112, 52, 32);
  ctx.fillStyle = '#9e261b';
  ctx.fillRect(14, 120, 36, 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function disposeGroupChildren(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        materials.add(m);
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) textures.add(std.map);
      }
    }
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  for (const t of textures) t.dispose();
  group.clear();
}

export class RailwayOperations {
  public group: THREE.Group;
  public signals: SemaphoreSignal[] = [];
  public speedZones: SpeedZone[] = [];
  public pounds = 100;
  public completedStops = 0;
  public bestSmoothScore = 0;
  public violations = 0;

  private route: RouteData;
  private targetStationIdx = 1; // Depart Braehead Halt -> target Glenmore Bridge!
  private countdownSec = 260;
  private boardingTimer = 0;
  private stopViolations = 0;
  private overspeedTimer = 0;
  private lastScoreSummary = '';
  private toastMsg: { text: string; kind: 'info' | 'warn' | 'bad' | 'good'; timer: number } | null = null;
  private prevS = 0;
  private stopZoneMeshes: THREE.Mesh[] = [];
  private cycleTimer = 0;
  private speedBonusMPH = 0;
  private defaultLimitMPH = 55;
  private legDistanceM = 0;
  private legDrivenM = 0;
  private legTeleported = false;
  private lastDrivenM = 0;
  private scriptedMode = false;
  private baseSpeedZones: SpeedZone[] = [];
  private baseSpeedBoardSpecs: Array<{ s: number; mph: number }> = [];
  private baseSignalAspects = new Map<string, SignalAspect>();
  private speedBoardsGroup = new THREE.Group();
  private brakingBoardsGroup = new THREE.Group();
  private mailCatchersGroup = new THREE.Group();
  private platformPrecisionGroup = new THREE.Group();
  private mailPouchRefs = new Map<string, THREE.Object3D>();
  private comfort = new ComfortTracker();
  private saveBridge?: { load(): SaveData; save(d: SaveData): void };

  constructor(route: RouteData, saveBridge?: { load(): SaveData; save(d: SaveData): void }) {
    this.route = route;
    this.saveBridge = saveBridge;
    this.group = new THREE.Group();
    this.group.name = 'railway_operations';
    this.speedBoardsGroup.name = 'speed_limit_boards';
    this.group.add(this.speedBoardsGroup);
    this.mailCatchersGroup.name = 'mail_exchange_gantries';
    this.group.add(this.mailCatchersGroup);
    this.platformPrecisionGroup.name = 'platform_precision_markers';
    this.group.add(this.platformPrecisionGroup);
    this.loadSave();

    this.buildSpeedZonesAndBoards();
    this.baseSpeedZones = this.speedZones.map((z) => ({ ...z }));
    this.buildSemaphores();
    for (const sig of this.signals) this.baseSignalAspects.set(sig.id, sig.aspect);
    this.buildStationStopMarkers();
    this.rebuildPlatformPrecisionMarkers(this.targetStationIdx);
    this.brakingBoardsGroup.name = 'braking_countdown_boards';
    this.group.add(this.brakingBoardsGroup);
    // Default 400/200/100m countdown boards on Glenmore Bridge approach (visible in all modes)
    this.buildBrakingBoards(route.stations[1].s, [400, 200, 100]);
    this.prevS = route.stations[0].s;
    this.resetCountdownForTarget();
  }

  private rebuildPlatformPrecisionMarkers(stationIdx: number): void {
    disposeGroupChildren(this.platformPrecisionGroup);
    const st = this.route.stations[stationIdx];
    if (!st) return;
    const sp = this.route.sampleAtS(st.s);
    const mg = new THREE.Group();
    mg.position.copy(sp.pos);
    mg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sp.flatRight, WORLD_UP, sp.tan.clone().negate()));

    // Gold & white bullseye chevron stripe on coping edge directly at the stop mark
    const bullTex = makeBullseyeStripeTexture();
    const bullMat = new THREE.MeshBasicMaterial({ map: bullTex });
    const bull = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 1.8), bullMat);
    bull.position.set(-2.02, 1.02, STOP_BOARD_LOCAL_Z);
    mg.add(bull);

    // 50 m / 25 m / 10 m platform countdown marker posts (+Z faces oncoming train in -tan basis)
    const postMat = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.72 });
    const postGeo = new THREE.CylinderGeometry(0.04, 0.055, 1.35, 6);
    const plateGeo = new THREE.PlaneGeometry(0.68, 0.68);
    for (const d of [50, 25, 10]) {
      const zLocal = STOP_BOARD_LOCAL_Z + d;
      if (Math.abs(zLocal) > st.platformLen * 0.5 + 14) continue;
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(-2.48, 1.62, zLocal);
      const tex = makePrecisionPipTexture(d);
      const plate = new THREE.Mesh(plateGeo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      plate.position.set(-2.48, 2.38, zLocal);
      mg.add(post, plate);
    }

    this.platformPrecisionGroup.add(mg);
  }

  public setSpeedBonusMPH(bonus: number): void {
    this.speedBonusMPH = Math.max(0, bonus);
  }

  public buildMailCatchers(catchers: MailCatcherDef[]): void {
    disposeGroupChildren(this.mailCatchersGroup);
    this.mailPouchRefs.clear();
    if (catchers.length === 0) return;

    const timberMat = new THREE.MeshStandardMaterial({ color: 0x4b3320, roughness: 0.9 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x26282b, metalness: 0.65, roughness: 0.42 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x5c2e16, roughness: 0.72 });
    const crimsonMat = new THREE.MeshStandardMaterial({ color: 0x9e1f1c, roughness: 0.58 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9ab4c, metalness: 0.78, roughness: 0.28 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x26201b, roughness: 0.8 });

    for (const c of catchers) {
      // 1. Timber & cast-iron Mail Exchange gallows gantry beside the line
      const sp = this.route.sampleAtS(wrapMod(c.s, this.route.totalLength));
      const g = new THREE.Group();
      g.position.set(sp.pos.x + sp.flatRight.x * 3.45, sp.pos.y - 0.15, sp.pos.z + sp.flatRight.z * 3.45);
      const faceDir = sp.tan.clone().negate();
      const rightV = new THREE.Vector3().crossVectors(WORLD_UP, faceDir).normalize();
      g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rightV, WORLD_UP, faceDir));

      const baseCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.55, 8), ironMat);
      baseCollar.position.y = 0.25;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.9, 0.22), timberMat);
      post.position.y = 2.45;
      const topArm = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.14, 0.14), ironMat);
      topArm.position.set(-0.66, 4.62, 0);
      const botArm = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.10, 0.10), ironMat);
      botArm.position.set(-0.56, 2.35, 0);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.55, 0.10), timberMat);
      brace.position.set(-0.42, 4.08, 0);
      brace.rotation.z = Math.PI * 0.28;
      // UP x (-tan) = +flatRight, so -X points inward toward the track centerline (+3.45 - 1.18 = +2.27 m)
      g.add(baseCollar, post, topArm, botArm, brace);

      const pouchGroup = new THREE.Group();
      pouchGroup.position.set(-1.18, 3.48, 0);
      const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 12), brassMat);
      topRing.position.y = 0.92;
      const botRing = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.022, 6, 12), brassMat);
      botRing.position.y = -0.92;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 1.65, 10), leatherMat);
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.265, 0.22, 10), crimsonMat);
      strap.position.y = 0.15;
      const cipher = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.56), brassMat);
      cipher.position.y = 0.15;
      pouchGroup.add(topRing, botRing, body, strap, cipher);
      g.add(pouchGroup);
      this.mailPouchRefs.set(c.id, pouchGroup);
      this.mailCatchersGroup.add(g);

      // 2. Yellow advance "MAIL CATCH 250m" marker board
      const advS = wrapMod(c.s - 250, this.route.totalLength);
      const asp = this.route.sampleAtS(advS);
      if (!asp.inTunnel) {
        const bg = new THREE.Group();
        bg.position.set(asp.pos.x + asp.flatRight.x * 3.85, asp.pos.y - 0.15, asp.pos.z + asp.flatRight.z * 3.85);
        const aFaceDir = asp.tan.clone().negate();
        const aRightV = new THREE.Vector3().crossVectors(WORLD_UP, aFaceDir).normalize();
        bg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(aRightV, WORLD_UP, aFaceDir));
        const bPost = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.0, 6), timberMat);
        bPost.position.y = 1.5;
        const tex = makeMailBoardTexture(c.minMPH, c.maxMPH);
        const face = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.3), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.48 }));
        face.position.set(0, 2.95, 0.04);
        const back = new THREE.Mesh(new THREE.PlaneGeometry(1.77, 1.32), backMat);
        back.position.set(0, 2.95, -0.03);
        back.rotation.y = Math.PI;
        bg.add(bPost, face, back);
        this.mailCatchersGroup.add(bg);
      }
    }
  }

  public markMailCatcherCaught(id: string): void {
    const pouch = this.mailPouchRefs.get(id);
    if (pouch) pouch.visible = false;
  }

  public buildBrakingBoards(targetS: number, offsetsM: number[]): void {
    disposeGroupChildren(this.brakingBoardsGroup);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3a2f24, roughness: 0.88 });
    const postGeo = new THREE.CylinderGeometry(0.07, 0.09, 3.0, 6);
    const faceGeo = new THREE.PlaneGeometry(1.6, 1.2);
    const backGeo = new THREE.PlaneGeometry(1.62, 1.22);
    const backMat = new THREE.MeshStandardMaterial({ color: 0x26201b, roughness: 0.8 });

    for (const distM of offsetsM) {
      const s = wrapMod(targetS - distM, this.route.totalLength);
      const sp = this.route.sampleAtS(s);
      if (sp.inTunnel) continue;

      const bg = new THREE.Group();
      bg.position.set(sp.pos.x + sp.flatRight.x * 3.85, sp.pos.y - 0.15, sp.pos.z + sp.flatRight.z * 3.85);
      const faceDir = sp.tan.clone().negate();
      const rightV = new THREE.Vector3().crossVectors(WORLD_UP, faceDir).normalize();
      bg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rightV, WORLD_UP, faceDir));

      const post = new THREE.Mesh(postGeo, postMat);
      post.position.y = 1.5;
      const tex = makeBrakingBoardTexture(distM);
      const face = new THREE.Mesh(faceGeo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
      face.position.set(0, 2.95, 0.04);
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.set(0, 2.95, -0.03);
      back.rotation.y = Math.PI;
      bg.add(post, face, back);
      this.brakingBoardsGroup.add(bg);
    }
  }

  /** Configure deterministic scripted level signals & speed zones (disables random signal cycling). */
  public setScriptedLevel(
    scriptedSignals: Array<{ id: string; aspect: SignalAspect }>,
    scriptedZones: SpeedZone[],
    endStationS: number,
    boardOffsetsM: number[],
    targetStationIdx: number,
    startS: number,
    defaultLimitMPH = 55,
  ): void {
    this.scriptedMode = true;
    this.defaultLimitMPH = defaultLimitMPH;
    this.speedZones = scriptedZones.map((z) => ({ ...z }));
    this.rebuildSpeedBoards(buildScriptedSpeedBoardSpecs(this.speedZones, this.defaultLimitMPH, this.route.totalLength));
    const aspectMap = new Map(scriptedSignals.map((x) => [x.id, x.aspect]));
    for (const sig of this.signals) {
      const a = aspectMap.get(sig.id);
      if (a) sig.aspect = a;
      sig.clearedByStop = false;
      sig.redWaitTimer = 0;
      sig.spadTriggered = false;
      this.applySignalVisual(sig);
    }
    this.buildBrakingBoards(endStationS, boardOffsetsM);
    this.targetStationIdx = targetStationIdx;
    this.rebuildPlatformPrecisionMarkers(targetStationIdx);
    this.prevS = startS;
    this.resetCountdownForTarget(false);
    this.overspeedTimer = 0;
    this.comfort.reset();
  }

  public clearScriptedLevel(): void {
    this.scriptedMode = false;
    this.defaultLimitMPH = 55;
    this.speedZones = this.baseSpeedZones.map((z) => ({ ...z }));
    this.rebuildSpeedBoards(this.baseSpeedBoardSpecs);
    disposeGroupChildren(this.mailCatchersGroup);
    this.mailPouchRefs.clear();
    for (const sig of this.signals) {
      const a = this.baseSignalAspects.get(sig.id);
      if (a) sig.aspect = a;
      sig.clearedByStop = false;
      sig.redWaitTimer = 0;
      sig.spadTriggered = false;
      this.applySignalVisual(sig);
    }
    this.comfort.reset();
  }

  public syncFromSave(d: SaveData): void {
    this.pounds = Math.max(0, Math.round(d.pounds));
    this.completedStops = Math.max(0, Math.round(d.completedStops));
    this.bestSmoothScore = Math.max(0, Math.round(d.bestSmoothScore));
    this.violations = Math.max(0, Math.round(d.violations));
  }

  private loadSave(): void {
    if (!this.saveBridge) return;
    this.syncFromSave(this.saveBridge.load());
  }

  private save(): void {
    if (!this.saveBridge) return;
    this.saveBridge.save({
      pounds: Math.round(this.pounds),
      completedStops: this.completedStops,
      bestSmoothScore: Math.round(this.bestSmoothScore),
      violations: this.violations,
    });
  }

  public showToast(text: string, kind: 'info' | 'warn' | 'bad' | 'good' = 'info', duration = 4.2): void {
    this.toastMsg = { text, kind, timer: duration };
  }

  public resetSave(): void {
    this.pounds = 100;
    this.completedStops = 0;
    this.bestSmoothScore = 0;
    this.violations = 0;
    this.save();
    this.showToast('Career save reset (£100 starting balance).', 'info');
  }

  public spendPounds(cost: number): boolean {
    if (this.pounds < cost) return false;
    this.pounds = Math.round(this.pounds - cost);
    this.save();
    return true;
  }

  public addPounds(amount: number): void {
    if (amount <= 0) return;
    this.pounds = Math.round(this.pounds + amount);
    this.save();
  }

  private signedForwardDist(fromS: number, toS: number): number {
    return wrapMod(toS - fromS, this.route.totalLength);
  }

  private resetCountdownForTarget(fromTeleport = false): void {
    const st = this.route.stations[this.targetStationIdx];
    const dist = this.signedForwardDist(this.prevS, st.s);
    this.legDistanceM = dist;
    this.legDrivenM = 0;
    this.legTeleported = fromTeleport;
    // Fair 1936 timetable pacing: ~24–28 MPH average + 60 s margin
    this.countdownSec = Math.max(120, Math.round(dist / 11.2 + 55));
    this.stopViolations = 0;
    this.boardingTimer = 0;
  }

  private buildSpeedZonesAndBoards(): void {
    const r = this.route;
    const zones: SpeedZone[] = [];

    // 20 MPH through all 4 Victorian stations
    for (const st of r.stations) {
      zones.push({ sStart: st.s - 180, sEnd: st.s + 140, limitMPH: 20, reason: st.name });
    }
    // 35 MPH on both stone viaducts
    for (const v of r.viaducts) {
      zones.push({ sStart: v.sStart - 160, sEnd: v.sEnd + 80, limitMPH: 35, reason: v.name });
    }
    // 35 MPH inside Ben Kestrel spiral rock tunnel
    zones.push({ sStart: r.tunnel.sStart - 180, sEnd: r.tunnel.sEnd + 60, limitMPH: 35, reason: 'Ben Kestrel Spiral Tunnel' });
    // 40 MPH descending the Snowy Summit bank
    zones.push({ sStart: r.landmarks.summitS, sEnd: 19100, limitMPH: 40, reason: 'Summit Descent' });

    this.speedZones = zones;

    const stById = (id: string) => r.stations.find((st) => st.id === id) ?? r.stations[0];
    const brae = stById('braehead');
    const glen = stById('glenmore_bridge');
    const cairn = stById('cairn_moor');
    const pine = stById('pinecrest');
    const kest = stById('kestrel_falls');

    // Place upright vintage circular speed limit boards along right trackside!
    const boardSpecs: Array<{ s: number; mph: number }> = [
      { s: brae.s + 145, mph: 55 },
      { s: r.viaducts[0].sStart - 165, mph: 35 },
      { s: r.viaducts[0].sEnd + 85, mph: 55 },
      { s: glen.s - 185, mph: 20 },
      { s: glen.s + 145, mph: 55 },
      { s: 8200, mph: 60 }, // Open Peat Moor express stretch
      { s: cairn.s - 185, mph: 20 },
      { s: cairn.s + 145, mph: 50 },
      { s: r.tunnel.sStart - 185, mph: 35 },
      { s: r.tunnel.sEnd + 70, mph: 50 },
      { s: r.viaducts[1].sStart - 165, mph: 35 },
      { s: r.viaducts[1].sEnd + 85, mph: 45 },
      { s: pine.s - 185, mph: 20 },
      { s: pine.s + 145, mph: 40 },
      { s: kest.s - 185, mph: 20 },
      { s: kest.s + 145, mph: 55 },
    ];

    this.baseSpeedBoardSpecs = boardSpecs;
    this.rebuildSpeedBoards(boardSpecs);
  }

  private rebuildSpeedBoards(boardSpecs: Array<{ s: number; mph: number }>): void {
    disposeGroupChildren(this.speedBoardsGroup);
    const r = this.route;
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3a2f24, roughness: 0.88 });
    const postGeo = new THREE.CylinderGeometry(0.08, 0.1, 3.3, 6);
    const faceGeo = new THREE.CircleGeometry(0.72, 24);
    const backGeo = new THREE.CircleGeometry(0.74, 24);
    const backMat = new THREE.MeshStandardMaterial({ color: 0x26201b, roughness: 0.8 });
    const texCache = new Map<number, THREE.CanvasTexture>();

    for (const b of boardSpecs) {
      const s = wrapMod(b.s, r.totalLength);
      const sp = r.sampleAtS(s);
      if (sp.inTunnel) continue;
      let tex = texCache.get(b.mph);
      if (!tex) { tex = makeSpeedBoardTexture(b.mph); texCache.set(b.mph, tex); }

      const bg = new THREE.Group();
      const px = sp.pos.x + sp.flatRight.x * 3.8;
      const pz = sp.pos.z + sp.flatRight.z * 3.8;
      bg.position.set(px, sp.pos.y - 0.15, pz);
      // Orient +Z face BACK toward oncoming train (-tan)
      const faceDir = sp.tan.clone().negate();
      const rightV = new THREE.Vector3().crossVectors(WORLD_UP, faceDir).normalize();
      bg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rightV, WORLD_UP, faceDir));

      const post = new THREE.Mesh(postGeo, postMat);
      post.position.y = 1.65;
      const face = new THREE.Mesh(faceGeo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
      face.position.set(0, 3.2, 0.04);
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.set(0, 3.2, -0.02);
      back.rotation.y = Math.PI;
      bg.add(post, face, back);
      this.speedBoardsGroup.add(bg);
    }
  }

  public getSpeedLimitMPH(sRaw: number): number {
    return resolveSpeedLimitAtS(
      sRaw,
      this.speedZones,
      this.defaultLimitMPH,
      this.route.totalLength,
      this.speedBonusMPH,
    );
  }

  private buildSemaphores(): void {
    const r = this.route;
    const stById = (id: string) => r.stations.find((st) => st.id === id) ?? r.stations[0];
    const brae = stById('braehead');
    const glen = stById('glenmore_bridge');
    const cairn = stById('cairn_moor');
    const pine = stById('pinecrest');
    const kest = stById('kestrel_falls');
    // Thoughtfully placed clear of viaduct deck edges and tunnel bores
    const specs: Array<{ id: string; label: string; s: number; initial: SignalAspect }> = [
      { id: 'sig_brae_dep', label: 'Braehead Starter', s: brae.s + 290, initial: 'green' },
      { id: 'sig_glen_v_app', label: 'Glenmore Viaduct', s: r.viaducts[0].sStart - 240, initial: 'green' },
      { id: 'sig_glen_app', label: 'Glenmore Home', s: glen.s - 340, initial: 'yellow' },
      { id: 'sig_glen_dep', label: 'Glenmore Starter', s: glen.s + 260, initial: 'green' },
      { id: 'sig_moor_mid', label: 'Peat Moor Box', s: 8800, initial: 'red' },
      { id: 'sig_cairn_app', label: 'Cairn Moor Home', s: cairn.s - 280, initial: 'yellow' },
      { id: 'sig_tun_app', label: 'Ben Kestrel Lower', s: r.tunnel.sStart - 240, initial: 'yellow' },
      { id: 'sig_tun_exit', label: 'Ben Kestrel Upper', s: r.tunnel.sEnd + 240, initial: 'green' },
      { id: 'sig_kest_v_app', label: 'Kestrel Gorge', s: r.viaducts[1].sStart - 220, initial: 'green' },
      { id: 'sig_pine_app', label: 'Pinecrest Home', s: pine.s - 320, initial: 'yellow' },
      { id: 'sig_pine_dep', label: 'Pinecrest Starter', s: pine.s + 260, initial: 'green' },
      { id: 'sig_summit', label: 'Cairn Summit Pass', s: 17300, initial: 'green' },
      { id: 'sig_kest_app', label: 'Kestrel Falls Home', s: kest.s - 330, initial: 'yellow' },
    ];

    const postMat = new THREE.MeshStandardMaterial({ color: 0x3b3026, roughness: 0.85 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4ecd6, roughness: 0.6 });
    const redArmMat = new THREE.MeshStandardMaterial({ color: 0xc22b1f, roughness: 0.48 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.55, metalness: 0.7 });

    for (const spSpec of specs) {
      const s = wrapMod(spSpec.s, r.totalLength);
      const sp = r.sampleAtS(s);
      const sg = new THREE.Group();
      const px = sp.pos.x + sp.flatRight.x * 3.55;
      const pz = sp.pos.z + sp.flatRight.z * 3.55;
      sg.position.set(px, sp.pos.y - 0.15, pz);

      const faceDir = sp.tan.clone().negate();
      const rightV = new THREE.Vector3().crossVectors(WORLD_UP, faceDir).normalize();
      sg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rightV, WORLD_UP, faceDir));

      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 7.6, 0.24), postMat);
      post.position.y = 3.8;
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 0.65), metalMat);
      base.position.y = 0.25;
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 4), whiteMat);
      finial.position.y = 7.85;
      sg.add(base, post, finial);

      // Pivoting semaphore arm extending right from post (viewed from oncoming train)
      const armGroup = new THREE.Group();
      armGroup.position.set(0, 6.75, 0.18);
      const armBlade = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.34, 0.08), redArmMat);
      armBlade.position.set(-0.82, 0, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.1), whiteMat);
      stripe.position.set(-1.35, 0, 0);
      armGroup.add(armBlade, stripe);
      sg.add(armGroup);

      // Glowing spectacle lamp facing oncoming locomotive
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x4dff7e });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), lampMat);
      lamp.position.set(0, 6.05, 0.26);
      const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.26, 10), metalMat);
      hood.rotation.x = Math.PI / 2;
      hood.position.set(0, 6.05, 0.12);
      sg.add(hood, lamp);

      const sig: SemaphoreSignal = {
        id: spSpec.id,
        label: spSpec.label,
        s,
        aspect: spSpec.initial,
        clearedByStop: false,
        redWaitTimer: 0,
        spadTriggered: false,
        armGroup,
        lampMat,
      };
      this.applySignalVisual(sig);
      this.signals.push(sig);
      this.group.add(sg);
    }
  }

  private applySignalVisual(sig: SemaphoreSignal): void {
    if (sig.aspect === 'green') {
      sig.armGroup.rotation.z = -Math.PI * 0.26; // Raised clear
      sig.lampMat.color.setHex(0x4dff7e).multiplyScalar(1.35);
    } else if (sig.aspect === 'yellow') {
      sig.armGroup.rotation.z = -Math.PI * 0.11; // Caution half-raised
      sig.lampMat.color.setHex(0xffc93d).multiplyScalar(1.35);
    } else {
      sig.armGroup.rotation.z = 0; // Horizontal DANGER STOP
      sig.lampMat.color.setHex(0xff3b30).multiplyScalar(1.35);
    }
  }

  private buildStationStopMarkers(): void {
    const stopTex = makeStopMarkerTexture();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.7 });
    const glowStripMat = new THREE.MeshBasicMaterial({
      color: 0xffd257,
      transparent: true,
      opacity: 0.75,
    });

    for (const st of this.route.stations) {
      const sp = this.route.sampleAtS(st.s);
      const mg = new THREE.Group();
      mg.position.copy(sp.pos);
      mg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sp.flatRight, WORLD_UP, sp.tan.clone().negate()));

      // Painted golden stopping zone strip along platform coping edge
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, st.platformLen * 0.65), glowStripMat.clone());
      strip.position.set(-2.05, 1.0, 0);
      mg.add(strip);
      this.stopZoneMeshes.push(strip);

      // Upright "STOP" board aligned so halting loco front buffer beam alongside it puts s ≈ st.s
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.7, 6), postMat);
      post.position.set(-2.5, 2.25, STOP_BOARD_LOCAL_Z);
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 0.75),
        new THREE.MeshBasicMaterial({ map: stopTex, side: THREE.DoubleSide })
      );
      sign.position.set(-2.5, 3.3, STOP_BOARD_LOCAL_Z);
      mg.add(post, sign);

      this.group.add(mg);
    }
  }

  public setTargetStationByIndex(idx: number, currentS: number, fromTeleport = false): void {
    this.targetStationIdx = ((idx % this.route.stations.length) + this.route.stations.length) % this.route.stations.length;
    this.rebuildPlatformPrecisionMarkers(this.targetStationIdx);
    this.prevS = currentS;
    this.comfort.reset();
    this.resetCountdownForTarget(fromTeleport);
  }

  public setUpcomingSignalAspect(aspect: SignalAspect, currentS: number): void {
    let best: SemaphoreSignal | null = null;
    let bestDist = Infinity;
    for (const sig of this.signals) {
      const d = this.signedForwardDist(currentS, sig.s);
      if (d > 5 && d < bestDist) {
        bestDist = d;
        best = sig;
      }
    }
    if (best) {
      best.aspect = aspect;
      best.clearedByStop = false;
      best.redWaitTimer = 0;
      best.spadTriggered = false;
      this.applySignalVisual(best);
    }
  }

  public setSignalAspect(id: string, aspect: SignalAspect): void {
    const sig = this.signals.find((sg) => sg.id === id);
    if (!sig) return;
    sig.aspect = aspect;
    sig.clearedByStop = false;
    sig.redWaitTimer = 0;
    sig.spadTriggered = false;
    this.applySignalVisual(sig);
  }

  public stepComfort(dt: number, accelMs2: number, absSpeedMPH: number): void {
    if (!this.scriptedMode && dt > 0) {
      this.comfort.step(dt, accelMs2, absSpeedMPH);
    }
  }

  public update(
    dt: number,
    physics: SteamPhysics,
    onSpadEmergency: (signalId: string) => void,
    onStationComplete: () => void,
    onStationMissed?: () => void,
    comfortSteppedExternally = false
  ): OperationsTelemetry {
    const s = physics.state.s;
    const total = this.route.totalLength;
    const speedMPH = physics.state.absSpeedMPH;

    if (this.toastMsg) {
      this.toastMsg.timer -= dt;
      if (this.toastMsg.timer <= 0) this.toastMsg = null;
    }

    // Gentle dynamic cycling of distant signals (disabled in scripted levels for zero randomness)
    if (!this.scriptedMode) {
      this.cycleTimer += dt;
      if (this.cycleTimer > 18) {
        this.cycleTimer = 0;
        for (const sig of this.signals) {
          const d = this.signedForwardDist(s, sig.s);
          if (d > 750 && d < total - 400 && !sig.clearedByStop) {
            const roll = Math.random();
            sig.aspect = roll < 0.62 ? 'green' : roll < 0.86 ? 'yellow' : 'red';
            sig.spadTriggered = false;
            this.applySignalVisual(sig);
          }
        }
      }
    }

    // Find nearest upcoming signal & handle RED 4-second clearing (Free Roam only) / SPAD detection
    let upcoming: OperationsTelemetry['upcomingSignal'] = null;
    let bestSigDist = Infinity;
    for (const sig of this.signals) {
      const d = this.signedForwardDist(s, sig.s);
      if (d > 2 && d < bestSigDist) {
        bestSigDist = d;
        upcoming = { label: sig.label, aspect: sig.aspect, distanceM: d, waitingSec: sig.redWaitTimer };
      }

      // Safe 4-second stop before RED signal clears it to GREEN (Free Roam only; scripted levels own aspects)
      if (!this.scriptedMode && sig.aspect === 'red' && d > 2 && d <= 85 && speedMPH < 0.8) {
        sig.redWaitTimer += dt;
        if (sig.redWaitTimer >= 4.0) {
          sig.aspect = 'green';
          sig.clearedByStop = true;
          sig.redWaitTimer = 0;
          this.applySignalVisual(sig);
          this.showToast(`Signal CLEAR — ${sig.label} lowered to Green.`, 'good', 4.0);
        }
      } else if (this.scriptedMode || d > 95 || d < 2) {
        sig.redWaitTimer = 0;
      }

      // Detect passing signal (wrapped delta from prevS to s)
      const prevD = this.signedForwardDist(this.prevS, sig.s);
      const currD = this.signedForwardDist(s, sig.s);
      const crossed = prevD < 60 && currD > total - 60 && physics.state.speedMs > 0.2;
      if (crossed && sig.aspect === 'red' && !sig.spadTriggered) {
        sig.spadTriggered = true;
        onSpadEmergency(sig.id);
        if (!this.scriptedMode) {
          this.pounds = Math.max(0, this.pounds - 40);
          this.violations++;
          this.stopViolations++;
          this.save();
          this.showToast(`SPAD! Passed RED signal (${sig.label}) — Emergency Brake & -£40`, 'bad', 6.0);
        } else {
          this.showToast(`SPAD! Passed RED signal (${sig.label}) — Emergency Brake!`, 'bad', 6.0);
        }
      }
      // Reset flag well behind player
      if (d > 1500 && d < 2500) {
        sig.spadTriggered = false;
        sig.clearedByStop = false;
      }
    }

    // Trackside speed limit & persistent overspeed fine (Free Roam only; LevelRunner scores Discipline)
    const speedLimitMPH = this.getSpeedLimitMPH(s);
    const overspeeding = speedMPH > speedLimitMPH + 3;
    if (overspeeding && !this.scriptedMode) {
      this.overspeedTimer += dt;
      if (this.overspeedTimer >= 5.0) {
        this.overspeedTimer = 0;
        this.pounds = Math.max(0, this.pounds - 5);
        this.violations++;
        this.stopViolations++;
        this.save();
        this.showToast(`Overspeeding (${Math.round(speedMPH)} / ${speedLimitMPH} MPH) — Fine -£5`, 'warn', 3.5);
      }
    } else if (this.scriptedMode) {
      this.overspeedTimer = 0;
    } else {
      this.overspeedTimer = Math.max(0, this.overspeedTimer - dt * 1.5);
    }

    // Track forward driven distance for pay eligibility (teleports reset & disqualify leg)
    const drivenDelta = physics.state.distanceDrivenM - this.lastDrivenM;
    this.lastDrivenM = physics.state.distanceDrivenM;
    if (!this.legTeleported && drivenDelta > 0 && physics.state.speedMs > 0) {
      this.legDrivenM += drivenDelta;
    }

    // Timetable countdown & target station stopping / boarding check
    let targetSt = this.route.stations[this.targetStationIdx];
    let signedOffsetM = computeSignedStationOffset(s, targetSt.s, total);

    // Missed station (> 400 m past): advance to next station without payout (Free Roam only; LevelRunner owns levels)
    if (!this.scriptedMode && isMissedStation(signedOffsetM, this.legDistanceM)) {
      const missedName = targetSt.name;
      this.targetStationIdx = (this.targetStationIdx + 1) % this.route.stations.length;
      targetSt = this.route.stations[this.targetStationIdx];
      this.prevS = s;
      this.resetCountdownForTarget(false);
      signedOffsetM = computeSignedStationOffset(s, targetSt.s, total);
      this.showToast(`Missed ${missedName} (>400 m past) — next stop: ${targetSt.name}`, 'warn', 5.0);
      onStationMissed?.();
    }

    const inStopZone = Math.abs(signedOffsetM) <= targetSt.platformLen * 0.56;
    const overshootM = signedOffsetM < 0 ? -signedOffsetM : 0;
    const canSetBack = signedOffsetM < -targetSt.platformLen * 0.56 && signedOffsetM >= -400;

    // Pulse golden stopping zone marker on target station
    const pulse = 0.52 + 0.35 * Math.sin(performance.now() * 0.005);
    this.stopZoneMeshes.forEach((m, idx) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      if (idx === this.targetStationIdx) {
        mat.color.setHex(inStopZone ? 0x5eff87 : 0xffd257);
        mat.opacity = pulse;
      } else {
        mat.color.setHex(0xcab688);
        mat.opacity = 0.25;
      }
    });

    if (physics.state.distanceDrivenM > 1) {
      this.countdownSec = Math.max(-999, this.countdownSec - dt);
    }
    if (!this.scriptedMode && !comfortSteppedExternally && dt > 0) {
      this.comfort.step(dt, physics.state.accelMs2, speedMPH);
    }

    let boardingActive = false;
    if (!this.scriptedMode && inStopZone && speedMPH < 0.85) {
      boardingActive = true;
      this.boardingTimer += dt;
      if (this.boardingTimer >= 4.0) {
        const payEligible = isLegPayEligible(this.legTeleported, this.legDrivenM, this.legDistanceM);
        if (payEligible) {
          // Compute rich 1936 passenger comfort & punctuality score (unified ComfortTracker model)
          const accuracyPts = Math.round(Math.max(0, 1 - Math.abs(signedOffsetM) / (targetSt.platformLen * 0.55)) * 35);
          const punctualPts = this.countdownSec >= 0 ? 35 : Math.max(5, Math.round(35 + this.countdownSec * 0.35));
          const smoothPct = Math.round(Math.max(20, Math.min(100, this.comfort.scorePct)));
          const smoothPts = Math.round(smoothPct * 0.35);
          const cleanBonus = this.stopViolations === 0 ? 25 : 0;
          const payout = 35 + accuracyPts + punctualPts + smoothPts + cleanBonus;

          this.pounds += payout;
          this.completedStops++;
          if (smoothPct > this.bestSmoothScore) this.bestSmoothScore = smoothPct;
          this.save();

          this.lastScoreSummary = `${targetSt.name}: +£${payout} (Smooth ${smoothPct}%)`;
          this.showToast(`Boarded at ${targetSt.name}! +£${payout} • Smooth Stop ${smoothPct}%`, 'good', 5.5);
        } else {
          this.lastScoreSummary = `${targetSt.name}: £0 (leg not driven)`;
          this.showToast(`Arrived at ${targetSt.name} — £0 (drive the leg to earn pay)`, 'warn', 5.0);
        }

        physics.refillSupplies();
        if (targetSt.isWaterStop) {
          physics.state.waterLevel = Math.max(physics.state.waterLevel, 96);
        }
        physics.resetSmoothStopTracker();
        this.comfort.reset();
        this.targetStationIdx = (this.targetStationIdx + 1) % this.route.stations.length;
        this.rebuildPlatformPrecisionMarkers(this.targetStationIdx);
        this.prevS = s;
        this.resetCountdownForTarget(false);
        onStationComplete();
      }
    } else {
      this.boardingTimer = Math.max(0, this.boardingTimer - dt * 1.2);
    }

    this.prevS = s;

    return {
      pounds: this.pounds,
      completedStops: this.completedStops,
      speedLimitMPH,
      overspeeding,
      nextStation: targetSt,
      distanceToStationM: Math.max(0, signedOffsetM),
      signedDistanceToStationM: signedOffsetM,
      overshootM,
      canSetBack,
      countdownSec: this.countdownSec,
      inStopZone,
      boardingProgress: Math.min(1, this.boardingTimer / 4.0),
      boardingActive,
      upcomingSignal: upcoming && upcoming.distanceM < 1200 ? upcoming : null,
      violations: this.violations,
      lastScoreSummary: this.lastScoreSummary,
      toast: this.toastMsg ? { text: this.toastMsg.text, kind: this.toastMsg.kind } : null,
    };
  }

  public dispose(): void {
    disposeObject3D(this.group, { disposeTextures: true });
    this.signals.length = 0;
    this.stopZoneMeshes.length = 0;
    this.mailPouchRefs.clear();
  }
}
