import * as THREE from 'three';
import type { WorldTextures } from '../world/textures';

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
  setHeadlamp(factor: number): void;
  setLivery(boilerHex: number): void;
}

const R_DRIVE = 0.915;       // 6 ft (1.83 m) driving wheel radius
const R_BOGIE = 0.48;        // Front 4-wheel bogie wheel radius
const AXLE_Z = [-4.80, -2.75, -0.70]; // D1 (front), D2 (main), D3 (rear)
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

function makeHeadboardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#201109';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#d4a644';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 86);
  ctx.fillStyle = '#f8e3a1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.fillText('HIGHLAND EXPRESS', 128, 36);
  ctx.font = 'italic 18px Georgia, serif';
  ctx.fillStyle = '#e5c16a';
  ctx.fillText('NO. 42 • 1936', 128, 66);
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

function buildSpokedWheel(
  radius: number,
  width: number,
  spokeCount: number,
  hubMat: THREE.Material,
  tyreMat: THREE.Material,
  brassMat: THREE.Material,
  withCrankPin: boolean,
  sideSign: number
): THREE.Group {
  const wg = new THREE.Group();
  // Polished steel tyre & flange
  const tyre = new THREE.Mesh(
    new THREE.TorusGeometry(radius - 0.055, 0.058, 8, 28),
    tyreMat
  );
  tyre.rotation.y = Math.PI / 2;
  wg.add(tyre);

  const flange = new THREE.Mesh(
    new THREE.TorusGeometry(radius + 0.025, 0.022, 6, 28),
    tyreMat
  );
  flange.rotation.y = Math.PI / 2;
  flange.position.x = -sideSign * (width * 0.42);
  wg.add(flange);

  // Inner cast wheel center & boss
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius - 0.07, radius - 0.07, width * 0.72, 24, 1, true), hubMat);
  rim.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width * 1.05, 14), hubMat);
  hub.rotation.z = Math.PI / 2;
  wg.add(rim, hub);

  // Spokes
  const spokeGeo = new THREE.BoxGeometry(width * 0.55, radius * 0.84, 0.055);
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const sp = new THREE.Mesh(spokeGeo, hubMat);
    sp.position.set(0, Math.sin(a) * radius * 0.46, Math.cos(a) * radius * 0.46);
    sp.rotation.x = Math.PI / 2 - a;
    wg.add(sp);
  }

  // Crescent balance weight opposite crankpin
  if (withCrankPin) {
    const balGeo = new THREE.BoxGeometry(width * 0.65, radius * 0.26, radius * 0.68);
    const bal = new THREE.Mesh(balGeo, hubMat);
    bal.position.set(0, -0.02, radius * 0.68);
    wg.add(bal);

    // Brass crankpin boss matching CRANK_R forward (-Z at angle 0)
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.16, 10), brassMat);
    pin.rotation.z = Math.PI / 2;
    pin.position.set(sideSign * 0.09, 0, -CRANK_R);
    wg.add(pin);
  }
  return wg;
}

/**
 * Builds an authentic weathered 1936 Scottish Highland 4-6-0 mixed-traffic locomotive
 * with full PBR textures and mathematically welded Walschaerts valve gear on BOTH sides.
 */
