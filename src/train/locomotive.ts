import * as THREE from 'three';
import { collectWorldTextures, createContactShadowMaterial, type WorldTextures } from '../world/textures';
import { StaticMeshBatcher, mergeNormalizedGeometries, disposeObject3D, type MergeEntry } from '../world/geometryMerge';

export interface ValveGearSide {
  side: -1 | 1;
  sideRod: THREE.Mesh;
  mainRod: THREE.Mesh;
  pistonRod: THREE.Mesh;
  crosshead: THREE.Group;
  returnCrank: THREE.Mesh;
  eccentricRod: THREE.Mesh;
  expansionLink: THREE.Group;
  dieBlock: THREE.Mesh;
  radiusRod: THREE.Mesh;
  combinationLever: THREE.Mesh;
  unionLink: THREE.Mesh;
  valveSpindle: THREE.Mesh;
}

export interface LocomotiveRig {
  group: THREE.Group;
  /** World-space anchor helpers (local coordinates relative to loco origin) */
  chimneyLocal: THREE.Vector3;
  whistleLocal: THREE.Vector3;
  safetyLocal: THREE.Vector3;
  cylLeftLocal: THREE.Vector3;
  cylRightLocal: THREE.Vector3;
  update(wheelAngleRad: number, reverserCutoff: number): void;
  setValveGearVisible(visible: boolean): void;
  setHeadlamp(factor: number): void;
  setLivery(boilerHex: number): void;
  setHeadboard(title: string, sub: string): void;
  dispose(): void;
}

export const WHEEL_SPIN_SIGN = -1;
export const DRIVER_WHEEL_X = 0.745;
export const BOGIE_WHEEL_X = 0.735;

const R_DRIVE = 0.915;       // 6 ft (1.83 m) driving wheel radius
const R_BOGIE = 0.48;        // Front 4-wheel bogie wheel radius
const AXLE_Z = [-4.80, -2.75, -0.70] as const; // D1 (front), D2 (main), D3 (rear)
const MAIN_IDX = 1;
const CRANK_R = 0.34;
const RET_R = 0.17;
const L_MAIN = 2.85;         // Main connecting rod center-to-center
const LINK_Z = -4.95;
const LINK_Y = 1.48;
const LINK_TAIL = 0.38;
const CYL_REAR_Z = -6.58;
const VALVE_BASE_Z = -6.28;
const VALVE_Y = 1.48;
const UNION_Y = R_DRIVE - 0.16;

/** Pure dimensional bounds exported for headless contract tests (Phase 11 / 13). */
export const LOCO_BOUNDS = {
  width: 2.80,           // British loading gauge <= 2.82 m
  height: 4.00,          // British loading gauge <= 4.02 m (copper chimney rim cap)
  cabSideCenterX: 1.38,
  cabSideThickness: 0.07, // inner edge 1.345 m clears cab.ts inner panels (outer 1.34 m)
  cabRoofMaxY: 3.96,
  rearFrameEndZ: 2.74,
  rearDrawbarEndZ: 3.63,
  fallplateEndZ: 3.50,
  driverWheelX: DRIVER_WHEEL_X,
  bogieWheelX: BOGIE_WHEEL_X,
  wheelRadiusDrive: R_DRIVE,
  wheelRadiusBogie: R_BOGIE,
  axleZ: AXLE_Z,
  crankRadius: CRANK_R,
  chimneyLocal: { x: 0, y: 4.02, z: -7.35 },
  whistleLocal: { x: 0.18, y: 3.68, z: -0.35 },
  safetyLocal: { x: 0, y: 3.62, z: -1.10 },
  cylLeftLocal: { x: -1.26, y: 0.62, z: -7.15 },
  cylRightLocal: { x: 1.26, y: 0.62, z: -7.15 },
} as const;

function makeHeadboardTexture(title = 'HIGHLAND EXPRESS', sub = 'NO. 42 • 1936'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 80;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#201109';
  ctx.fillRect(0, 0, 256, 80);
  ctx.strokeStyle = '#d4a644';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 248, 72);
  ctx.fillStyle = '#f8e3a1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText(title, 128, 30, 232);
  ctx.font = 'italic 15px Georgia, serif';
  ctx.fillStyle = '#e5c16a';
  ctx.fillText(sub, 128, 56, 232);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Positions a rod mesh lying along local Z (length=1 base) exactly between (z1, y1) and (z2, y2). */
function alignRodZY(mesh: THREE.Mesh, z1: number, y1: number, z2: number, y2: number, x: number): void {
  const dz = z2 - z1;
  const dy = y2 - y1;
  const len = Math.hypot(dz, dy);
  mesh.position.set(x, (y1 + y2) * 0.5, (z1 + z2) * 0.5);
  mesh.rotation.x = Math.atan2(-dy, dz);
  mesh.scale.set(1, 1, Math.max(0.01, len));
}

/**
 * Builds merged right-side spoked wheel geometries (side = +1).
 * Left-side wheels rotate 180° around Y (never negative X scale, keeping triangle winding intact!).
 */
