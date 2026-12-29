import * as THREE from 'three';
import { createRouteSample, type RouteData } from '../world/routeData';
import type { SteamPhysicsState } from '../train/physics';
import { clamp, expLerpFactor, lerp } from '../world/noise';
import { sampleTerrainHeight } from '../world/terrainMath';
import { computeSignedStationOffset } from '../world/operationsLogic';
import { StaticMeshBatcher, disposeObject3D } from '../world/geometryMerge';

export type MomentId = 'deer' | 'snowdrift' | 'aurora' | 'ghost' | 'piper';

export function computePiperPlacement(route: RouteData): {
  x: number;
  z: number;
  piperY: number;
  groundY: number;
  cragBottomY: number;
} {
  const pSp = route.sampleAtS(route.landmarks.piperS);
  const x = pSp.pos.x + pSp.flatRight.x * 14.5;
  const z = pSp.pos.z + pSp.flatRight.z * 14.5;
  const piperY = pSp.pos.y - 8.5;
  const groundY = Math.min(
    sampleTerrainHeight(route, x, z),
    sampleTerrainHeight(route, x + 5, z),
    sampleTerrainHeight(route, x - 5, z),
    sampleTerrainHeight(route, x, z + 5),
    sampleTerrainHeight(route, x, z - 5),
  );
  return { x, z, piperY, groundY, cragBottomY: Math.min(groundY, piperY) - 4.0 };
}

export interface MomentsCallbacks {
  onSpeak(line: string): void;
  onDiscover(id: MomentId, logEntry: string): void;
  onPenalty?(id: string, repLoss: number, message: string): void;
  onDeerCleared?(): void;
  onTriggerBagpipes(): void;
  onCaption(text: string): void;
}

export interface MomentsState {
  auroraTarget: number;     // 0..1 fed to atmosphere.setAuroraOpacity
  snowdriftDragN: number;   // Extra drag when pushing through summit snowdrift
  activeLabel: string | null;
}

const DEER_COAT_MAT = new THREE.MeshStandardMaterial({ color: 0x7c4a28, roughness: 0.9 });
const DEER_ANTLER_MAT = new THREE.MeshStandardMaterial({ color: 0x3b2a1a, roughness: 0.85 });

function buildStylizedDeer(isStag: boolean): THREE.Group {
  const g = new THREE.Group();
  const temp = new THREE.Group();

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.52, 1.25), DEER_COAT_MAT);
  body.position.y = 1.05;
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 0.28), DEER_COAT_MAT);
  neck.position.set(0, 1.48, -0.52);
  neck.rotation.x = -0.35;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.42), DEER_COAT_MAT);
  head.position.set(0, 1.76, -0.72);
  temp.add(body, neck, head);

  for (const [lx, lz] of [[-0.18, -0.45], [0.18, -0.45], [-0.18, 0.45], [0.18, 0.45]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.92, 0.11), DEER_COAT_MAT);
    leg.position.set(lx, 0.46, lz);
    temp.add(leg);
  }
  if (isStag) {
    for (const sx of [-1, 1]) {
      const a1 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.58, 5), DEER_ANTLER_MAT);
      a1.position.set(sx * 0.18, 2.08, -0.68);
      a1.rotation.z = sx * -0.42;
      a1.rotation.x = -0.25;
      const a2 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.34, 4), DEER_ANTLER_MAT);
      a2.position.set(sx * 0.32, 2.18, -0.74);
      a2.rotation.z = sx * -0.8;
      temp.add(a1, a2);
    }
  }

  const batcher = new StaticMeshBatcher();
  for (const child of temp.children) {
    if (child instanceof THREE.Mesh) {
      batcher.addMesh(child);
      child.geometry.dispose();
    }
  }
  batcher.flushInto(g, isStag ? 'deer_stag' : 'deer_hind');
  return g;
}

function buildHighlandPiper(): THREE.Group {
  const g = new THREE.Group();
  const kilt = new THREE.MeshStandardMaterial({ color: 0x1b4d2e, roughness: 0.9 });
  const jacket = new THREE.MeshStandardMaterial({ color: 0x1f2630, roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xe3b896, roughness: 0.8 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x3b2210, roughness: 0.7 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.34), jacket);
  body.position.y = 1.18;
  const k = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.52, 8), kilt);
  k.position.y = 0.65;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), skin);
  head.position.y = 1.72;
  const bonnet = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.18, 0.12, 8), jacket);
  bonnet.position.y = 1.88;
  // Bagpipe drones fanning over left shoulder
  for (let i = 0; i < 3; i++) {
    const drone = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.92 + i * 0.14, 6), wood);
    drone.position.set(-0.24 - i * 0.06, 1.85, 0.14);
    drone.rotation.z = 0.25 + i * 0.12;
    drone.rotation.x = 0.25;
    g.add(drone);
  }
  g.add(body, k, head, bonnet);
  return g;
}