export function buildLocomotive(textures: WorldTextures): LocomotiveRig {
  const g = new THREE.Group();
  g.name = 'highland_4_6_0_locomotive';

  const greenMat = new THREE.MeshStandardMaterial({
    map: textures.locoGreen.map,
    normalMap: textures.locoGreen.normalMap,
    roughnessMap: textures.locoGreen.roughnessMap,
    color: 0xdcf0e2,
    roughness: 0.48,
    metalness: 0.16,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    map: textures.castIron.map,
    normalMap: textures.castIron.normalMap,
    roughnessMap: textures.castIron.roughnessMap,
    roughness: 0.64,
    metalness: 0.66,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8cf,
    roughness: 0.24,
    metalness: 0.90,
  });
  const rodSteelMat = new THREE.MeshStandardMaterial({
    color: 0xadb4bc,
    roughness: 0.30,
    metalness: 0.86,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.agedBrass.map,
    normalMap: textures.agedBrass.normalMap,
    roughnessMap: textures.agedBrass.roughnessMap,
    roughness: 0.30,
    metalness: 0.88,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: 0x8f2218,
    roughness: 0.44,
    metalness: 0.24,
  });
  const wheelHubMat = new THREE.MeshStandardMaterial({
    color: 0x1e3829,
    roughness: 0.52,
    metalness: 0.32,
  });
  const lampGlow = new THREE.MeshBasicMaterial({ color: 0xffe49e });

  // ------------------------------------------------------------------
  // 1. Main Frames, Running Boards, Buffer Beam & Buffers
  // ------------------------------------------------------------------
  const frameBox = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.92, 10.1), ironMat);
  frameBox.position.set(0, 1.02, -4.15);
  g.add(frameBox);

  // Curved steel running boards flanking boiler
  for (const sx of [-1, 1]) {
    const rb = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 8.85), crimsonMat);
    rb.position.set(sx * 1.14, 1.48, -4.45);
    const valance = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 8.85), crimsonMat);
    valance.position.set(sx * 1.46, 1.38, -4.45);
    // Splashers arching gently over driving wheels
    for (const az of AXLE_Z) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(R_DRIVE + 0.08, R_DRIVE + 0.08, 0.36, 16, 1, false, 0, Math.PI), greenMat);
      sp.rotation.z = Math.PI / 2;
      sp.rotation.y = Math.PI / 2;
      sp.position.set(sx * 0.94, R_DRIVE, az);
      g.add(sp);
    }
    // Sandboxes ahead of front driver
    const sbox = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.62), greenMat);
    sbox.position.set(sx * 1.12, 1.72, -5.65);
    g.add(rb, valance, sbox);
  }

  // Front buffer beam, sprung buffers, draw hook & screw coupling
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.44, 0.24), crimsonMat);
  beam.position.set(0, 1.04, -9.08);
  g.add(beam);
  for (const bx of [-0.88, 0.88]) {
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.38, 12), ironMat);
    housing.rotation.x = Math.PI / 2;
    housing.position.set(bx, 1.04, -9.32);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 16), steelMat);
    head.rotation.x = Math.PI / 2;
    head.position.set(bx, 1.04, -9.52);
    g.add(housing, head);
  }
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.028, 6, 12), steelMat);
  hook.position.set(0, 1.02, -9.30);
  g.add(hook);

  // Express headboard on smokebox front
  const hb = new THREE.Mesh(
    new THREE.PlaneGeometry(1.06, 0.38),
    new THREE.MeshStandardMaterial({ map: makeHeadboardTexture(), roughness: 0.5 })
  );
  hb.position.set(0, 1.72, -8.32);
  hb.rotation.y = Math.PI; // Facing forward (-Z)
  g.add(hb);

  // Warm brass headlamp + dramatic night/tunnel SpotLight beam & soft volumetric cone
  const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.28, 12), brassMat);
  lampBody.rotation.x = Math.PI / 2;
  lampBody.position.set(0, 1.66, -8.68);
  const lampLens = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), lampGlow);
  lampLens.position.set(0, 1.66, -8.83);
  lampLens.rotation.y = Math.PI;
  const headlampSpot = new THREE.SpotLight(0xffe1a6, 0, 95, Math.PI * 0.19, 0.55, 1.2);
  headlampSpot.position.set(0, 1.72, -8.85);
  headlampSpot.castShadow = false;
  const headlampTarget = new THREE.Object3D();
  headlampTarget.position.set(0, 0.4, -36);
  headlampSpot.target = headlampTarget;
  const beamGeo = new THREE.ConeGeometry(4.2, 26, 14, 1, true);
  beamGeo.translate(0, -13, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe4aa,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const headlampBeam = new THREE.Mesh(beamGeo, beamMat);
  headlampBeam.position.set(0, 1.64, -8.88);
  headlampBeam.visible = false;
  g.add(lampBody, lampLens, headlampSpot, headlampTarget, headlampBeam);

  // ------------------------------------------------------------------
  // 2. Tapered Boiler, Smokebox, Dart Handles, Chimney, Dome & Valves
  // ------------------------------------------------------------------
  const boilerGeo = new THREE.CylinderGeometry(0.77, 0.87, 6.22, 28);
  boilerGeo.rotateX(Math.PI / 2);
  const boiler = new THREE.Mesh(boilerGeo, greenMat);
  boiler.position.set(0, 2.48, -2.98);
  g.add(boiler);

  // Belpaire firebox wrapper blending cleanly into cab front
  const fbox = new THREE.Mesh(new THREE.BoxGeometry(1.68, 1.38, 1.85), greenMat);
  fbox.position.set(0, 2.26, -0.78);
  g.add(fbox);

  // Brass boiler bands
  for (const [bz, br] of [[-1.65, 0.84], [-3.05, 0.82], [-4.50, 0.79], [-5.90, 0.775]]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(br, 0.024, 8, 28), brassMat);
    band.position.set(0, 2.48, bz);
    g.add(band);
  }

  // Handrails along both boiler sides
  for (const sx of [-1, 1]) {
    const hr = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 6.2, 6), brassMat);
    hr.rotation.x = Math.PI / 2;
    hr.position.set(sx * 0.90, 2.58, -3.95);
    g.add(hr);
  }

  // Cast-iron smokebox barrel & dished door with dart handles
  const sbGeo = new THREE.CylinderGeometry(0.81, 0.81, 2.1, 28);
  sbGeo.rotateX(Math.PI / 2);
  const smokebox = new THREE.Mesh(sbGeo, ironMat);
  smokebox.position.set(0, 2.48, -7.12);
  const sbDoor = new THREE.Mesh(new THREE.SphereGeometry(0.76, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), ironMat);
  sbDoor.rotation.x = -Math.PI / 2;
  sbDoor.position.set(0, 2.48, -8.06);
  const dart1 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 0.045), steelMat);
  dart1.position.set(0.06, 2.48, -8.38);
  dart1.rotation.z = 0.45;
  const dart2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.04), steelMat);
  dart2.position.set(-0.04, 2.44, -8.39);
  dart2.rotation.z = -0.3;
  const hingeTop = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.05), steelMat);
  hingeTop.position.set(0.05, 2.74, -8.28);
  const hingeBot = hingeTop.clone();
  hingeBot.position.y = 2.22;
  g.add(smokebox, sbDoor, dart1, dart2, hingeTop, hingeBot);

  // Flared cast-iron chimney with copper-brass cap rim
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.21, 0.96, 20), ironMat);
  chimney.position.set(0, 3.55, -7.35);
  const chimRim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.042, 10, 22), brassMat);
  chimRim.rotation.x = Math.PI / 2;
  chimRim.position.set(0, 4.02, -7.35);
  g.add(chimney, chimRim);

  // Brass steam dome, Ross pop safety valves & chime whistle
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), brassMat);
  dome.scale.set(1, 1.18, 1);
  dome.position.set(0, 3.16, -3.85);
  const svBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.56), brassMat);
  svBase.position.set(0, 3.24, -1.10);
  for (const sz of [-1.24, -0.96]) {
    const pop = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.28, 10), brassMat);
    pop.position.set(0, 3.44, sz);
    g.add(pop);
  }
  const whistle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.42, 10), brassMat);
  whistle.position.set(0.18, 3.44, -0.35);
  g.add(dome, svBase, whistle);

  // Outside cylinders & valve steam chests
  for (const sx of [-1, 1]) {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.24, 20), ironMat);
    cyl.rotation.x = Math.PI / 2;
    cyl.position.set(sx * 1.18, R_DRIVE, -7.20);
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 1.18, 14), ironMat);
    chest.rotation.x = Math.PI / 2;
    chest.position.set(sx * 1.18, VALVE_Y, -7.12);
    const cylEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.08, 18), brassMat);
    cylEnd.rotation.x = Math.PI / 2;
    cylEnd.position.set(sx * 1.18, R_DRIVE, -7.84);
    const rearCover = cylEnd.clone();
    rearCover.position.z = -6.58;
    // Slidebars guiding crosshead
    for (const sy of [R_DRIVE + 0.14, R_DRIVE - 0.14]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 1.88), steelMat);
      bar.position.set(sx * 1.18, sy, -5.66);
      g.add(bar);
    }
    // Motion bracket supporting expansion link trunnion
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.38), ironMat);
    bracket.position.set(sx * 1.16, 1.22, LINK_Z);
    g.add(cyl, chest, cylEnd, rearCover, bracket);
  }

  // ------------------------------------------------------------------
  // 3. Exterior Cab Shell (hollow interior filled by interactive Cab3D!)
  // ------------------------------------------------------------------
  const cabShell = new THREE.Group();
  const cabBack = 2.68;
  const cabFront = 0.22;
  const cabW = 2.74;
  // Lower cab side sheets
  for (const sx of [-1, 1]) {
    const lowSide = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.16, cabBack - cabFront), greenMat);
    lowSide.position.set(sx * (cabW * 0.5), 1.98, (cabFront + cabBack) * 0.5);
    const rearPillar = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.48, 0.36), greenMat);
    rearPillar.position.set(sx * (cabW * 0.5), 3.16, cabBack - 0.18);
    const frontPillar = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.48, 0.28), greenMat);
    frontPillar.position.set(sx * (cabW * 0.5), 3.16, cabFront + 0.14);
    const windowRim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, cabBack - cabFront), brassMat);
    windowRim.position.set(sx * (cabW * 0.5), 2.54, (cabFront + cabBack) * 0.5);
    // Brass handrail entering cab
    const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.45, 8), brassMat);
    ch.position.set(sx * (cabW * 0.5 + 0.08), 2.38, cabBack - 0.05);
    cabShell.add(lowSide, rearPillar, frontPillar, windowRim, ch);
  }
  // Curved arched cab roof overhead (theta=PI maps to +Y after rotateX(+PI/2))
  const roofGeo = new THREE.CylinderGeometry(2.15, 2.15, cabBack - cabFront + 0.55, 18, 1, true, Math.PI - 0.68, 1.36);
  roofGeo.rotateX(Math.PI / 2);
  const roofMat = ironMat.clone();
  roofMat.side = THREE.DoubleSide;
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.set(0, 1.80, (cabFront + cabBack) * 0.5 + 0.06);
  cabShell.add(roof);
  g.add(cabShell);

  // ------------------------------------------------------------------
  // 4. Driving Wheels (6 ft / 1.83 m), Front Bogie & Animated Valve Gear
  // ------------------------------------------------------------------
  const driverWheels: Array<{ mesh: THREE.Group; side: -1 | 1 }> = [];
  for (const az of AXLE_Z) {
    // Solid steel axle
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.66, 12), ironMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, R_DRIVE, az);
    g.add(axle);
    for (const sx of [-1, 1] as const) {
      const w = buildSpokedWheel(R_DRIVE, 0.16, 16, wheelHubMat, steelMat, brassMat, true, sx);
      w.position.set(sx * 0.80, R_DRIVE, az);
      g.add(w);
      driverWheels.push({ mesh: w, side: sx });
    }
  }

  const bogieWheels: THREE.Group[] = [];
  const bogieFrame = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.30, 2.65), ironMat);
  bogieFrame.position.set(0, R_BOGIE + 0.08, -7.40);
  g.add(bogieFrame);
  for (const bz of [-6.45, -8.35]) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.62, 10), ironMat);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, R_BOGIE, bz);
    g.add(axle);
    for (const sx of [-1, 1] as const) {
      const bw = buildSpokedWheel(R_BOGIE, 0.13, 10, wheelHubMat, steelMat, brassMat, false, sx);
      bw.position.set(sx * 0.78, R_BOGIE, bz);
      g.add(bw);
      bogieWheels.push(bw);
    }
  }

  // Walschaerts Valve Gear on BOTH sides (unit Z rods aligned dynamically every frame!)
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

    g.add(
      sideRod, mainRod, pistonRod, crosshead,
      returnCrank, eccentricRod, expansionLink, dieBlock,
      radiusRod, combinationLever, unionLink
    );

    // Store side-relative base X in userData for zero-alloc updates
    sideRod.userData.x = xBase;
    mainRod.userData.x = xMain;
    pistonRod.userData.x = xMain;
    returnCrank.userData.x = xGear - side * 0.03;
    eccentricRod.userData.x = xGear;
    radiusRod.userData.x = xGear + side * 0.02;
    combinationLever.userData.x = xGear + side * 0.035;
    unionLink.userData.x = xGear + side * 0.035;

    gearSides.push({
      side, sideRod, mainRod, pistonRod, crosshead,
      returnCrank, eccentricRod, expansionLink, dieBlock,
      radiusRod, combinationLever, unionLink,
    });
  }

  function update(wheelAngleRad: number, reverserCutoff: number): void {
    // Rotate coupled drivers (with 90° quartering between right and left sides)
    for (const dw of driverWheels) {
      dw.mesh.rotation.x = wheelAngleRad + (dw.side < 0 ? Math.PI * 0.5 : 0);
    }
    // Rotate smaller front bogie wheels proportionally (R_DRIVE / R_BOGIE)
    const bogieAng = wheelAngleRad * (R_DRIVE / R_BOGIE);
    for (const bw of bogieWheels) bw.rotation.x = bogieAng;

    const normCutoff = Math.max(-1, Math.min(1, reverserCutoff / 0.75));

    for (const gs of gearSides) {
      // Exact crankpin angle matching wheel mesh rotation.x around +X:
      // Local pin at (0, 0, -CRANK_R) rotated by +alpha around +X maps to:
      //   y' = +CRANK_R * sin(alpha)
      //   z' = -CRANK_R * cos(alpha)
      const th = wheelAngleRad + (gs.side < 0 ? Math.PI * 0.5 : 0);
      const pinOffY = Math.sin(th) * CRANK_R;
      const pinOffZ = -Math.cos(th) * CRANK_R;

      // 1. Coupled side rod locked to all 3 crankpins
      gs.sideRod.position.set(gs.sideRod.userData.x, R_DRIVE + pinOffY, AXLE_Z[MAIN_IDX] + pinOffZ);

      // 2. Main connecting rod & sliding crosshead (exact slider-crank)
      const pinZ = AXLE_Z[MAIN_IDX] + pinOffZ;
      const pinY = R_DRIVE + pinOffY;
      const dx = Math.sqrt(Math.max(0.01, L_MAIN * L_MAIN - pinOffY * pinOffY));
      const crossZ = pinZ - dx;
      gs.crosshead.position.z = crossZ;
      alignRodZY(gs.mainRod, pinZ, pinY, crossZ, R_DRIVE, gs.mainRod.userData.x);

      // 3. Piston rod rigidly joining cylinder cover & crosshead
      alignRodZY(gs.pistonRod, CYL_REAR_Z, R_DRIVE, crossZ, R_DRIVE, gs.pistonRod.userData.x);

      // 4. Return crank trailing 90° from crankpin
      const retZ = pinZ + Math.sin(th) * RET_R;
      const retY = pinY - Math.cos(th) * RET_R;
      alignRodZY(gs.returnCrank, pinZ, pinY, retZ, retY, gs.returnCrank.userData.x);

      // 5. Expansion link rocking + eccentric rod welded between return crank & link tail
      const linkAng = Math.cos(th) * 0.27;
      gs.expansionLink.rotation.x = linkAng;
      const tailZ = LINK_Z + Math.sin(linkAng) * LINK_TAIL;
      const tailY = LINK_Y - Math.cos(linkAng) * LINK_TAIL;
      alignRodZY(gs.eccentricRod, retZ, retY, tailZ, tailY, gs.eccentricRod.userData.x);

      // 6. Die block & radius rod shifting visibly with Reverser / Cutoff!
      const dieOff = normCutoff * 0.21;
      const dieZ = LINK_Z - Math.sin(linkAng) * dieOff;
      const dieY = LINK_Y + Math.cos(linkAng) * dieOff;
      gs.dieBlock.position.set(gs.eccentricRod.userData.x + gs.side * 0.01, dieY, dieZ);

      const valveZ = VALVE_BASE_Z + (Math.cos(th) * 0.065 * normCutoff);
      alignRodZY(gs.radiusRod, dieZ, dieY, valveZ, VALVE_Y, gs.radiusRod.userData.x);

      // 7. Combination lever & union link welded to crosshead drop arm
      const combBotZ = valveZ + (crossZ - (-5.60)) * 0.16;
      alignRodZY(gs.combinationLever, valveZ, VALVE_Y + 0.06, combBotZ, UNION_Y, gs.combinationLever.userData.x);
      alignRodZY(gs.unionLink, crossZ, UNION_Y, combBotZ, UNION_Y, gs.unionLink.userData.x);
    }
  }

  // Initialize exact pose at rest
  update(0, 0.6);

  function setHeadlamp(factor: number): void {
    const f = Math.max(0, Math.min(1, factor));
    headlampSpot.intensity = f * 18.0;
    beamMat.opacity = f * 0.14;
    headlampBeam.visible = f > 0.08;
    lampGlow.color.setHex(f > 0.25 ? 0xfff0b8 : 0xe6d29a);
  }

  function setLivery(boilerHex: number): void {
    greenMat.color.setHex(boilerHex);
    wheelHubMat.color.setHex(boilerHex).multiplyScalar(0.32);
  }

  return {
    group: g,
    chimneyLocal: new THREE.Vector3(0, 4.04, -7.35),
    whistleLocal: new THREE.Vector3(0.18, 3.65, -0.35),
    safetyLocal: new THREE.Vector3(0, 3.60, -1.10),
    cylLeftLocal: new THREE.Vector3(-1.26, 0.62, -7.15),
    cylRightLocal: new THREE.Vector3(1.26, 0.62, -7.15),
    update,
    setHeadlamp,
    setLivery,
  };
}