function buildWheelGeometries(
  radius: number,
  width: number,
  spokeCount: number,
  withCrankPin: boolean,
  label: string
): { hubGeo: THREE.BufferGeometry; tyreGeo: THREE.BufferGeometry; pinGeo: THREE.BufferGeometry | null } {
  const tyreEntries: MergeEntry[] = [];
  const hubEntries: MergeEntry[] = [];
  const tmp = new THREE.Object3D();

  const tyre = new THREE.TorusGeometry(radius - 0.055, 0.058, 8, 28);
  tmp.position.set(0, 0, 0);
  tmp.rotation.set(0, Math.PI / 2, 0);
  tmp.scale.set(1, 1, 1);
  tmp.updateMatrix();
  tyreEntries.push({ geometry: tyre, matrix: tmp.matrix.clone() });

  const flange = new THREE.TorusGeometry(radius + 0.025, 0.022, 6, 28);
  tmp.position.set(-width * 0.42, 0, 0); // inside flange for right-side wheel
  tmp.rotation.set(0, Math.PI / 2, 0);
  tmp.updateMatrix();
  tyreEntries.push({ geometry: flange, matrix: tmp.matrix.clone() });

  const rim = new THREE.CylinderGeometry(radius - 0.07, radius - 0.07, width * 0.72, 24, 1, true);
  tmp.position.set(0, 0, 0);
  tmp.rotation.set(0, 0, Math.PI / 2);
  tmp.updateMatrix();
  hubEntries.push({ geometry: rim, matrix: tmp.matrix.clone() });

  const hub = new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width * 1.05, 14);
  tmp.position.set(0, 0, 0);
  tmp.rotation.set(0, 0, Math.PI / 2);
  tmp.updateMatrix();
  hubEntries.push({ geometry: hub, matrix: tmp.matrix.clone() });

  const spokeGeo = new THREE.BoxGeometry(width * 0.55, radius * 0.84, 0.048);
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    tmp.position.set(0, Math.sin(a) * radius * 0.46, Math.cos(a) * radius * 0.46);
    tmp.rotation.set(Math.PI / 2 - a, 0, 0);
    tmp.updateMatrix();
    hubEntries.push({ geometry: spokeGeo, matrix: tmp.matrix.clone() });
  }

  let pinGeo: THREE.BufferGeometry | null = null;
  let balGeo: THREE.BufferGeometry | null = null;
  let bossGeo: THREE.BufferGeometry | null = null;
  if (withCrankPin) {
    // Crescent balance weight opposing crankpin (+Z side opposite -CRANK_R)
    const rOuter = radius - 0.085;
    const rInner = radius * 0.62;
    const arcHalf = 0.72;
    const balShape = new THREE.Shape();
    balShape.absarc(0, 0, rOuter, -arcHalf, arcHalf, false);
    balShape.absarc(0, 0, rInner, arcHalf, -arcHalf, true);
    balShape.closePath();
    balGeo = new THREE.ExtrudeGeometry(balShape, { depth: width * 0.62, bevelEnabled: false, curveSegments: 10 });
    balGeo.translate(0, 0, -width * 0.31);
    // Rotate so +X of shape maps to +Z of wheel (opposing crankpin at -CRANK_R)
    balGeo.rotateY(-Math.PI / 2);
    tmp.position.set(0, 0, 0);
    tmp.rotation.set(0, 0, 0);
    tmp.updateMatrix();
    hubEntries.push({ geometry: balGeo, matrix: tmp.matrix.clone() });

    // Crankpin boss cast around the crankpin root
    bossGeo = new THREE.CylinderGeometry(0.135, 0.145, width * 0.88, 12);
    tmp.position.set(0, 0, -CRANK_R);
    tmp.rotation.set(0, 0, Math.PI / 2);
    tmp.updateMatrix();
    hubEntries.push({ geometry: bossGeo, matrix: tmp.matrix.clone() });

    const pin = new THREE.CylinderGeometry(0.068, 0.068, 0.16, 10);
    tmp.position.set(0.09, 0, -CRANK_R);
    tmp.rotation.set(0, 0, Math.PI / 2);
    tmp.updateMatrix();
    pinGeo = mergeNormalizedGeometries([{ geometry: pin, matrix: tmp.matrix.clone() }], `${label}_pin`);
    pin.dispose();
  }

  const hubGeo = mergeNormalizedGeometries(hubEntries, `${label}_hub`);
  const tyreGeo = mergeNormalizedGeometries(tyreEntries, `${label}_tyre`);
  tyre.dispose();
  flange.dispose();
  rim.dispose();
  hub.dispose();
  spokeGeo.dispose();
  balGeo?.dispose();
  bossGeo?.dispose();
  return { hubGeo, tyreGeo, pinGeo };
}

/**
 * Builds an authentic weathered 1936 Scottish Highland 4-6-0 mixed-traffic locomotive
 * with merged static body meshes, instanced spoked wheels (exact Y-rotation winding),
 * and mathematically welded Walschaerts valve gear on BOTH sides.
 */