/**
 * Manages the 5 unforgettable Scripted Highland Moments along the 20.44 km line:
 *  1. Red Deer Herd at Dusk (blow whistle to scatter safely!)
 *  2. Snowdrift Breakthrough (heavy summit drag — keep boiler pressure up!)
 *  3. Northern Lights Over the Summit (shimmering green-and-violet Aurora Borealis)
 *  4. Foggy-Night Ghost Signal (1919 spectral pale-blue semaphore mystery)
 *  5. Sunrise Viaduct Piper (lone Highland piper + bagpipes below Glenmore Viaduct)
 */
export class HighlandMoments {
  public readonly group = new THREE.Group();
  public readonly state: MomentsState = {
    auroraTarget: 0,
    snowdriftDragN: 0,
    activeLabel: null,
  };

  private route: RouteData;
  private deerGroup = new THREE.Group();
  private deerBaseS = 2480;
  private deerOffset = 0;
  private deerScattering = false;
  private deerActive = false;
  private deerHit = false;

  private driftGroup = new THREE.Group();
  private driftS = 16250;
  private driftActive = false;
  private driftCleared = false;

  private ghostGroup = new THREE.Group();
  private ghostS = 9650;
  private ghostActive = false;
  private ghostWaitSec = 0;
  private ghostLogged = false;

  private piperGroup = new THREE.Group();
  private piperS = 4080;
  private piperPlayed = false;

  private auroraForced = false;
  private auroraLogged = false;
  private auroraLevel = 0;
  private normalPlayMode = false;
  private readonly scratchSample = createRouteSample();

