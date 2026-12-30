import * as THREE from 'three';
import { collectWorldTextures, createContactShadowMaterial, type WorldTextures } from '../world/textures';
import { createRouteSample, type RouteData } from '../world/routeData';
import { wrapMod } from '../world/noise';
import { StaticMeshBatcher, mergeNormalizedGeometries, disposeObject3D, type MergeEntry } from '../world/geometryMerge';

interface AxleSlot {
  vehicleIdx: number;
  localY: number;
  localZ: number;
  wheelRadius: number;
}

interface ConsistVehicle {
  group: THREE.Group;
  frontOffsetM: number; // Offset behind loco origin (positive = further behind)
  rearOffsetM: number;
  wheelRadius: number;
}

export interface CoachConfig {
  name: string;
  len: number;
  isBrakeVan: boolean;
  winCount: number;
}

export const COACH_CONFIGS: readonly CoachConfig[] = [
  { name: 'NO. 4201 • FIRST', len: 13.2, isBrakeVan: false, winCount: 6 },
  { name: 'NO. 4202 • THIRD', len: 13.2, isBrakeVan: false, winCount: 7 },
  { name: 'NO. 4203 • DINING', len: 13.2, isBrakeVan: false, winCount: 5 },
  { name: 'NO. 4204 • THIRD', len: 13.2, isBrakeVan: false, winCount: 7 },
  { name: 'NO. 4205 • BRAKE THIRD', len: 11.4, isBrakeVan: true, winCount: 3 },
] as const;

export const CONSIST_AXLE_XSPAN = 1.52;
export const CONSIST_WHEEL_SPIN_SIGN = -1;

export const CONSIST_BOUNDS = {
  coachWidth: 2.76,      // <= 2.82 m British loading gauge
  coachRoofMaxY: 3.96,   // <= 4.02 m British loading gauge
  gangwayGapM: 0.78,
  tenderLenM: 6.2,
  tenderFrontOffsetM: 4.5,
  tenderRearOffsetM: 8.4,
  coachStartCursorM: 10.2,
  vehicleCount: 6,       // 1 tender + 5 passenger carriages
  rakeLengthM: 64.2,     // sum of 5 coach lengths (fits 72 m Cairn Moor Halt)
} as const;

export interface ArticulatedConsist {
  group: THREE.Group;
  coalPileMesh: THREE.Mesh;
  update(locoS: number, wheelTravelM: number, coalPct: number, route: RouteData): void;
  setNightAndSnow(lampFactor: number, snowCover: number): void;
  setLivery(boilerHex: number): void;
  getPassengerWindowObject(): THREE.Object3D;
  dispose(): void;
}

