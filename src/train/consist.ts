import * as THREE from 'three';
import type { WorldTextures } from '../world/textures';
import type { RouteData } from '../world/routeData';
import { wrapMod } from '../world/noise';
import { StaticMeshBatcher, mergeNormalizedGeometries } from '../world/geometryMerge';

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

export interface ArticulatedConsist {
  group: THREE.Group;
  coalPileMesh: THREE.Mesh;
  update(locoS: number, wheelTravelM: number, coalPct: number, route: RouteData): void;
  setNightAndSnow(lampFactor: number, snowCover: number): void;
  getPassengerWindowObject(): THREE.Object3D;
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
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildAxleSetGeometries(
  radius: number,
  xSpan: number,
  label: string
): { axleGeo: THREE.BufferGeometry; wheelsGeo: THREE.BufferGeometry } {
  const tmp = new THREE.Object3D();
  const rawAxle = new THREE.CylinderGeometry(0.08, 0.08, xSpan, 10);
  tmp.position.set(0, 0, 0);
  tmp.rotation.set(0, 0, Math.PI / 2);
  tmp.scale.set(1, 1, 1);
  tmp.updateMatrix();
  const axleGeo = mergeNormalizedGeometries([{ geometry: rawAxle, matrix: tmp.matrix.clone() }], `${label}_axle`);
  rawAxle.dispose();

  const rawWheel = new THREE.CylinderGeometry(radius, radius, 0.12, 16);
  const entries = [-1, 1].map((sx) => {
    tmp.position.set(sx * (xSpan * 0.48), 0, 0);
    tmp.rotation.set(0, 0, Math.PI / 2);
    tmp.updateMatrix();
    return { geometry: rawWheel, matrix: tmp.matrix.clone() };
  });
  const wheelsGeo = mergeNormalizedGeometries(entries, `${label}_wheels`);
  rawWheel.dispose();
  return { axleGeo, wheelsGeo };
}

/**
 * Builds the articulated 1936 passenger consist behind the 4-6-0 locomotive:
 *  - Matching weathered 6-wheel coal tender (with dynamic coal pile height!)
 *  - 3 crimson-and-cream corridor passenger coaches
 *  - Rear brake / guard's van with tail lamp
 * Static vehicle meshes are merged by material; rotating axles use 4 world-space InstancedMeshes.
 */
export function buildArticulatedConsist(textures: WorldTextures): ArticulatedConsist {
  const root = new THREE.Group();
  root.name = 'articulated_consist';

  const greenMat = new THREE.MeshStandardMaterial({
    map: textures.locoGreen.map,
    normalMap: textures.locoGreen.normalMap,
    roughnessMap: textures.locoGreen.roughnessMap,
    roughness: 0.56,
    metalness: 0.25,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    map: textures.castIron.map,
    normalMap: textures.castIron.normalMap,
    roughnessMap: textures.castIron.roughnessMap,
    roughness: 0.68,
    metalness: 0.62,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xaab2ba, roughness: 0.30, metalness: 0.86 });
  const crimsonMat = new THREE.MeshStandardMaterial({
    map: textures.coachCrimson.map,
    normalMap: textures.coachCrimson.normalMap,
    roughnessMap: textures.coachCrimson.roughnessMap,
    roughness: 0.46,
    metalness: 0.22,
  });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xeadcc0, roughness: 0.48, metalness: 0.08 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x45474c, roughness: 0.84, metalness: 0.14 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x26394a,
    roughness: 0.14,
    metalness: 0.65,
    emissive: 0x3b2c12,
    emissiveIntensity: 0.35,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    map: textures.coalPile.map,
    normalMap: textures.coalPile.normalMap,
    roughnessMap: textures.coalPile.roughnessMap,
    roughness: 0.88,
    metalness: 0.08,
  });
  const bufferRed = new THREE.MeshStandardMaterial({ color: 0x8f2218, roughness: 0.48 });

  const vehicles: ConsistVehicle[] = [];
  const tenderAxleSlots: AxleSlot[] = [];
  const coachAxleSlots: AxleSlot[] = [];

  // ------------------------------------------------------------------
  // 1. Weathered 6-Wheel Coal Tender (coupled directly behind cab at +2.68 m)
  // ------------------------------------------------------------------
  const tenderG = new THREE.Group();
  const tenderBatch = new StaticMeshBatcher();
  const tLen = 6.2;
  const tFrame = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.56, tLen), ironMat);
  tFrame.position.set(0, 0.92, 0);
  const tBeam = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.38, 0.22), bufferRed);
  tBeam.position.set(0, 1.0, tLen * 0.5 + 0.08);
  const tBody = new THREE.Mesh(new THREE.BoxGeometry(2.54, 1.72, tLen - 0.18), greenMat);
  tBody.position.set(0, 2.02, 0);
  tenderBatch.addMesh(tFrame);
  tenderBatch.addMesh(tBeam);
  tenderBatch.addMesh(tBody);

  for (const sx of [-1, 1]) {
    const flare = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.36, tLen - 0.24), greenMat);
    flare.position.set(sx * 1.24, 3.00, 0);
    flare.rotation.z = -sx * 0.22;
    tenderBatch.addMesh(flare);
  }
  const tFrontPlate = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.65, 0.10), ironMat);
  tFrontPlate.position.set(0, 2.95, -tLen * 0.45);
  tenderBatch.addMesh(tFrontPlate);

  for (const bx of [-0.88, 0.88]) {
    const buf = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.32, 12), steelMat);
    buf.rotation.x = Math.PI / 2;
    buf.position.set(bx, 1.0, tLen * 0.5 + 0.28);
    tenderBatch.addMesh(buf);
  }
  tenderBatch.flushInto(tenderG, 'tender_static');

  // Dynamic 3D coal bunker pile (scales height with coalPct!)
  const coalPileGeo = new THREE.DodecahedronGeometry(1.12, 1);
  const coalPileMesh = new THREE.Mesh(coalPileGeo, coalMat);
  coalPileMesh.scale.set(0.96, 0.48, 2.05);
  coalPileMesh.position.set(0, 3.02, -0.05);
  tenderG.add(coalPileMesh);

  for (const tz of [-1.95, 0, 1.95]) {
    tenderAxleSlots.push({ vehicleIdx: 0, localY: 0.54, localZ: tz, wheelRadius: 0.54 });
  }
  root.add(tenderG);
  vehicles.push({ group: tenderG, frontOffsetM: 4.5, rearOffsetM: 8.4, wheelRadius: 0.54 });

  // ------------------------------------------------------------------
  // 2. Three 1936 Crimson-and-Cream Corridor Coaches + Rear Brake/Guard's Van
  // ------------------------------------------------------------------
  const coachConfigs = [
    { name: 'NO. 4201 • FIRST', len: 14.4, isBrakeVan: false },
    { name: 'NO. 4202 • THIRD', len: 14.4, isBrakeVan: false },
    { name: 'NO. 4203 • DINING', len: 14.4, isBrakeVan: false },
    { name: 'GUARD VAN • 1936', len: 11.2, isBrakeVan: true },
  ];

  let cursor = 10.2;
  for (let ci = 0; ci < coachConfigs.length; ci++) {
    const cfg = coachConfigs[ci];
    const vIdx = ci + 1;
    const cg = new THREE.Group();
    const batch = new StaticMeshBatcher();
    const len = cfg.len;

    const chas = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.38, len), ironMat);
    chas.position.set(0, 1.06, 0);
    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.74, 1.18, len - 0.1), crimsonMat);
    lower.position.set(0, 1.84, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.70, 0.96, len - 0.12), creamMat);
    upper.position.set(0, 2.90, 0);
    const rGeo = new THREE.CylinderGeometry(1.96, 1.96, len + 0.2, 16, 1, false, -0.78, 1.56);
    rGeo.rotateZ(Math.PI / 2);
    rGeo.rotateY(Math.PI / 2);
    const roof = new THREE.Mesh(rGeo, roofMat);
    roof.position.set(0, 1.96, 0);
    batch.addMesh(chas);
    batch.addMesh(lower);
    batch.addMesh(upper);
    batch.addMesh(roof);

    for (let vz = -len * 0.36; vz <= len * 0.36; vz += 2.8) {
      const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.20, 8), ironMat);
      vent.position.set(0, 3.96, vz);
      batch.addMesh(vent);
    }
    for (const endZ of [-len * 0.5 - 0.2, len * 0.5 + 0.2]) {
      const vest = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.2, 0.45), ironMat);
      vest.position.set(0, 2.34, endZ);
      batch.addMesh(vest);
    }

    const plateMat = new THREE.MeshBasicMaterial({ map: makeCoachNumberTex(cfg.name) });
    for (const sx of [-1, 1]) {
      const winCount = cfg.isBrakeVan ? 3 : 7;
      for (let wi = 0; wi < winCount; wi++) {
        const wz = -len * 0.38 + (wi / Math.max(1, winCount - 1)) * (len * 0.76);
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.64, 1.18), windowMat);
        win.position.set(sx * 1.36, 2.94, wz);
        batch.addMesh(win);
      }
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.32), plateMat);
      plate.position.set(sx * 1.385, 2.15, 0);
      plate.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      batch.addMesh(plate);
    }

    const bogieSpan = len * 0.32;
    for (const bz of [-bogieSpan, bogieSpan]) {
      const bf = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.28, 2.4), ironMat);
      bf.position.set(0, 0.66, bz);
      batch.addMesh(bf);
      for (const az of [-0.88, 0.88]) {
        coachAxleSlots.push({ vehicleIdx: vIdx, localY: 0.46, localZ: bz + az, wheelRadius: 0.46 });
      }
    }

    batch.flushInto(cg, `coach_${ci}`);

    if (cfg.isBrakeVan) {
      const tl = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
      tl.position.set(0, 1.65, len * 0.5 + 0.14);
      cg.add(tl);
    }

    root.add(cg);
    const frontOff = cursor + len * 0.18;
    const rearOff = cursor + len * 0.82;
    vehicles.push({ group: cg, frontOffsetM: frontOff, rearOffsetM: rearOff, wheelRadius: 0.46 });
    cursor += len + 0.9;
  }

  // 4 world-space InstancedMeshes for all 19 consist axles (frustumCulled = false!)
  const tenderAxleGeos = buildAxleSetGeometries(0.54, 1.62, 'tender_axle');
  const coachAxleGeos = buildAxleSetGeometries(0.46, 1.62, 'coach_axle');

  const tAxleInst = new THREE.InstancedMesh(tenderAxleGeos.axleGeo, ironMat, tenderAxleSlots.length);
  const tWheelInst = new THREE.InstancedMesh(tenderAxleGeos.wheelsGeo, steelMat, tenderAxleSlots.length);
  const cAxleInst = new THREE.InstancedMesh(coachAxleGeos.axleGeo, ironMat, coachAxleSlots.length);
  const cWheelInst = new THREE.InstancedMesh(coachAxleGeos.wheelsGeo, steelMat, coachAxleSlots.length);
  tAxleInst.frustumCulled = false;
  tWheelInst.frustumCulled = false;
  cAxleInst.frustumCulled = false;
  cWheelInst.frustumCulled = false;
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
      qSpin.setFromAxisAngle(xAxis, wheelTravelM / slot.wheelRadius);
      qFinal.multiplyQuaternions(vg.quaternion, qSpin);
      tmpMat.compose(tmpPos, qFinal, tmpScale);
      axleInst.setMatrixAt(i, tmpMat);
      wheelInst.setMatrixAt(i, tmpMat);
    }
    axleInst.instanceMatrix.needsUpdate = true;
    wheelInst.instanceMatrix.needsUpdate = true;
  }

  function update(locoS: number, wheelTravelM: number, coalPct: number, route: RouteData): void {
    const cFrac = Math.max(0.15, Math.min(1, coalPct / 100));
    coalPileMesh.scale.y = 0.18 + cFrac * 0.36;
    coalPileMesh.position.y = 2.74 + cFrac * 0.34;

    const total = route.totalLength;
    for (const v of vehicles) {
      const sf = wrapMod(locoS - v.frontOffsetM, total);
      const sr = wrapMod(locoS - v.rearOffsetM, total);
      const pf = route.sampleAtS(sf);
      const pr = route.sampleAtS(sr);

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

  return {
    group: root,
    coalPileMesh,
    update,
    setNightAndSnow,
    getPassengerWindowObject: () => vehicles[1].group,
  };
}