  constructor(route: RouteData) {
    this.route = route;
    this.deerBaseS = route.landmarks.deerS;
    this.driftS = route.landmarks.snowdriftS;
    this.ghostS = route.landmarks.ghostS;
    this.piperS = route.landmarks.piperS;
    this.group.name = 'scripted_highland_moments';

    // 1. Red Deer Herd (stag + 2 hinds)
    const stag = buildStylizedDeer(true);
    const hind1 = buildStylizedDeer(false);
    hind1.position.set(1.9, 0, 1.4);
    hind1.scale.setScalar(0.86);
    const hind2 = buildStylizedDeer(false);
    hind2.position.set(-1.6, 0, 2.2);
    hind2.scale.setScalar(0.82);
    this.deerGroup.add(stag, hind1, hind2);
    this.deerGroup.visible = false;
    this.group.add(this.deerGroup);

    // 2. Summit Snowdrift bank across rails
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xeaf2fa,
      emissive: 0xc2d4e6,
      emissiveIntensity: 0.25,
      roughness: 0.9,
    });
    for (let i = 0; i < 6; i++) {
      const mound = new THREE.Mesh(new THREE.DodecahedronGeometry(1.65 + (i % 2) * 0.4, 1), snowMat);
      mound.scale.set(2.2, 0.72, 2.6);
      mound.position.set((i % 2 === 0 ? -0.6 : 0.7), 0.35, -5.0 + i * 2.1);
      this.driftGroup.add(mound);
    }
    this.driftGroup.visible = false;
    this.group.add(this.driftGroup);

    // 3. Spectral pale-blue 1919 Ghost Signal (Peat Moor)
    const ghostMat = new THREE.MeshBasicMaterial({
      color: 0x7fd8ff,
      transparent: true,
      opacity: 0.72,
    });
    const gPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 5.2, 0.24), ghostMat);
    gPost.position.set(2.8, 2.6, 0);
    const gArm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.34, 0.14), ghostMat);
    gArm.position.set(1.9, 4.4, 0);
    const gLamp = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), new THREE.MeshBasicMaterial({ color: 0xaef0ff }));
    gLamp.position.set(2.8, 4.4, 0.22);
    this.ghostGroup.add(gPost, gArm, gLamp);
    this.ghostGroup.visible = false;
    this.group.add(this.ghostGroup);

    // 4. Lone Highland Piper grounded upright on a multi-tiered granite crag below Glenmore Viaduct
    const placement = computePiperPlacement(this.route);
    const pSp = route.sampleAtS(this.piperS);
    this.piperGroup.position.set(placement.x, placement.piperY, placement.z);
    this.piperGroup.lookAt(pSp.pos.x, placement.piperY, pSp.pos.z);

    const cragMat = new THREE.MeshStandardMaterial({ color: 0x625d54, roughness: 0.94, flatShading: true });
    const mossMat = new THREE.MeshStandardMaterial({ color: 0x485636, roughness: 0.96, flatShading: true });
    const cragH = Math.max(4.0, (placement.piperY + 0.05) - placement.cragBottomY);
    const cragMain = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 7.5, cragH, 7), cragMat);
    cragMain.position.set(0, (placement.cragBottomY - placement.piperY) + cragH * 0.5, 0);
    const cragCap = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.9, 0.75, 7), mossMat);
    cragCap.position.set(0, -0.32, 0);
    const buttressA = new THREE.Mesh(new THREE.DodecahedronGeometry(3.8, 0), cragMat);
    buttressA.scale.set(1.15, Math.max(1.4, cragH * 0.14), 0.95);
    buttressA.position.set(-2.9, -cragH * 0.42, -1.6);
    const buttressB = new THREE.Mesh(new THREE.DodecahedronGeometry(3.5, 0), cragMat);
    buttressB.scale.set(1.05, Math.max(1.3, cragH * 0.12), 1.1);
    buttressB.position.set(2.8, -cragH * 0.48, 1.5);
    this.piperGroup.add(cragMain, cragCap, buttressA, buttressB);

    const piper = buildHighlandPiper();
    piper.scale.setScalar(1.35);
    this.piperGroup.add(piper);
    this.group.add(this.piperGroup);

    this.placeAtS(this.driftGroup, this.driftS);
    this.placeAtS(this.ghostGroup, this.ghostS);
  }

  private placeAtS(obj: THREE.Object3D, s: number): void {
    const sp = this.route.sampleAtS(s);
    obj.position.copy(sp.pos);
    const m = new THREE.Matrix4().makeBasis(sp.flatRight, new THREE.Vector3(0, 1, 0), sp.tan.clone().negate());
    obj.quaternion.setFromRotationMatrix(m);
  }

  /** Reset and place scripted level events cleanly on level start or Retry. */
  public configureForLevel(events: Array<{ id: MomentId; s: number }>): void {
    this.normalPlayMode = false;
    this.deerActive = false;
    this.deerScattering = false;
    this.deerHit = false;
    this.deerOffset = 0;
    this.deerGroup.visible = false;
    this.piperPlayed = true;
    this.driftActive = false;
    this.driftCleared = false;
    this.driftGroup.visible = false;
    this.ghostActive = false;
    this.ghostLogged = false;
    this.ghostWaitSec = 0;
    this.ghostGroup.visible = false;
    this.auroraForced = false;

    for (const evt of events) {
      if (evt.id === 'deer') {
        this.deerBaseS = evt.s;
        this.deerActive = true;
        this.deerGroup.visible = true;
        this.placeAtS(this.deerGroup, this.deerBaseS);
      } else if (evt.id === 'piper') {
        this.piperS = evt.s;
        this.piperPlayed = false;
      } else if (evt.id === 'snowdrift') {
        this.driftS = evt.s;
        this.driftActive = true;
        this.driftGroup.visible = true;
        this.placeAtS(this.driftGroup, this.driftS);
      } else if (evt.id === 'ghost') {
        this.ghostS = evt.s;
        this.ghostActive = true;
        this.ghostGroup.visible = true;
        this.placeAtS(this.ghostGroup, this.ghostS);
      } else if (evt.id === 'aurora') {
        this.auroraForced = true;
      }
    }
  }

  /** Enable all 5 Highland moments to appear naturally during Free Roam play. */
  public configureForNormalPlay(season?: string, weather?: string, timePreset?: string): void {
    this.normalPlayMode = true;
    this.deerActive = true;
    this.deerScattering = false;
    this.deerHit = false;
    this.deerOffset = 0;
    this.deerGroup.visible = true;
    this.placeAtS(this.deerGroup, this.deerBaseS);

    this.piperPlayed = false;

    this.driftCleared = false;
    const snowy = season === 'winter' || weather === 'snow';
    this.driftActive = snowy;
    this.driftGroup.visible = snowy;
    this.placeAtS(this.driftGroup, this.driftS);

    this.ghostLogged = false;
    this.ghostWaitSec = 0;
    const mistyOrDark = timePreset === 'dusk' || timePreset === 'night' || weather === 'mist';
    this.ghostActive = mistyOrDark;
    this.ghostGroup.visible = mistyOrDark;
    this.placeAtS(this.ghostGroup, this.ghostS);
  }

  /** Enable the Northern Lights sky effect without teleporting or awarding discovery. */
  public enableAurora(): void {
    this.auroraForced = true;
    this.state.activeLabel = 'Northern Lights Over the Summit';
  }

  public triggerMoment(
    id: MomentId,
    jumpToS: (s: number) => void,
    setAtmWeather: (time: 'dawn' | 'golden' | 'dusk' | 'night', season: 'spring' | 'summer' | 'autumn' | 'winter', wx: 'clear' | 'mist' | 'rain' | 'snow') => void,
    cb: MomentsCallbacks
  ): void {
    if (id === 'deer') {
      setAtmWeather('dusk', 'autumn', 'mist');
      this.deerActive = true;
      this.deerScattering = false;
      this.deerHit = false;
      this.deerOffset = 0;
      this.deerGroup.visible = true;
      this.placeAtS(this.deerGroup, this.deerBaseS);
      jumpToS(this.deerBaseS - 55);
      this.state.activeLabel = 'Red Deer Herd at Dusk';
      cb.onSpeak("Stag on the line ahead! Give her a crisp blast of the whistle to scatter 'em!");
    } else if (id === 'snowdrift') {
      setAtmWeather('dawn', 'winter', 'snow');
      this.driftActive = true;
      this.driftCleared = false;
      this.driftGroup.visible = true;
      jumpToS(this.driftS - 45);
      this.state.activeLabel = 'Snowdrift Breakthrough';
      cb.onSpeak("Heavy drift piled across the summit cut! Regulator wide, sanders on, keep the steam up!");
    } else if (id === 'aurora') {
      setAtmWeather('night', 'winter', 'clear');
      this.auroraForced = true;
      jumpToS(this.route.landmarks.summitS);
      this.state.activeLabel = 'Northern Lights Over the Summit';
      cb.onSpeak("Aye, look up north over the Cairn Pass... the Merry Dancers are out tonight.");
    } else if (id === 'ghost') {
      setAtmWeather('night', 'autumn', 'mist');
      this.ghostActive = true;
      this.ghostLogged = false;
      this.ghostWaitSec = 0;
      this.ghostGroup.visible = true;
      jumpToS(this.ghostS - 48);
      this.state.activeLabel = 'Foggy-Night Ghost Signal';
      cb.onSpeak("Hold fast, driver—that pale-blue board wasn't on the 1936 chart... stop and mind it!");
    } else if (id === 'piper') {
      setAtmWeather('dawn', 'summer', 'mist');
      this.piperPlayed = false;
      jumpToS(this.piperS - 55);
      this.state.activeLabel = 'Sunrise Viaduct Piper';
      cb.onSpeak("Listen through the dawn mist—a lone piper down by Glenmore's arches!");
    }
  }

  public update(
    dt: number,
    phys: SteamPhysicsState,
    whistleOn: boolean,
    timePreset: string,
    mistAmount: number,
    cb: MomentsCallbacks,
    season = 'summer',
    snowAmount = 0,
  ): MomentsState {
    // Organic normal-play activations (never require ?dev=1 Inspect drawer!)
    if (this.normalPlayMode) {
      if (!this.ghostActive && !this.ghostLogged && (timePreset === 'dusk' || timePreset === 'night' || mistAmount > 0.25)) {
        this.ghostActive = true;
        this.ghostGroup.visible = true;
        this.placeAtS(this.ghostGroup, this.ghostS);
      }
      if (!this.driftActive && !this.driftCleared && (season === 'winter' || snowAmount > 0.25)) {
        this.driftActive = true;
        this.driftGroup.visible = true;
        this.placeAtS(this.driftGroup, this.driftS);
      }
    }

    const total = this.route.totalLength;

    // 1. Red Deer scatter behavior on whistle (and reputation penalty on collision!)
    if (this.deerActive) {
      const dist = computeSignedStationOffset(phys.s, this.deerBaseS, total);
      if (dist > -20 && dist < 130 && whistleOn && !this.deerScattering && !this.deerHit) {
        this.deerScattering = true;
        cb.onSpeak("Grand blow on the chime! Off they bound into the heather.");
        cb.onDiscover('deer', 'Whistled the Red Deer herd clear of the line at dusk.');
        cb.onDeerCleared?.();
      } else if (
        !this.deerScattering &&
        !this.deerHit &&
        dist <= 4 &&
        dist >= -14 &&
        phys.absSpeedMPH >= 2
      ) {
        this.deerHit = true;
        this.deerActive = false;
        this.deerGroup.visible = false;
        cb.onSpeak("Blasted shame, driver! Should've blown the whistle for the stag.");
        cb.onPenalty?.('deer_hit', 25, 'Struck the Red Deer herd on the line! (-25 Reputation)');
      }
      if (this.deerScattering) {
        this.deerOffset += dt * 9.5;
        const sp = this.route.sampleAtSInto(this.deerBaseS, this.scratchSample);
        this.deerGroup.position.copy(sp.pos).addScaledVector(sp.flatRight, this.deerOffset);
        const children = this.deerGroup.children;
        for (let i = 0; i < children.length; i++) {
          const phase = this.deerOffset * 0.72 + i * 1.15;
          children[i].position.y = Math.abs(Math.sin(phase)) * 0.85;
          children[i].rotation.x = Math.cos(phase) * 0.18;
        }
        if (this.deerOffset > 28) {
          this.deerActive = false;
          this.deerGroup.visible = false;
          for (let i = 0; i < children.length; i++) {
            children[i].position.y = 0;
            children[i].rotation.x = 0;
          }
        }
      }
    }

    // 2. Snowdrift drag near summit cutting
    if (this.driftActive && !this.driftCleared) {
      const dSigned = computeSignedStationOffset(phys.s, this.driftS, total);
      if (Math.abs(dSigned) < 14) {
        this.state.snowdriftDragN = 210_000;
      } else {
        this.state.snowdriftDragN = 0;
      }
      if (dSigned < -10 && dSigned > -60) {
        this.driftCleared = true;
        this.driftGroup.visible = false;
        this.state.snowdriftDragN = 0;
        cb.onSpeak("Clean through the drift! What a grand old engine.");
        cb.onDiscover('snowdrift', 'Pushed through the winter snowdrift near the Snowy Summit.');
      }
    } else {
      this.state.snowdriftDragN = 0;
    }

    // 3. Northern Lights over the Snowy Summit (15.5–17.5 km at night OR manually triggered)
    const naturalAurora = timePreset === 'night' && phys.s > 15200 && phys.s < 17800;
    const targetA = this.auroraForced || naturalAurora ? 1.0 : 0.0;
    this.auroraLevel = lerp(this.auroraLevel, targetA, expLerpFactor(1.4, dt));
    this.state.auroraTarget = clamp(this.auroraLevel, 0, 1);
    if (!this.auroraLogged && this.auroraLevel >= 0.75) {
      this.auroraLogged = true;
      cb.onDiscover('aurora', 'Witnessed the Northern Lights arching over the Snowy Summit Pass.');
    }
    if (this.auroraForced && timePreset !== 'night') this.auroraForced = false;

    // 4. Foggy-Night Ghost Signal respectful stop check
    if (this.ghostActive && !this.ghostLogged) {
      const d = computeSignedStationOffset(phys.s, this.ghostS, total);
      if (d > -10 && d < 65 && phys.absSpeedMPH < 1.2) {
        this.ghostWaitSec += dt;
        if (this.ghostWaitSec >= 2.2) {
          this.ghostLogged = true;
          this.ghostGroup.visible = false;
          cb.onSpeak("She's faded into the peat mist. Best jot that 1919 tale in the Logbook!");
          cb.onDiscover('ghost', '1919 Mystery: Stopped for the spectral blue Peat Moor signal.');
        }
      }
    }

    // 5. Natural Glenmore Viaduct Sunrise Piper trigger
    if (!this.piperPlayed && timePreset === 'dawn' && mistAmount > 0.3 && Math.abs(computeSignedStationOffset(phys.s, this.piperS, total)) < 95) {
      this.piperPlayed = true;
      cb.onTriggerBagpipes();
      cb.onCaption('[Highland Bagpipes]');
      cb.onDiscover('piper', 'Heard the lone Highland piper below Glenmore Stone Viaduct at sunrise.');
    }

    return this.state;
  }

  public dispose(): void {
    disposeObject3D(this.group, { disposeTextures: true });
  }
}