export function buildLocomotive(textures: WorldTextures): LocomotiveRig {
  const g = new THREE.Group();
  g.name = 'highland_4_6_0_locomotive';

  const greenMat = new THREE.MeshStandardMaterial({
    map: textures.locoGreen.map,
    normalMap: textures.locoGreen.normalMap,
    roughnessMap: textures.locoGreen.roughnessMap,
    color: 0x1e4d33,
    roughness: 1.0,
    metalness: 0.22,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    map: textures.castIron.map,
    normalMap: textures.castIron.normalMap,
    roughnessMap: textures.castIron.roughnessMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 1.0,
    metalness: 0.68,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8cf,
    roughness: 0.22,
    metalness: 0.92,
  });
  const rodSteelMat = new THREE.MeshStandardMaterial({
    color: 0xadb4bc,
    roughness: 0.28,
    metalness: 0.88,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.agedBrass.map,
    normalMap: textures.agedBrass.normalMap,
    roughnessMap: textures.agedBrass.roughnessMap,
    roughness: 1.0,
    metalness: 0.90,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xb86b3a,
    roughness: 0.26,
    metalness: 0.92,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: 0x8f2218,
    roughness: 0.42,
    metalness: 0.24,
  });
  const wheelHubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x1e4d33).multiplyScalar(0.38).getHex(),
    roughness: 0.50,
    metalness: 0.34,
  });
  const roofMat = ironMat.clone();
  roofMat.side = THREE.DoubleSide;
  const lampGlow = new THREE.MeshBasicMaterial({ color: 0xffe49e });

  // Batch all static locomotive body parts by material (greenMat kept distinct for setLivery)
  const batch = new StaticMeshBatcher();
  const addStatic = (mesh: THREE.Mesh) => batch.addMesh(mesh);

  // ------------------------------------------------------------------
  // 1. Main Frames, Stepped Running Boards, Buffer Beams, Rear Coupling & Fittings
  // ------------------------------------------------------------------
  // Main frame extends continuously from front buffer beam (-9.20) beneath the cab (+2.74)
  const frameBox = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.92, 11.94), ironMat);
  frameBox.position.set(0, 1.02, -3.23);
  addStatic(frameBox);

  // Rear dragbox / buffer beam, intermediate rubbing buffers, forged drawbar, safety chains, hoses, fallplate & boarding steps
  const rearBeam = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.44, 0.22), ironMat);
  rearBeam.position.set(0, 1.02, 2.76);
  const rearBeamTrim = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.14, 0.04), crimsonMat);
  rearBeamTrim.position.set(0, 1.15, 2.88);
  addStatic(rearBeam);
  addStatic(rearBeamTrim);

  for (const bx of [-0.78, 0.78]) {
    const rShank = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.12, 0.22, 10), ironMat);
    rShank.rotation.x = Math.PI / 2;
    rShank.position.set(bx, 1.04, 2.95);
    const rHead = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 14), steelMat);
    rHead.rotation.x = Math.PI / 2;
    rHead.position.set(bx, 1.04, 3.07);
    addStatic(rShank);
    addStatic(rHead);
  }
  const drawbar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.94), steelMat);
  drawbar.position.set(0, 1.02, 3.16);
  const drawPin = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.28, 10), steelMat);
  drawPin.position.set(0, 1.06, 2.86);
  const fallplate = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.04, 0.88), ironMat);
  fallplate.position.set(0, 1.49, 3.06);
  const fallplateEdge = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.025, 0.06), brassMat);
  fallplateEdge.position.set(0, 1.505, 3.47);
  addStatic(drawbar);
  addStatic(drawPin);
  addStatic(fallplate);
  addStatic(fallplateEdge);

  for (const sx of [-1, 1]) {
    // Twin forged safety chains
    const chainCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.38, 0.98, 2.78),
      new THREE.Vector3(sx * 0.38, 0.82, 3.12),
      new THREE.Vector3(sx * 0.38, 0.98, 3.44),
    ]);
    addStatic(new THREE.Mesh(new THREE.TubeGeometry(chainCurve, 10, 0.024, 6, false), steelMat));

    // Twin flexible vacuum / steam heating hoses bridging cab to tender
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.56, 1.10, 2.78),
      new THREE.Vector3(sx * 0.56, 0.78, 3.10),
      new THREE.Vector3(sx * 0.56, 1.10, 3.42),
    ]);
    addStatic(new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 10, 0.028, 7, false), ironMat));

    // Cab boarding side steps with vertical hangers
    for (const hz of [2.36, 2.60]) {
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), ironMat);
      hanger.position.set(sx * 1.24, 1.14, hz);
      addStatic(hanger);
    }
    const upStep = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.36), ironMat);
    upStep.position.set(sx * 1.24, 1.18, 2.48);
    const lowStep = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.36), ironMat);
    lowStep.position.set(sx * 1.24, 0.82, 2.48);
    addStatic(upStep);
    addStatic(lowStep);
  }

  for (const sx of [-1, 1]) {
    // Stepped running plate: rear flat (-6.38..+0.22 at y=1.48), raised over outside valve chests (-8.62..-6.38 at y=1.74)
    const rbRear = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.075, 6.60), ironMat);
    rbRear.position.set(sx * 1.09, 1.48, -3.08);
    const valRear = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.22, 6.60), crimsonMat);
    valRear.position.set(sx * 1.372, 1.38, -3.08);
    const lineRear = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.032, 6.60), brassMat);
    lineRear.position.set(sx * 1.39, 1.45, -3.08);

    const rbFront = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.075, 2.24), ironMat);
    rbFront.position.set(sx * 1.09, 1.74, -7.50);
    const valFront = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.20, 2.24), crimsonMat);
    valFront.position.set(sx * 1.372, 1.65, -7.50);
    const lineFront = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.032, 2.24), brassMat);
    lineFront.position.set(sx * 1.39, 1.71, -7.50);

    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.075, 0.36), ironMat);
    riser.position.set(sx * 1.09, 1.61, -6.38);
    riser.rotation.x = 0.78;
    const dropStep = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.50, 0.44), ironMat);
    dropStep.position.set(sx * 1.09, 1.49, -8.84);
    addStatic(rbRear);
    addStatic(valRear);
    addStatic(lineRear);
    addStatic(rbFront);
    addStatic(valFront);
    addStatic(lineFront);
    addStatic(riser);
    addStatic(dropStep);

    // Curved driving-wheel splashers arched cleanly in YZ over each driving wheel
    for (const az of AXLE_Z) {
      const sp = new THREE.Mesh(
        new THREE.CylinderGeometry(R_DRIVE + 0.085, R_DRIVE + 0.085, 0.34, 18, 1, false, 0, Math.PI),
        greenMat
      );
      sp.rotation.z = Math.PI / 2;
      sp.position.set(sx * 0.88, R_DRIVE, az);
      const spBead = new THREE.Mesh(
        new THREE.TorusGeometry(R_DRIVE + 0.085, 0.022, 6, 18, Math.PI),
        brassMat
      );
      spBead.rotation.y = Math.PI / 2;
      spBead.position.set(sx * 1.05, R_DRIVE, az);
      addStatic(sp);
      addStatic(spBead);
    }

    const sbox = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.40, 0.60), greenMat);
    sbox.position.set(sx * 1.10, 1.71, -5.65);
    addStatic(sbox);
  }

  // Front buffer beam, flanged buffers, vacuum brake standpipe/hose & screw coupling
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.44, 0.24), crimsonMat);
  beam.position.set(0, 1.04, -9.08);
  addStatic(beam);
  const beamCap = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.04, 0.26), ironMat);
  beamCap.position.set(0, 1.26, -9.08);
  addStatic(beamCap);

  for (const bx of [-0.88, 0.88]) {
    const flangeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.06, 12), ironMat);
    flangeBase.rotation.x = Math.PI / 2;
    flangeBase.position.set(bx, 1.04, -9.22);
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.135, 0.34, 12), ironMat);
    housing.rotation.x = Math.PI / 2;
    housing.position.set(bx, 1.04, -9.36);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.055, 16), steelMat);
    head.rotation.x = Math.PI / 2;
    head.position.set(bx, 1.04, -9.54);
    addStatic(flangeBase);
    addStatic(housing);
    addStatic(head);
    // Front lamp bracket iron on outer buffer beam edge
    const bIron = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), ironMat);
    bIron.position.set(bx * 1.18, 1.35, -9.14);
    addStatic(bIron);
  }
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.026, 6, 12), steelMat);
  hook.position.set(0, 1.02, -9.30);
  const linkHang = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 6, 10), steelMat);
  linkHang.rotation.y = Math.PI / 2;
  linkHang.position.set(0, 0.86, -9.32);
  addStatic(hook);
  addStatic(linkHang);

  // Vacuum brake standpipe & draped rubber hose
  const vacPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.42, 8), crimsonMat);
  vacPipe.position.set(0.36, 1.16, -9.24);
  const vacCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.36, 1.32, -9.24),
    new THREE.Vector3(0.36, 1.24, -9.38),
    new THREE.Vector3(0.34, 0.90, -9.40),
    new THREE.Vector3(0.28, 0.66, -9.32),
  ]);
  const vacHose = new THREE.Mesh(new THREE.TubeGeometry(vacCurve, 10, 0.028, 7, false), ironMat);
  addStatic(vacPipe);
  addStatic(vacHose);

  // Compact Express headboard mounted LOW above the front buffer beam (smokebox door stays completely clear!)
  const hbFrame = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.30, 0.04), ironMat);
  hbFrame.position.set(0, 1.44, -9.04);
  addStatic(hbFrame);
  const hbMat = new THREE.MeshStandardMaterial({ map: makeHeadboardTexture(), roughness: 0.46 });
  const hb = new THREE.Mesh(new THREE.PlaneGeometry(0.90, 0.25), hbMat);
  hb.position.set(0, 1.44, -9.065);
  hb.rotation.y = Math.PI;
  g.add(hb);

  // Warm brass headlamp tucked just below smokebox door + SpotLight beam & soft volumetric cone shader
  const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.24, 12), brassMat);
  lampBody.rotation.x = Math.PI / 2;
  lampBody.position.set(0, 1.66, -8.68);
  addStatic(lampBody);

  const lampLens = new THREE.Mesh(new THREE.CircleGeometry(0.125, 12), lampGlow);
  lampLens.position.set(0, 1.66, -8.81);
  lampLens.rotation.y = Math.PI;
  const headlampSpot = new THREE.SpotLight(0xffe1a6, 0, 95, Math.PI * 0.19, 0.55, 1.2);
  headlampSpot.position.set(0, 1.70, -8.85);
  headlampSpot.castShadow = false;
  const headlampTarget = new THREE.Object3D();
  headlampTarget.position.set(0, 0.4, -36);
  headlampSpot.target = headlampTarget;
  const beamGeo = new THREE.ConeGeometry(4.2, 26, 20, 1, true);
  beamGeo.translate(0, -13, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffe4aa) },
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        float axial = smoothstep(1.0, 0.88, vUv.y) * pow(max(vUv.y, 0.0), 1.6);
        float rim = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 2.2);
        float a = axial * rim * uOpacity;
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor * a, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const headlampBeam = new THREE.Mesh(beamGeo, beamMat);
  headlampBeam.position.set(0, 1.64, -8.88);
  headlampBeam.visible = false;
  g.add(lampLens, headlampSpot, headlampTarget, headlampBeam);

  // ------------------------------------------------------------------
  // 2. Tapered Lathe Boiler, Belpaire Firebox, Smokebox, Copper Chimney & Steam Pipes
  // ------------------------------------------------------------------
  // Smooth tapered boiler barrel stepping from smokebox ring (z=-6.07, r=0.77) to firebox throat (z=+0.15, r=0.87)
  const boilerProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.765, 0.0),
    new THREE.Vector2(0.78, 0.45),
    new THREE.Vector2(0.815, 2.2),
    new THREE.Vector2(0.855, 4.3),
    new THREE.Vector2(0.875, 5.45),
    new THREE.Vector2(0.88, 6.22),
    new THREE.Vector2(0.0, 6.22),
  ];
  const boilerGeo = new THREE.LatheGeometry(boilerProfile, 28);
  // Lathe grows along +Y -> rotate +PI/2 around X so y=0 maps to z=-6.09, y=6.22 maps to z=+0.13
  boilerGeo.rotateX(Math.PI / 2);
  const boiler = new THREE.Mesh(boilerGeo, greenMat);
  boiler.position.set(0, 2.48, -6.09);
  addStatic(boiler);

  // Belpaire firebox shell with curved shoulders (stops at z=+0.16 to clear cab.ts bulkhead at z=0.20..0.30)
  const fbShape = new THREE.Shape();
  fbShape.moveTo(-0.84, 1.56);
  fbShape.lineTo(0.84, 1.56);
  fbShape.lineTo(0.84, 2.94);
  fbShape.quadraticCurveTo(0.84, 3.30, 0.50, 3.35);
  fbShape.lineTo(-0.50, 3.35);
  fbShape.quadraticCurveTo(-0.84, 3.30, -0.84, 2.94);
  fbShape.closePath();
  const fboxGeo = new THREE.ExtrudeGeometry(fbShape, { depth: 1.78, bevelEnabled: false, curveSegments: 8 });
  const fbox = new THREE.Mesh(fboxGeo, greenMat);
  fbox.position.set(0, 0, -1.62);
  addStatic(fbox);

  // Brass boiler barrel lagging bands
  for (const [bz, br] of [[-1.65, 0.87], [-3.05, 0.845], [-4.50, 0.805], [-5.90, 0.778]]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(br, 0.022, 8, 28), brassMat);
    band.position.set(0, 2.48, bz);
    addStatic(band);
  }

  // TubeGeometry boiler handrails on brass stanchions + front smokebox rail
  for (const sx of [-1, 1]) {
    const hrCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.905, 2.60, -0.35),
      new THREE.Vector3(sx * 0.895, 2.60, -3.50),
      new THREE.Vector3(sx * 0.865, 2.60, -6.20),
      new THREE.Vector3(sx * 0.865, 2.60, -7.85),
    ]);
    const hr = new THREE.Mesh(new THREE.TubeGeometry(hrCurve, 12, 0.016, 6, false), steelMat);
    addStatic(hr);
    for (const sz of [-0.6, -2.2, -3.8, -5.4, -7.2]) {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.09, 6), brassMat);
      st.rotation.z = Math.PI / 2;
      st.position.set(sx * 0.84, 2.60, sz);
      addStatic(st);
    }
  }
  const frontRailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.78, 2.70, -8.12),
    new THREE.Vector3(-0.48, 3.16, -8.18),
    new THREE.Vector3(0, 3.30, -8.20),
    new THREE.Vector3(0.48, 3.16, -8.18),
    new THREE.Vector3(0.78, 2.70, -8.12),
  ]);
  addStatic(new THREE.Mesh(new THREE.TubeGeometry(frontRailCurve, 14, 0.015, 6, false), steelMat));

  // Riveted black smokebox, raised wrapper ring & dished door with unobstructed dart handles
  const sbGeo = new THREE.CylinderGeometry(0.81, 0.81, 2.12, 28);
  sbGeo.rotateX(Math.PI / 2);
  const smokebox = new THREE.Mesh(sbGeo, ironMat);
  smokebox.position.set(0, 2.48, -7.12);
  const sbRing = new THREE.Mesh(new THREE.TorusGeometry(0.812, 0.026, 8, 28), ironMat);
  sbRing.position.set(0, 2.48, -6.09);
  const sbDoorProfile = [
    new THREE.Vector2(0.0, 0.22),
    new THREE.Vector2(0.28, 0.20),
    new THREE.Vector2(0.56, 0.12),
    new THREE.Vector2(0.76, 0.0),
  ];
  const sbDoorGeo = new THREE.LatheGeometry(sbDoorProfile, 24);
  sbDoorGeo.rotateX(-Math.PI / 2);
  const sbDoor = new THREE.Mesh(sbDoorGeo, ironMat);
  sbDoor.position.set(0, 2.48, -8.16);
  // Central dart handles & hinge straps (unobstructed!)
  const dartBoss = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.08, 10), steelMat);
  dartBoss.rotation.x = Math.PI / 2;
  dartBoss.position.set(0, 2.48, -8.38);
  const dart1 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.042, 0.042), steelMat);
  dart1.position.set(0.05, 2.49, -8.40);
  dart1.rotation.z = 0.48;
  const dart2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.038, 0.038), steelMat);
  dart2.position.set(-0.04, 2.44, -8.42);
  dart2.rotation.z = -0.32;
  const hingeTop = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.055, 0.045), steelMat);
  hingeTop.position.set(0.04, 2.76, -8.28);
  const hingeBot = hingeTop.clone();
  hingeBot.position.y = 2.20;
  addStatic(smokebox);
  addStatic(sbRing);
  addStatic(sbDoor);
  addStatic(dartBoss);
  addStatic(dart1);
  addStatic(dart2);
  addStatic(hingeTop);
  addStatic(hingeBot);
  const sbSaddle = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.74, 1.92), ironMat);
  sbSaddle.position.set(0, 1.72, -7.12);
  addStatic(sbSaddle);

  // Flared copper-capped chimney strictly capped at y = 4.00 m (British loading gauge <= 4.02 m)
  const chimProfile = [
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.24, 0.14),
    new THREE.Vector2(0.205, 0.56),
    new THREE.Vector2(0.255, 0.72),
    new THREE.Vector2(0.22, 0.74),
  ];
  const chimGeo = new THREE.LatheGeometry(chimProfile, 22);
  const chimney = new THREE.Mesh(chimGeo, ironMat);
  chimney.position.set(0, 3.16, -7.35);
  const capProfile = [
    new THREE.Vector2(0.225, 0.0),
    new THREE.Vector2(0.268, 0.06),
    new THREE.Vector2(0.275, 0.12),
    new THREE.Vector2(0.23, 0.125),
    new THREE.Vector2(0.185, 0.06),
  ];
  const chimCapGeo = new THREE.LatheGeometry(capProfile, 22);
  const chimCap = new THREE.Mesh(chimCapGeo, copperMat);
  chimCap.position.set(0, 3.875, -7.35); // top strictly at 4.00 m
  addStatic(chimney);
  addStatic(chimCap);

  // Skirted cast steam dome (livery-painted with brass collar)
  const domeProfile = [
    new THREE.Vector2(0.50, 0.0),
    new THREE.Vector2(0.41, 0.10),
    new THREE.Vector2(0.37, 0.42),
    new THREE.Vector2(0.24, 0.62),
    new THREE.Vector2(0.0, 0.68),
  ];
  const dome = new THREE.Mesh(new THREE.LatheGeometry(domeProfile, 22), greenMat);
  dome.position.set(0, 3.16, -3.85);
  const domeBand = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.024, 8, 22), brassMat);
  domeBand.rotation.x = Math.PI / 2;
  domeBand.position.set(0, 3.30, -3.85);
  addStatic(dome);
  addStatic(domeBand);

  // Ross Pop safety valve bonnet + twin brass pop valves on Belpaire firebox
  const svBase = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.60), brassMat);
  svBase.position.set(0, 3.30, -1.10);
  addStatic(svBase);
  for (const sz of [-1.24, -0.96]) {
    const pop = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.078, 0.26, 10), brassMat);
    pop.position.set(0, 3.49, sz);
    addStatic(pop);
  }

  // Twin brass chime whistle ahead of cab
  const whistleStem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 0.18, 8), brassMat);
  whistleStem.position.set(0.18, 3.40, -0.35);
  const whistleBell = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.052, 0.24, 10), brassMat);
  whistleBell.position.set(0.18, 3.57, -0.35);
  addStatic(whistleStem);
  addStatic(whistleBell);

  // External curved steam pipes & lagged outside cylinders with valve chests
  for (const sx of [-1, 1]) {
    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.72, 2.26, -7.24),
      new THREE.Vector3(sx * 1.06, 2.02, -7.24),
      new THREE.Vector3(sx * 1.18, 1.72, -7.18),
      new THREE.Vector3(sx * 1.18, VALVE_Y + 0.08, -7.12),
    ]);
    const steamPipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 10, 0.082, 8, false), ironMat);
    addStatic(steamPipe);

    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.365, 0.365, 1.24, 20), ironMat);
    cyl.rotation.x = Math.PI / 2;
    cyl.position.set(sx * 1.18, R_DRIVE, -7.20);
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 1.18, 14), ironMat);
    chest.rotation.x = Math.PI / 2;
    chest.position.set(sx * 1.18, VALVE_Y, -7.12);
    const cylEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.375, 0.375, 0.08, 18), brassMat);
    cylEnd.rotation.x = Math.PI / 2;
    cylEnd.position.set(sx * 1.18, R_DRIVE, -7.84);
    const rearCover = cylEnd.clone();
    rearCover.position.z = -6.58;
    addStatic(cyl);
    addStatic(chest);
    addStatic(cylEnd);
    addStatic(rearCover);
    for (const sy of [R_DRIVE + 0.14, R_DRIVE - 0.14]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 1.88), steelMat);
      bar.position.set(sx * 1.18, sy, -5.66);
      addStatic(bar);
    }
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.38), ironMat);
    bracket.position.set(sx * 1.16, 1.22, LINK_Z);
    addStatic(bracket);
  }

  // ------------------------------------------------------------------
  // 3. Exterior Cab Shell (hollow interior filled by interactive Cab3D!)
  //    lowSide inner edge = 1.38 - 0.035 = 1.345 m clears cab.ts inner panels (outer 1.34 m)
  //    Handrails tucked to ±1.40 m (total width 2.80 m <= 2.82 m British loading gauge)
  // ------------------------------------------------------------------
  const cabBack = 2.68;
  const cabFront = 0.22;
  const sideX = LOCO_BOUNDS.cabSideCenterX;
  const sideT = LOCO_BOUNDS.cabSideThickness;

  // Sculpted extruded steel cab side sheet with rounded-corner Victorian window cutout
  const cabSideShape = new THREE.Shape();
  cabSideShape.moveTo(cabFront, 1.40);
  cabSideShape.lineTo(cabBack, 1.40);
  cabSideShape.lineTo(cabBack, 3.56);
  cabSideShape.lineTo(cabFront, 3.56);
  cabSideShape.closePath();

  const wZ0 = 0.36;
  const wZ1 = 2.28;
  const wY0 = 2.44;
  const wY1 = 3.46;
  const wR = 0.10;
  const winHole = new THREE.Path();
  winHole.moveTo(wZ0 + wR, wY0);
  winHole.lineTo(wZ1 - wR, wY0);
  winHole.quadraticCurveTo(wZ1, wY0, wZ1, wY0 + wR);
  winHole.lineTo(wZ1, wY1 - wR);
  winHole.quadraticCurveTo(wZ1, wY1, wZ1 - wR, wY1);
  winHole.lineTo(wZ0 + wR, wY1);
  winHole.quadraticCurveTo(wZ0, wY1, wZ0, wY1 - wR);
  winHole.lineTo(wZ0, wY0 + wR);
  winHole.quadraticCurveTo(wZ0, wY0, wZ0 + wR, wY0);
  cabSideShape.holes.push(winHole);

  const cabSideGeo = new THREE.ExtrudeGeometry(cabSideShape, {
    depth: sideT,
    bevelEnabled: false,
    curveSegments: 10,
  });
  cabSideGeo.translate(0, 0, -sideT * 0.5);
  // rotateY(-PI/2) maps shape X (z) -> +Z, shape Y (y) -> +Y, depth (extrude Z) -> X
  cabSideGeo.rotateY(-Math.PI / 2);
  {
    const pos = cabSideGeo.attributes.position as THREE.BufferAttribute;
    const uv = cabSideGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getZ(i) * 0.45, pos.getY(i) * 0.45);
    }
    uv.needsUpdate = true;
  }

  for (const sx of [-1, 1]) {
    const sideSheet = new THREE.Mesh(cabSideGeo, greenMat);
    sideSheet.position.set(sx * sideX, 0, 0);
    addStatic(sideSheet);

    // Flush low-profile chamfered brass windowsill trim seated cleanly inside the cutout lip (top y = 2.444)
    const sillMould = new THREE.Mesh(new THREE.BoxGeometry(sideT + 0.008, 0.020, 1.76), brassMat);
    sillMould.position.set(sx * sideX, 2.434, 1.32);
    addStatic(sillMould);

    // Exterior brass waist beading & numberplate trim frame cleanly below lowered window sill
    const waistBead = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.028, cabBack - cabFront), brassMat);
    waistBead.position.set(sx * 1.416, 2.36, 1.45);
    const numFrameTop = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.72), brassMat);
    numFrameTop.position.set(sx * 1.418, 2.12, 1.45);
    const numFrameBot = numFrameTop.clone();
    numFrameBot.position.y = 1.84;
    const numPlate = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.255, 0.68), crimsonMat);
    numPlate.position.set(sx * 1.415, 1.98, 1.45);
    addStatic(waistBead);
    addStatic(numFrameTop);
    addStatic(numFrameBot);
    addStatic(numPlate);

    // Exterior brass cab grab rail anchored solidly by 3 cast brass stanchion brackets
    const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 1.42, 8), brassMat);
    ch.position.set(sx * 1.40, 2.38, cabBack - 0.04);
    addStatic(ch);
    for (const sy of [1.72, 2.38, 3.04]) {
      const bracket = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.06, 8), brassMat);
      bracket.rotation.z = Math.PI / 2;
      bracket.position.set(sx * 1.39, sy, cabBack - 0.04);
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.032, 0.018, 8), brassMat);
      flange.rotation.z = Math.PI / 2;
      flange.position.set(sx * 1.412, sy, cabBack - 0.04);
      addStatic(bracket);
      addStatic(flange);
    }
  }
  cabSideGeo.dispose();
  // Extruded elliptical arched cab roof matching coach craft (crown y = 3.95 <= 3.96 m)
  const cabRoofLen = cabBack - cabFront + 0.56;
  const cabRoofShape = new THREE.Shape();
  cabRoofShape.moveTo(-1.40, 3.52);
  cabRoofShape.lineTo(-1.40, 3.58);
  cabRoofShape.quadraticCurveTo(-1.30, 3.84, -0.78, 3.91);
  cabRoofShape.quadraticCurveTo(0.0, 3.96, 0.78, 3.91);
  cabRoofShape.quadraticCurveTo(1.30, 3.84, 1.40, 3.58);
  cabRoofShape.lineTo(1.40, 3.52);
  cabRoofShape.quadraticCurveTo(1.26, 3.76, 0.74, 3.84);
  cabRoofShape.quadraticCurveTo(0.0, 3.89, -0.74, 3.84);
  cabRoofShape.quadraticCurveTo(-1.26, 3.76, -1.40, 3.52);
  cabRoofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(cabRoofShape, {
    depth: cabRoofLen,
    bevelEnabled: false,
    curveSegments: 10,
  });
  roofGeo.translate(0, 0, -cabRoofLen * 0.5);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.set(0, 0, (cabFront + cabBack) * 0.5 + 0.06);
  addStatic(roof);
  for (const sx of [-1.04, 1.04]) {
    const rainStrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, cabRoofLen - 0.08), roofMat);
    rainStrip.position.set(sx, 3.82, (cabFront + cabBack) * 0.5 + 0.06);
    addStatic(rainStrip);
  }

  // Static axles & bogie frame merged with ironMat (tightened to standard gauge)
  for (const az of AXLE_Z) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.56, 12), ironMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, R_DRIVE, az);
    addStatic(axle);
  }
  const bogieFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.30, 2.65), ironMat);
  bogieFrame.position.set(0, R_BOGIE + 0.08, -7.40);
  addStatic(bogieFrame);
  for (const bz of [-6.45, -8.35]) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.54, 10), ironMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, R_BOGIE, bz);
    addStatic(axle);
  }

  // Flush all static body geometry (1 Mesh per material!) & enable shadows on primary body meshes
  const staticMeshes = batch.flushInto(g, 'loco_static');
  for (const m of staticMeshes) {
    const isPrimary =
      m.material === greenMat ||
      m.material === ironMat ||
      m.material === crimsonMat ||
      m.material === roofMat ||
      m.material === copperMat;
    if (isPrimary) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  }

  // Ground-hugging contact-AO shadow for universal grounding across all quality tiers
  const contactShadowMat = createContactShadowMaterial(textures, 0.62);
  if (contactShadowMat) {
    const csGeo = new THREE.PlaneGeometry(2.95, 12.2);
    csGeo.rotateX(-Math.PI / 2);
    const csMesh = new THREE.Mesh(csGeo, contactShadowMat);
    csMesh.name = 'loco_contact_shadow';
    csMesh.position.set(0, 0.04, -3.25);
    csMesh.renderOrder = 2;
    g.add(csMesh);
  }

  // ------------------------------------------------------------------
  // 4. Instanced Driving Wheels (3 DC for 6 wheels) & Bogie Wheels (2 DC for 4 wheels)
  //    Left wheels use Y-rotation Math.PI (NO negative X scale) with matching PI spin offset!
  // ------------------------------------------------------------------
  const drvGeos = buildWheelGeometries(R_DRIVE, 0.16, 18, true, 'drv_wheel');
  const drvHubInst = new THREE.InstancedMesh(drvGeos.hubGeo, wheelHubMat, 6);
  const drvTyreInst = new THREE.InstancedMesh(drvGeos.tyreGeo, steelMat, 6);
  const drvPinInst = new THREE.InstancedMesh(drvGeos.pinGeo!, brassMat, 6);
  drvHubInst.frustumCulled = false;
  drvTyreInst.frustumCulled = false;
  drvPinInst.frustumCulled = false;
  drvHubInst.castShadow = true;
  drvTyreInst.castShadow = true;
  g.add(drvHubInst, drvTyreInst, drvPinInst);

  const bogGeos = buildWheelGeometries(R_BOGIE, 0.13, 10, false, 'bog_wheel');
  const bogHubInst = new THREE.InstancedMesh(bogGeos.hubGeo, wheelHubMat, 4);
  const bogTyreInst = new THREE.InstancedMesh(bogGeos.tyreGeo, steelMat, 4);
  bogHubInst.frustumCulled = false;
  bogTyreInst.frustumCulled = false;
  bogHubInst.castShadow = true;
  bogTyreInst.castShadow = true;
  g.add(bogHubInst, bogTyreInst);

  const driverWheelSlots: Array<{ x: number; y: number; z: number; side: -1 | 1 }> = [];
  for (const az of AXLE_Z) {
    for (const sx of [-1, 1] as const) {
      driverWheelSlots.push({ x: sx * DRIVER_WHEEL_X, y: R_DRIVE, z: az, side: sx });
    }
  }
  const bogieWheelSlots: Array<{ x: number; y: number; z: number; side: -1 | 1 }> = [];
  for (const bz of [-6.45, -8.35]) {
    for (const sx of [-1, 1] as const) {
      bogieWheelSlots.push({ x: sx * BOGIE_WHEEL_X, y: R_BOGIE, z: bz, side: sx });
    }
  }

  // Walschaerts Valve Gear on BOTH sides (unit Z rods aligned dynamically every frame!)
  const valveGearGroup = new THREE.Group();
  valveGearGroup.name = 'walschaerts_valve_gear';
  g.add(valveGearGroup);
  const unitRodGeo = new THREE.BoxGeometry(0.055, 0.11, 1.0);
  const thinRodGeo = new THREE.BoxGeometry(0.04, 0.065, 1.0);
  const sideRodGeo = new THREE.BoxGeometry(0.065, 0.125, AXLE_Z[2] - AXLE_Z[0] + 0.24);
  const gearSides: ValveGearSide[] = [];

  for (const side of [-1, 1] as const) {
    const xBase = side * 0.99;
    const xMain = side * 1.13;
    const xGear = side * 1.25;

    const sideRod = new THREE.Mesh(sideRodGeo, rodSteelMat);
    const mainRod = new THREE.Mesh(unitRodGeo, rodSteelMat);
    const pistonRod = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 1.0), steelMat);
    const returnCrank = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.075, 1.0), brassMat);
    const eccentricRod = new THREE.Mesh(thinRodGeo, rodSteelMat);
    const radiusRod = new THREE.Mesh(thinRodGeo, rodSteelMat);
    const combinationLever = new THREE.Mesh(thinRodGeo, brassMat);
    const unionLink = new THREE.Mesh(thinRodGeo, rodSteelMat);
    const valveSpindle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1.0), steelMat);

    const crosshead = new THREE.Group();
    const chBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.42), steelMat);
    const chDrop = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.20, 0.14), ironMat);
    chDrop.position.set(0, -0.16, 0.02);
    crosshead.add(chBody, chDrop);
    crosshead.position.set(xMain, R_DRIVE, -5.60);

    const expansionLink = new THREE.Group();
    expansionLink.position.set(xGear, LINK_Y, LINK_Z);
    const linkCurve = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.15), ironMat);
    const linkSlot = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.56, 0.05), steelMat);
    expansionLink.add(linkCurve, linkSlot);

    const dieBlock = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.10, 0.10), brassMat);
    dieBlock.position.set(xGear, LINK_Y, LINK_Z);

    valveGearGroup.add(
      sideRod, mainRod, pistonRod, crosshead,
      returnCrank, eccentricRod, expansionLink, dieBlock,
      radiusRod, combinationLever, unionLink, valveSpindle
    );

    sideRod.userData.x = xBase;
    mainRod.userData.x = xMain;
    pistonRod.userData.x = xMain;
    returnCrank.userData.x = xGear - side * 0.03;
    eccentricRod.userData.x = xGear;
    radiusRod.userData.x = xGear + side * 0.02;
    combinationLever.userData.x = xGear + side * 0.035;
    unionLink.userData.x = xGear + side * 0.035;
    valveSpindle.userData.x = xGear + side * 0.025;

    gearSides.push({
      side, sideRod, mainRod, pistonRod, crosshead,
      returnCrank, eccentricRod, expansionLink, dieBlock,
      radiusRod, combinationLever, unionLink, valveSpindle,
    });
  }

  // Scratch math objects for zero-GC wheel instancing
  const xAxis = new THREE.Vector3(1, 0, 0);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const qFlipY = new THREE.Quaternion().setFromAxisAngle(yAxis, Math.PI);
  const qSpinX = new THREE.Quaternion();
  const qFinal = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3(1, 1, 1);
  const tmpMat = new THREE.Matrix4();
  let valveGearVisible = true;
  let lastWheelAngle = 0;
  let lastCutoff = 0.6;

  function updateValveGear(wheelAngleRad: number, reverserCutoff: number): void {
    const normCutoff = Math.max(-1, Math.min(1, reverserCutoff / 0.75));
    for (const gs of gearSides) {
      const th = WHEEL_SPIN_SIGN * wheelAngleRad + (gs.side < 0 ? Math.PI * 0.5 : 0);
      const pinOffY = Math.sin(th) * CRANK_R;
      const pinOffZ = -Math.cos(th) * CRANK_R;

      gs.sideRod.position.set(gs.sideRod.userData.x, R_DRIVE + pinOffY, AXLE_Z[MAIN_IDX] + pinOffZ);

      const pinZ = AXLE_Z[MAIN_IDX] + pinOffZ;
      const pinY = R_DRIVE + pinOffY;
      const dx = Math.sqrt(Math.max(0.01, L_MAIN * L_MAIN - pinOffY * pinOffY));
      const crossZ = pinZ - dx;
      gs.crosshead.position.z = crossZ;
      alignRodZY(gs.mainRod, pinZ, pinY, crossZ, R_DRIVE, gs.mainRod.userData.x);

      alignRodZY(gs.pistonRod, CYL_REAR_Z, R_DRIVE, crossZ, R_DRIVE, gs.pistonRod.userData.x);

      const retZ = pinZ + Math.sin(th) * RET_R;
      const retY = pinY - Math.cos(th) * RET_R;
      alignRodZY(gs.returnCrank, pinZ, pinY, retZ, retY, gs.returnCrank.userData.x);

      const linkArg = Math.max(-1, Math.min(1, ((retZ - AXLE_Z[MAIN_IDX]) * 0.28) / LINK_TAIL));
      const linkAng = Math.max(-0.32, Math.min(0.32, Math.asin(linkArg)));
      gs.expansionLink.rotation.x = linkAng;
      const tailZ = LINK_Z + Math.sin(linkAng) * LINK_TAIL;
      const tailY = LINK_Y - Math.cos(linkAng) * LINK_TAIL;
      alignRodZY(gs.eccentricRod, retZ, retY, tailZ, tailY, gs.eccentricRod.userData.x);

      const dieOff = normCutoff * 0.21;
      const dieZ = LINK_Z - Math.sin(linkAng) * dieOff;
      const dieY = LINK_Y + Math.cos(linkAng) * dieOff;
      gs.dieBlock.position.set(gs.eccentricRod.userData.x + gs.side * 0.01, dieY, dieZ);

      const valveZ = VALVE_BASE_Z + Math.cos(th) * 0.065 * normCutoff;
      alignRodZY(gs.radiusRod, dieZ, dieY, valveZ, VALVE_Y, gs.radiusRod.userData.x);
      alignRodZY(gs.valveSpindle, CYL_REAR_Z, VALVE_Y, valveZ, VALVE_Y, gs.valveSpindle.userData.x);

      const rawCombBotZ = valveZ + (crossZ - (-5.60)) * 0.16;
      const combBotZ = Math.max(valveZ - 0.18, Math.min(valveZ + 0.18, rawCombBotZ));
      alignRodZY(gs.combinationLever, valveZ, VALVE_Y + 0.06, combBotZ, UNION_Y, gs.combinationLever.userData.x);
      alignRodZY(gs.unionLink, crossZ, UNION_Y, combBotZ, UNION_Y, gs.unionLink.userData.x);
    }
  }

  function update(wheelAngleRad: number, reverserCutoff: number): void {
    lastWheelAngle = wheelAngleRad;
    lastCutoff = reverserCutoff;

    // Coupled driving wheels: WHEEL_SPIN_SIGN = -1 rolls forward (-Z);
    // left side rotated by PI around Y with PI phase offset so crankpins stay locked!
    for (let i = 0; i < driverWheelSlots.length; i++) {
      const slot = driverWheelSlots[i];
      const th = WHEEL_SPIN_SIGN * wheelAngleRad + (slot.side < 0 ? Math.PI * 0.5 : 0);
      tmpPos.set(slot.x, slot.y, slot.z);
      if (slot.side < 0) {
        qSpinX.setFromAxisAngle(xAxis, th - Math.PI);
        qFinal.multiplyQuaternions(qSpinX, qFlipY);
      } else {
        qFinal.setFromAxisAngle(xAxis, th);
      }
      tmpMat.compose(tmpPos, qFinal, tmpScale);
      drvHubInst.setMatrixAt(i, tmpMat);
      drvTyreInst.setMatrixAt(i, tmpMat);
      drvPinInst.setMatrixAt(i, tmpMat);
    }
    drvHubInst.instanceMatrix.needsUpdate = true;
    drvTyreInst.instanceMatrix.needsUpdate = true;
    drvPinInst.instanceMatrix.needsUpdate = true;

    // Front bogie wheels (proportional spin R_DRIVE / R_BOGIE)
    const bogieAng = WHEEL_SPIN_SIGN * wheelAngleRad * (R_DRIVE / R_BOGIE);
    for (let i = 0; i < bogieWheelSlots.length; i++) {
      const slot = bogieWheelSlots[i];
      tmpPos.set(slot.x, slot.y, slot.z);
      if (slot.side < 0) {
        qSpinX.setFromAxisAngle(xAxis, bogieAng - Math.PI);
        qFinal.multiplyQuaternions(qSpinX, qFlipY);
      } else {
        qFinal.setFromAxisAngle(xAxis, bogieAng);
      }
      tmpMat.compose(tmpPos, qFinal, tmpScale);
      bogHubInst.setMatrixAt(i, tmpMat);
      bogTyreInst.setMatrixAt(i, tmpMat);
    }
    bogHubInst.instanceMatrix.needsUpdate = true;
    bogTyreInst.instanceMatrix.needsUpdate = true;

    if (valveGearVisible) {
      updateValveGear(wheelAngleRad, reverserCutoff);
    }
  }

  function setValveGearVisible(visible: boolean): void {
    if (valveGearVisible === visible) return;
    valveGearVisible = visible;
    valveGearGroup.visible = visible;
    if (visible) {
      updateValveGear(lastWheelAngle, lastCutoff);
    }
  }

  update(0, 0.6);

  function setHeadlamp(factor: number): void {
    const f = Math.max(0, Math.min(1, factor));
    headlampSpot.intensity = f * 18.0;
    beamMat.uniforms.uOpacity.value = f * 0.28;
    headlampBeam.visible = f > 0.08;
    if (f > 0.25) {
      lampGlow.color.setHex(0xfff0b8).multiplyScalar(1.0 + f * 1.1);
    } else {
      lampGlow.color.setHex(0xe6d29a);
    }
  }

  function setLivery(boilerHex: number): void {
    greenMat.color.setHex(boilerHex);
    wheelHubMat.color.setHex(boilerHex).multiplyScalar(0.38);
  }

  function setHeadboard(title: string, sub: string): void {
    const oldMap = hbMat.map;
    hbMat.map = makeHeadboardTexture(title, sub);
    hbMat.needsUpdate = true;
    oldMap?.dispose();
  }

  return {
    group: g,
    chimneyLocal: new THREE.Vector3(LOCO_BOUNDS.chimneyLocal.x, LOCO_BOUNDS.chimneyLocal.y, LOCO_BOUNDS.chimneyLocal.z),
    whistleLocal: new THREE.Vector3(LOCO_BOUNDS.whistleLocal.x, LOCO_BOUNDS.whistleLocal.y, LOCO_BOUNDS.whistleLocal.z),
    safetyLocal: new THREE.Vector3(LOCO_BOUNDS.safetyLocal.x, LOCO_BOUNDS.safetyLocal.y, LOCO_BOUNDS.safetyLocal.z),
    cylLeftLocal: new THREE.Vector3(LOCO_BOUNDS.cylLeftLocal.x, LOCO_BOUNDS.cylLeftLocal.y, LOCO_BOUNDS.cylLeftLocal.z),
    cylRightLocal: new THREE.Vector3(LOCO_BOUNDS.cylRightLocal.x, LOCO_BOUNDS.cylRightLocal.y, LOCO_BOUNDS.cylRightLocal.z),
    update,
    setValveGearVisible,
    setHeadlamp,
    setLivery,
    setHeadboard,
    dispose() {
      disposeObject3D(g, { disposeTextures: true, sharedTextures: collectWorldTextures(textures) });
    },
  };
}