function makeCoachNumberTex(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#5c1410';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#dfba62';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = '#f8e3a1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 22px Georgia, serif';
  ctx.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Builds an extruded carriage side-panel band with British tumblehome curve
 * and crisp planar Z-Y UVs so waist lining and cream eaves sit at exact heights.
 */
function buildTumblehomeBand(
  len: number,
  y0: number,
  y1: number,
  halfW0: number,
  halfW1: number,
  midBulge: number,
  tileLenM: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const yMid = (y0 + y1) * 0.5;
  const wMid = (halfW0 + halfW1) * 0.5 + midBulge;

  shape.moveTo(-halfW0, y0);
  shape.quadraticCurveTo(-wMid, yMid, -halfW1, y1);
  shape.lineTo(halfW1, y1);
  shape.quadraticCurveTo(wMid, yMid, halfW0, y0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: len,
    bevelEnabled: false,
    curveSegments: 6,
  });
  geo.translate(0, 0, -len * 0.5);

  // Planar side UVs: side faces use Z/tileLenM and normalized Y height (0..1)
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const invSpanY = 1 / Math.max(0.01, y1 - y0);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    if (nx > 0.5) {
      uv.setXY(i, (pz + len * 0.5) / tileLenM, (py - y0) * invSpanY);
    } else {
      uv.setXY(i, (px + 1.4) * 0.35, (py - y0) * invSpanY);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Builds instanced spoked wheelset geometries (axle + twin spoked wheels with flanges).
 */
function buildSpokedAxleSetGeometries(
  radius: number,
  xSpan: number,
  spokeCount: number,
  label: string
): { axleGeo: THREE.BufferGeometry; wheelsGeo: THREE.BufferGeometry } {
  const tmp = new THREE.Object3D();
  const axleEntries: MergeEntry[] = [];
  const wheelEntries: MergeEntry[] = [];

  // Central steel axle shaft
  const rawAxle = new THREE.CylinderGeometry(0.075, 0.075, xSpan + 0.08, 10);
  tmp.position.set(0, 0, 0);
  tmp.rotation.set(0, 0, Math.PI / 2);
  tmp.scale.set(1, 1, 1);
  tmp.updateMatrix();
  axleEntries.push({ geometry: rawAxle, matrix: tmp.matrix.clone() });

  const tyre = new THREE.TorusGeometry(radius - 0.042, 0.044, 6, 20);
  const flange = new THREE.TorusGeometry(radius + 0.018, 0.018, 5, 20);
  const hub = new THREE.CylinderGeometry(radius * 0.25, radius * 0.25, 0.14, 10);
  const spoke = new THREE.BoxGeometry(0.052, radius * 0.80, 0.038);

  for (const sx of [-1, 1]) {
    const wx = sx * (xSpan * 0.48);

    // Tyre & inner flange (steel)
    tmp.position.set(wx, 0, 0);
    tmp.rotation.set(0, Math.PI / 2, 0);
    tmp.updateMatrix();
    wheelEntries.push({ geometry: tyre, matrix: tmp.matrix.clone() });

    tmp.position.set(wx - sx * 0.052, 0, 0);
    tmp.rotation.set(0, Math.PI / 2, 0);
    tmp.updateMatrix();
    wheelEntries.push({ geometry: flange, matrix: tmp.matrix.clone() });

    // Hub & spokes (dark iron)
    tmp.position.set(wx, 0, 0);
    tmp.rotation.set(0, 0, Math.PI / 2);
    tmp.updateMatrix();
    axleEntries.push({ geometry: hub, matrix: tmp.matrix.clone() });

    for (let si = 0; si < spokeCount; si++) {
      const a = (si / spokeCount) * Math.PI * 2;
      tmp.position.set(wx, Math.sin(a) * radius * 0.44, Math.cos(a) * radius * 0.44);
      tmp.rotation.set(Math.PI / 2 - a, 0, 0);
      tmp.updateMatrix();
      axleEntries.push({ geometry: spoke, matrix: tmp.matrix.clone() });
    }
  }

  const axleGeo = mergeNormalizedGeometries(axleEntries, `${label}_axle_hub`);
  const wheelsGeo = mergeNormalizedGeometries(wheelEntries, `${label}_tyres`);
  rawAxle.dispose();
  tyre.dispose();
  flange.dispose();
  hub.dispose();
  spoke.dispose();
  return { axleGeo, wheelsGeo };
}

/**
 * Builds the articulated 1936 passenger consist behind the 4-6-0 locomotive:
 *  - Matching weathered 6-wheel coal tender (with dynamic coal pile & livery hook)
 *  - 5 crimson-and-cream corridor carriages with tumblehome bodies, recessed multi-pane
 *    windows, corrugated gangways, torpedo vents, underframe trusses, and spoked wheels
 * Static vehicle meshes are merged by material; rotating axles use 4 world-space InstancedMeshes.
 */
export function buildArticulatedConsist(textures: WorldTextures): ArticulatedConsist {
  const root = new THREE.Group();
  root.name = 'articulated_consist';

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
    metalness: 0.64,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xbac2ca, roughness: 0.26, metalness: 0.90 });
  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.agedBrass.map,
    normalMap: textures.agedBrass.normalMap,
    roughnessMap: textures.agedBrass.roughnessMap,
    roughness: 1.0,
    metalness: 0.88,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    map: textures.coachCrimson.map,
    normalMap: textures.coachCrimson.normalMap,
    roughnessMap: textures.coachCrimson.roughnessMap,
    roughness: 1.0,
    metalness: 0.20,
  });
  const creamMat = new THREE.MeshStandardMaterial({
    map: textures.coachCream.map,
    normalMap: textures.coachCream.normalMap,
    roughnessMap: textures.coachCream.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x45474c, roughness: 0.82, metalness: 0.14 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x1d2e3d,
    roughness: 0.10,
    metalness: 0.78,
    emissive: 0x3b2c12,
    emissiveIntensity: 0.30,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    map: textures.coalPile.map,
    normalMap: textures.coalPile.normalMap,
    roughnessMap: textures.coalPile.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
  });
  const bufferRed = new THREE.MeshStandardMaterial({ color: 0x8f2218, roughness: 0.46, metalness: 0.22 });
  const winFrameMat = crimsonMat;
  const bellowsMat = ironMat;
  const wheelHubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x1e4d33).multiplyScalar(0.38).getHex(),
    roughness: 0.54,
    metalness: 0.32,
  });

  const vehicles: ConsistVehicle[] = [];
  const tenderAxleSlots: AxleSlot[] = [];
  const coachAxleSlots: AxleSlot[] = [];
  const contactShadowMat = createContactShadowMaterial(textures, 0.62);

  // ------------------------------------------------------------------
  // 1. Hero 6-Wheel Coal Tender (coupled directly behind cab)
  // ------------------------------------------------------------------
  const tenderG = new THREE.Group();
  const tenderBatch = new StaticMeshBatcher();
  const tLen = CONSIST_BOUNDS.tenderLenM;

  const tFrame = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.54, tLen), ironMat);
  tFrame.position.set(0, 0.92, 0);
  const tBeam = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.38, 0.22), bufferRed);
  tBeam.position.set(0, 1.0, tLen * 0.5 + 0.08);
  const tBody = new THREE.Mesh(new THREE.BoxGeometry(2.52, 1.66, tLen - 0.18), greenMat);
  tBody.position.set(0, 1.98, 0);
  tenderBatch.addMesh(tFrame);
  tenderBatch.addMesh(tBeam);
  tenderBatch.addMesh(tBody);

  // Panelled riveted tank side beading & flared top coal coping
  for (const sx of [-1, 1]) {
    const flare = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.38, tLen - 0.16), greenMat);
    flare.position.set(sx * 1.25, 2.96, 0);
    flare.rotation.z = -sx * 0.24;
    const lipBead = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, tLen - 0.16), brassMat);
    lipBead.position.set(sx * 1.28, 1.88, 0);
    const botBead = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, tLen - 0.16), brassMat);
    botBead.position.set(sx * 1.28, 1.24, 0);
    tenderBatch.addMesh(flare);
    tenderBatch.addMesh(lipBead);
    tenderBatch.addMesh(botBead);

    // Outside cast axlebox frames with horizontal leaf springs at each axle
    for (const tz of [-1.95, 0, 1.95]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.36), ironMat);
      box.position.set(sx * 1.06, 0.56, tz);
      const spring = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.92), ironMat);
      spring.position.set(sx * 1.08, 0.80, tz);
      tenderBatch.addMesh(box);
      tenderBatch.addMesh(spring);
    }
  }

  // Front coal bulkhead + front dragbox/rubbing blocks/deck + rear plate + ladder + buffers + coupling bar & vacuum hose
  const tFrontBeam = new THREE.Mesh(new THREE.BoxGeometry(2.60, 0.42, 0.20), ironMat);
  tFrontBeam.position.set(0, 0.98, -tLen * 0.5 - 0.06);
  const tFrontDeck = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.08, 0.44), ironMat);
  tFrontDeck.position.set(0, 1.46, -tLen * 0.5 + 0.14);
  tenderBatch.addMesh(tFrontBeam);
  tenderBatch.addMesh(tFrontDeck);
  for (const bx of [-0.78, 0.78]) {
    const fBlock = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.18), steelMat);
    fBlock.position.set(bx, 1.04, -tLen * 0.5 - 0.20);
    tenderBatch.addMesh(fBlock);
  }
  for (const sx of [-1, 1]) {
    const fGrab = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.36, 8), brassMat);
    fGrab.position.set(sx * 1.18, 2.12, -tLen * 0.5 - 0.02);
    tenderBatch.addMesh(fGrab);
  }

  const tFrontPlate = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.72, 0.10), ironMat);
  tFrontPlate.position.set(0, 2.98, -tLen * 0.45);
  const tRearFlare = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.34, 0.10), greenMat);
  tRearFlare.position.set(0, 2.94, tLen * 0.47);
  tRearFlare.rotation.x = 0.22;
  tenderBatch.addMesh(tFrontPlate);
  tenderBatch.addMesh(tRearFlare);

  for (const bx of [-0.88, 0.88]) {
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.13, 0.30, 10), ironMat);
    shank.rotation.x = Math.PI / 2;
    shank.position.set(bx, 1.0, tLen * 0.5 + 0.26);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.05, 14), steelMat);
    head.rotation.x = Math.PI / 2;
    head.position.set(bx, 1.0, tLen * 0.5 + 0.42);
    const lampIron = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), ironMat);
    lampIron.position.set(bx * 1.15, 1.32, tLen * 0.5 + 0.14);
    tenderBatch.addMesh(shank);
    tenderBatch.addMesh(head);
    tenderBatch.addMesh(lampIron);
  }
  // Rear coupling hook, screw coupling bar with turnbuckle, draped vacuum brake hose & ladder
  const tHook = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.024, 6, 10), steelMat);
  tHook.position.set(0, 1.0, tLen * 0.5 + 0.24);
  const tScrewBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.62), steelMat);
  tScrewBar.position.set(0, 1.0, tLen * 0.5 + 0.36);
  const tTurnbuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.16, 8), ironMat);
  tTurnbuckle.rotation.x = Math.PI / 2;
  tTurnbuckle.position.set(0, 1.0, tLen * 0.5 + 0.36);
  const tVacCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.36, 1.12, tLen * 0.5 + 0.12),
    new THREE.Vector3(0.36, 0.80, tLen * 0.5 + 0.40),
    new THREE.Vector3(0.36, 1.12, tLen * 0.5 + 0.68),
  ]);
  const tVacHose = new THREE.Mesh(new THREE.TubeGeometry(tVacCurve, 10, 0.028, 7, false), ironMat);
  tenderBatch.addMesh(tHook);
  tenderBatch.addMesh(tScrewBar);
  tenderBatch.addMesh(tTurnbuckle);
  tenderBatch.addMesh(tVacHose);
  for (const lx of [-0.95, -0.58]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.72, 6), ironMat);
    rail.position.set(lx, 2.02, tLen * 0.5 + 0.04);
    tenderBatch.addMesh(rail);
  }
  for (let ri = 0; ri < 5; ri++) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.37, 6), brassMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(-0.765, 1.38 + ri * 0.32, tLen * 0.5 + 0.04);
    tenderBatch.addMesh(rung);
  }

  const tenderMeshes = tenderBatch.flushInto(tenderG, 'tender_static');
  for (const m of tenderMeshes) {
    if (m.material === greenMat || m.material === ironMat || m.material === bufferRed) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  }

  // Dynamic 3D coal bunker pile (kept unmerged; scales height with coalPct!)
  const coalPileGeo = new THREE.DodecahedronGeometry(1.12, 1);
  const coalPileMesh = new THREE.Mesh(coalPileGeo, coalMat);
  coalPileMesh.scale.set(0.96, 0.48, 2.05);
  coalPileMesh.position.set(0, 3.02, -0.05);
  coalPileMesh.castShadow = true;
  tenderG.add(coalPileMesh);

  for (const tz of [-1.95, 0, 1.95]) {
    tenderAxleSlots.push({ vehicleIdx: 0, localY: 0.54, localZ: tz, wheelRadius: 0.54 });
  }
  if (contactShadowMat) {
    const tCsGeo = new THREE.PlaneGeometry(2.85, tLen + 0.5);
    tCsGeo.rotateX(-Math.PI / 2);
    const tCsMesh = new THREE.Mesh(tCsGeo, contactShadowMat);
    tCsMesh.position.set(0, 0.04, 0);
    tCsMesh.renderOrder = 2;
    tenderG.add(tCsMesh);
  }
  root.add(tenderG);
  vehicles.push({
    group: tenderG,
    frontOffsetM: CONSIST_BOUNDS.tenderFrontOffsetM,
    rearOffsetM: CONSIST_BOUNDS.tenderRearOffsetM,
    wheelRadius: 0.54,
  });

  // ------------------------------------------------------------------
  // 2. Five 1936 Crimson-and-Cream Corridor Carriages (64.2 m rake)
  // ------------------------------------------------------------------
  let cursor = CONSIST_BOUNDS.coachStartCursorM;
  for (let ci = 0; ci < COACH_CONFIGS.length; ci++) {
    const cfg = COACH_CONFIGS[ci];
    const vIdx = ci + 1;
    const cg = new THREE.Group();
    const batch = new StaticMeshBatcher();
    const len = cfg.len;

    // Steel solebar & underframe chassis
    const chas = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.34, len), ironMat);
    chas.position.set(0, 1.06, 0);
    batch.addMesh(chas);

    // Underframe truss rods, vacuum cylinder & battery boxes
    for (const sx of [-0.95, 0.95]) {
      const truss = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len * 0.52, 6), ironMat);
      truss.rotation.x = Math.PI / 2;
      truss.position.set(sx, 0.72, 0);
      batch.addMesh(truss);
      for (const pz of [-len * 0.14, len * 0.14]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.05), ironMat);
        post.position.set(sx, 0.86, pz);
        batch.addMesh(post);
      }
    }
    const batBox = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.42, 1.56), ironMat);
    batBox.position.set(0, 0.74, -0.6);
    const vacCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.96, 10), ironMat);
    vacCyl.rotation.z = Math.PI / 2;
    vacCyl.position.set(0, 0.76, 1.15);
    batch.addMesh(batBox);
    batch.addMesh(vacCyl);

    // Extruded curved tumblehome body (lower crimson lake + upper weathered cream)
    const lowerGeo = buildTumblehomeBand(len - 0.12, 1.24, 2.38, 1.29, 1.38, 0.03, 4.2);
    const upperGeo = buildTumblehomeBand(len - 0.14, 2.38, 3.36, 1.38, 1.34, 0.015, 4.2);
    batch.addMesh(new THREE.Mesh(lowerGeo, crimsonMat));
    batch.addMesh(new THREE.Mesh(upperGeo, creamMat));

    // Arched elliptical roof (explicit XY arch extruded along Z -> guaranteed centered at x=0, pointing +Y!)
    // Base eaves at y = 3.34..3.36, crown at y = 3.90 (strictly <= 3.96 m loading gauge)
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-1.39, 3.34);
    roofShape.lineTo(-1.39, 3.40);
    roofShape.quadraticCurveTo(-1.32, 3.74, -0.78, 3.86);
    roofShape.quadraticCurveTo(0.0, 3.93, 0.78, 3.86);
    roofShape.quadraticCurveTo(1.32, 3.74, 1.39, 3.40);
    roofShape.lineTo(1.39, 3.34);
    roofShape.closePath();
    const rGeo = new THREE.ExtrudeGeometry(roofShape, {
      depth: len + 0.16,
      bevelEnabled: false,
      curveSegments: 8,
    });
    rGeo.translate(0, 0, -(len + 0.16) * 0.5);
    const roof = new THREE.Mesh(rGeo, roofMat);
    batch.addMesh(roof);

    for (const sx of [-1.02, 1.02]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, len + 0.06), roofMat);
      strip.position.set(sx, 3.74, 0);
      batch.addMesh(strip);
    }
    const ventCount = cfg.isBrakeVan ? 3 : 4;
    for (let vi = 0; vi < ventCount; vi++) {
      const vz = -len * 0.36 + (vi / Math.max(1, ventCount - 1)) * (len * 0.72);
      const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.12, 0.18, 8), ironMat);
      vent.position.set(0, 3.90, vz);
      batch.addMesh(vent);
    }

    // Corrugated gangway bellows & couplings at both carriage ends
    // Omit bellows on Coach 0 front (faces open tender) and Brake Third rear (exposes guard's tail lamp!)
    for (const endDir of [-1, 1]) {
      const isCoach0Front = ci === 0 && endDir === -1;
      const isBrakeRear = cfg.isBrakeVan && endDir === 1;
      const hasGangway = !isCoach0Front && !isBrakeRear;
      const baseZ = endDir * (len * 0.5);

      if (hasGangway) {
        // 4-rib corrugated bellows meeting adjacent carriage flush across 0.78 m gap
        for (let ri = 0; ri < 4; ri++) {
          const rib = new THREE.Mesh(new THREE.BoxGeometry(1.16 - ri * 0.03, 2.16 - ri * 0.03, 0.09), bellowsMat);
          rib.position.set(0, 2.34, baseZ + endDir * (0.045 + ri * 0.088));
          batch.addMesh(rib);
        }
        const facePlate = new THREE.Mesh(new THREE.BoxGeometry(1.06, 2.08, 0.04), ironMat);
        facePlate.position.set(0, 2.34, baseZ + endDir * 0.37);
        batch.addMesh(facePlate);

        // Full flanged buffers kissing head-to-head across the gangway gap
        for (const bx of [-0.88, 0.88]) {
          const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.12, 0.30, 8), ironMat);
          shank.rotation.x = Math.PI / 2;
          shank.position.set(bx, 1.02, baseZ + endDir * 0.19);
          const head = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.045, 12), steelMat);
          head.rotation.x = Math.PI / 2;
          head.position.set(bx, 1.02, baseZ + endDir * 0.36);
          batch.addMesh(shank);
          batch.addMesh(head);
        }

        // Coupling drawbar & draped vacuum hose on rear end spanning to following coach
        if (endDir === 1) {
          const linkBar = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.07, 0.76), steelMat);
          linkBar.position.set(0, 1.0, baseZ + 0.39);
          const vacCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.34, 1.08, baseZ + 0.06),
            new THREE.Vector3(0.34, 0.76, baseZ + 0.39),
            new THREE.Vector3(0.34, 1.08, baseZ + 0.72),
          ]);
          const vacHose = new THREE.Mesh(new THREE.TubeGeometry(vacCurve, 10, 0.025, 6, false), ironMat);
          batch.addMesh(linkBar);
          batch.addMesh(vacHose);
        }
      } else {
        // Neat exposed vestibule end bulkhead trim, grab rails, drawhook & full flanged buffers
        const doorTrim = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.98, 0.04), crimsonMat);
        doorTrim.position.set(0, 2.28, baseZ + endDir * 0.02);
        const hook = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.022, 6, 10), steelMat);
        hook.position.set(0, 1.0, baseZ + endDir * 0.16);
        batch.addMesh(doorTrim);
        batch.addMesh(hook);

        for (const sx of [-1, 1]) {
          const grab = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.85, 6), brassMat);
          grab.position.set(sx * 1.18, 1.85, baseZ + endDir * 0.04);
          batch.addMesh(grab);
        }

        // Coach 0 front buffers meet tender rear buffer heads cleanly at offset 9.97 m (10.20 - 0.23 === 9.55 + 0.42)
        const bufHeadOff = isCoach0Front ? 0.23 : 0.30;
        for (const bx of [-0.88, 0.88]) {
          const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.12, bufHeadOff - 0.02, 10), ironMat);
          shank.rotation.x = Math.PI / 2;
          shank.position.set(bx, 1.02, baseZ + endDir * (bufHeadOff * 0.5));
          const head = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.045, 14), steelMat);
          head.rotation.x = Math.PI / 2;
          head.position.set(bx, 1.02, baseZ + endDir * bufHeadOff);
          batch.addMesh(shank);
          batch.addMesh(head);
        }
      }
    }

    // Recessed multi-pane compartment windows + vertical dividers + lit nameplate
    const plateMat = new THREE.MeshStandardMaterial({
      map: makeCoachNumberTex(cfg.name),
      roughness: 0.46,
      metalness: 0.12,
    });
    for (const sx of [-1, 1]) {
      const winCount = cfg.winCount;
      const winW = cfg.isBrakeVan ? 1.12 : cfg.name.includes('DINING') ? 1.54 : 1.16;
      for (let wi = 0; wi < winCount; wi++) {
        const wz = -len * 0.38 + (wi / Math.max(1, winCount - 1)) * (len * 0.76);
        // Dark reflective glass catching sky IBL + warm dusk glow
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.62, winW), windowMat);
        win.position.set(sx * 1.365, 2.90, wz);
        batch.addMesh(win);

        // Sill & lintel framing strips + vertical central/transom dividers
        const sill = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, winW + 0.08), winFrameMat);
        sill.position.set(sx * 1.38, 2.575, wz);
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, winW + 0.08), winFrameMat);
        lintel.position.set(sx * 1.38, 3.225, wz);
        const transom = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.032, winW), winFrameMat);
        transom.position.set(sx * 1.38, 3.04, wz);
        batch.addMesh(sill);
        batch.addMesh(lintel);
        batch.addMesh(transom);

        const div = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.62, 0.04), winFrameMat);
        div.position.set(sx * 1.38, 2.90, wz);
        batch.addMesh(div);
      }
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.30), plateMat);
      plate.position.set(sx * 1.39, 1.98, 0);
      plate.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      batch.addMesh(plate);
    }

    // Detailed bogie sideframes with axleboxes & coil springs
    const bogieSpan = len * 0.32;
    for (const bz of [-bogieSpan, bogieSpan]) {
      const bf = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.24, 2.38), ironMat);
      bf.position.set(0, 0.66, bz);
      batch.addMesh(bf);
      for (const sx of [-1, 1]) {
        const sideBeam = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.28, 2.52), ironMat);
        sideBeam.position.set(sx * 0.94, 0.60, bz);
        batch.addMesh(sideBeam);
        const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.20, 8), ironMat);
        coil.position.set(sx * 0.96, 0.60, bz);
        batch.addMesh(coil);
        for (const az of [-0.88, 0.88]) {
          const axBox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.24), ironMat);
          axBox.position.set(sx * 0.98, 0.48, bz + az);
          batch.addMesh(axBox);
        }
      }
      for (const az of [-0.88, 0.88]) {
        coachAxleSlots.push({ vehicleIdx: vIdx, localY: 0.46, localZ: bz + az, wheelRadius: 0.46 });
      }
    }

    const coachMeshes = batch.flushInto(cg, `coach_${ci}`);
    for (const m of coachMeshes) {
      const isPrimary =
        m.material === crimsonMat ||
        m.material === creamMat ||
        m.material === roofMat ||
        m.material === ironMat;
      if (isPrimary) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    }

    // Rear guard's tail lamp on the final Brake Third carriage (unobstructed!)
    if (cfg.isBrakeVan) {
      const tlHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.16, 10), ironMat);
      tlHousing.rotation.x = Math.PI / 2;
      tlHousing.position.set(0, 1.66, len * 0.5 + 0.12);
      const tl = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
      tl.position.set(0, 1.66, len * 0.5 + 0.20);
      cg.add(tlHousing, tl);
    }

    if (contactShadowMat) {
      const cCsGeo = new THREE.PlaneGeometry(2.90, len + 0.5);
      cCsGeo.rotateX(-Math.PI / 2);
      const cCsMesh = new THREE.Mesh(cCsGeo, contactShadowMat);
      cCsMesh.position.set(0, 0.04, 0);
      cCsMesh.renderOrder = 2;
      cg.add(cCsMesh);
    }

    root.add(cg);
    const frontOff = cursor + len * 0.18;
    const rearOff = cursor + len * 0.82;
    vehicles.push({ group: cg, frontOffsetM: frontOff, rearOffsetM: rearOff, wheelRadius: 0.46 });
    cursor += len + CONSIST_BOUNDS.gangwayGapM;
  }

  // 4 world-space InstancedMeshes for all 23 spoked consist axles (frustumCulled = false!)
  const tenderAxleGeos = buildSpokedAxleSetGeometries(0.54, CONSIST_AXLE_XSPAN, 12, 'tender_axle');
  const coachAxleGeos = buildSpokedAxleSetGeometries(0.46, CONSIST_AXLE_XSPAN, 10, 'coach_axle');

  const tAxleInst = new THREE.InstancedMesh(tenderAxleGeos.axleGeo, wheelHubMat, tenderAxleSlots.length);
  const tWheelInst = new THREE.InstancedMesh(tenderAxleGeos.wheelsGeo, steelMat, tenderAxleSlots.length);
  const cAxleInst = new THREE.InstancedMesh(coachAxleGeos.axleGeo, ironMat, coachAxleSlots.length);
  const cWheelInst = new THREE.InstancedMesh(coachAxleGeos.wheelsGeo, steelMat, coachAxleSlots.length);
  tAxleInst.frustumCulled = false;
  tWheelInst.frustumCulled = false;
  cAxleInst.frustumCulled = false;
  cWheelInst.frustumCulled = false;
  tAxleInst.castShadow = true;
  cAxleInst.castShadow = true;
  root.add(tAxleInst, tWheelInst, cAxleInst, cWheelInst);

  // Pre-allocated scratch math objects (zero per-frame GC)
  const basisMat = new THREE.Matrix4();
  const dir = new THREE.Vector3();
  const negDir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);
  const qSpin = new THREE.Quaternion();
  const qFinal = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3(1, 1, 1);
  const tmpMat = new THREE.Matrix4();

  function updateAxleBatch(
    slots: AxleSlot[],
    axleInst: THREE.InstancedMesh,
    wheelInst: THREE.InstancedMesh,
    wheelTravelM: number
  ): void {
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const vg = vehicles[slot.vehicleIdx].group;
      tmpPos.set(0, slot.localY, slot.localZ).applyQuaternion(vg.quaternion).add(vg.position);
      qSpin.setFromAxisAngle(xAxis, CONSIST_WHEEL_SPIN_SIGN * wheelTravelM / slot.wheelRadius);
      qFinal.multiplyQuaternions(vg.quaternion, qSpin);
      tmpMat.compose(tmpPos, qFinal, tmpScale);
      axleInst.setMatrixAt(i, tmpMat);
      wheelInst.setMatrixAt(i, tmpMat);
    }
    axleInst.instanceMatrix.needsUpdate = true;
    wheelInst.instanceMatrix.needsUpdate = true;
  }

  const pf = createRouteSample();
  const pr = createRouteSample();

  function update(locoS: number, wheelTravelM: number, coalPct: number, route: RouteData): void {
    const cFrac = Math.max(0.15, Math.min(1, coalPct / 100));
    coalPileMesh.scale.y = 0.18 + cFrac * 0.36;
    coalPileMesh.position.y = 2.74 + cFrac * 0.34;

    const total = route.totalLength;
    for (const v of vehicles) {
      const sf = wrapMod(locoS - v.frontOffsetM, total);
      const sr = wrapMod(locoS - v.rearOffsetM, total);
      route.sampleAtSInto(sf, pf);
      route.sampleAtSInto(sr, pr);

      v.group.position.addVectors(pf.pos, pr.pos).multiplyScalar(0.5);
      dir.subVectors(pf.pos, pr.pos).normalize();
      up.addVectors(pf.up, pr.up).normalize();
      right.crossVectors(dir, up).normalize();
      if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
      up.crossVectors(right, dir).normalize();

      negDir.copy(dir).negate();
      basisMat.makeBasis(right, up, negDir);
      v.group.quaternion.setFromRotationMatrix(basisMat);
    }

    updateAxleBatch(tenderAxleSlots, tAxleInst, tWheelInst, wheelTravelM);
    updateAxleBatch(coachAxleSlots, cAxleInst, cWheelInst, wheelTravelM);
  }

  const baseRoof = new THREE.Color(0x45474c);
  const snowRoof = new THREE.Color(0xdbe6f0);
  const baseWin = new THREE.Color(0x3b2c12);
  const nightWin = new THREE.Color(0xffc86b);

  function setNightAndSnow(lampFactor: number, snowCover: number): void {
    const lf = Math.max(0, Math.min(1, lampFactor));
    const sc = Math.max(0, Math.min(1, snowCover));
    windowMat.emissive.copy(baseWin).lerp(nightWin, lf);
    windowMat.emissiveIntensity = 0.25 + lf * 1.65;
    roofMat.color.copy(baseRoof).lerp(snowRoof, sc * 0.78);
  }

  function setLivery(boilerHex: number): void {
    greenMat.color.setHex(boilerHex);
    wheelHubMat.color.setHex(boilerHex).multiplyScalar(0.38);
  }

  return {
    group: root,
    coalPileMesh,
    update,
    setNightAndSnow,
    setLivery,
    getPassengerWindowObject: () => vehicles[1].group,
    dispose() {
      disposeObject3D(root, { disposeTextures: true, sharedTextures: collectWorldTextures(textures) });
    },
  };
}
