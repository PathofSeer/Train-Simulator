import * as THREE from 'three';
import type { RouteData, RouteSample } from './routeData';
import type { WorldTextures } from './textures';
import { SeededRNG } from './noise';

export const STANDARD_GAUGE = 1.435;
export const HALF_GAUGE = STANDARD_GAUGE * 0.5;

function buildRibbonFromSamples(
  samples: RouteSample[],
  crossSection: Array<[number, number, number]>, // [offsetRight, offsetUp, u]
  closed: boolean,
  skipFn?: (s: RouteSample) => boolean
): THREE.BufferGeometry {
  const nSec = crossSection.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const total = closed ? samples.length + 1 : samples.length;
  let vAcc = 0;
  let prevValid = false;
  let prevPos = samples[0].pos;

  for (let i = 0; i < total; i++) {
    const smp = samples[i % samples.length];
    const valid = skipFn ? !skipFn(smp) : true;
    const dist = i === 0 ? 0 : smp.pos.distanceTo(prevPos);
    vAcc += dist;
    prevPos = smp.pos;

    const baseV = positions.length / 3;
    for (let k = 0; k < nSec; k++) {
      const [cx, cy, cu] = crossSection[k];
      positions.push(
        smp.pos.x + smp.right.x * cx + smp.up.x * cy,
        smp.pos.y + smp.right.y * cx + smp.up.y * cy,
        smp.pos.z + smp.right.z * cx + smp.up.z * cy
      );
      uvs.push(cu, vAcc * 0.08);
    }

    if (i > 0 && valid && prevValid) {
      const prevBase = baseV - nSec;
      for (let k = 0; k < nSec - 1; k++) {
        const a = prevBase + k;
        const b = prevBase + k + 1;
        const c = baseV + k + 1;
        const d = baseV + k;
        indices.push(a, b, c, a, c, d);
      }
    }
    prevValid = valid;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildOffsetTrack(
  route: RouteData,
  sCenter: number,
  length: number,
  side: -1 | 1,
  maxOffset: number,
  railMat: THREE.Material,
  ballastMat: THREE.Material,
  sleeperMat: THREE.Material,
  parent: THREE.Group
): void {
  const step = 4.0;
  const count = Math.floor(length / step);
  const startS = sCenter - length * 0.5;
  const subSamples: RouteSample[] = [];

  // Smooth S-curve turnout entry/exit over 28 m at each end -> parallel siding!
  for (let i = 0; i <= count; i++) {
    const u = i / count;
    const distFromStart = u * length;
    const distFromEnd = (1 - u) * length;
    const rampLen = 28;
    const tIn = Math.min(1, distFromStart / rampLen);
    const tOut = Math.min(1, distFromEnd / rampLen);
    const sIn = tIn * tIn * (3 - 2 * tIn);
    const sOut = tOut * tOut * (3 - 2 * tOut);
    const off = side * maxOffset * Math.min(sIn, sOut);

    const base = route.sampleAtS(startS + distFromStart);
    const pos = base.pos.clone().addScaledVector(base.flatRight, off);
    subSamples.push({
      ...base,
      pos,
      right: base.flatRight.clone(),
      up: new THREE.Vector3().crossVectors(base.flatRight, base.tan).normalize(),
    });
  }

  // Ballast shoulder under siding
  const bGeo = buildRibbonFromSamples(subSamples, [
    [-2.5, -1.25, 0],
    [-1.55, -0.14, 0.25],
    [1.55, -0.14, 0.75],
    [2.5, -1.25, 1],
  ], false);
  parent.add(new THREE.Mesh(bGeo, ballastMat));

  // Twin steel rails along siding
  for (const rs of [-1, 1]) {
    const rx = rs * HALF_GAUGE;
    const rGeo = buildRibbonFromSamples(subSamples, [
      [rx - 0.065, -0.12, 0],
      [rx - 0.045, -0.02, 0.3],
      [rx - 0.04, 0.0, 0.45],
      [rx + 0.04, 0.0, 0.55],
      [rx + 0.045, -0.02, 0.7],
      [rx + 0.065, -0.12, 1],
    ], false);
    parent.add(new THREE.Mesh(rGeo, railMat));
  }

  // Instanced sleepers on siding
  const slCount = Math.floor(length / 0.95);
  const slGeo = new THREE.BoxGeometry(2.38, 0.13, 0.24);
  const sleepers = new THREE.InstancedMesh(slGeo, sleeperMat, slCount);
  const dummy = new THREE.Object3D();
  const mat = new THREE.Matrix4();
  for (let i = 0; i < slCount; i++) {
    const f = (i / Math.max(1, slCount - 1)) * (subSamples.length - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(subSamples.length - 1, i0 + 1);
    const t = f - i0;
    const p = new THREE.Vector3().lerpVectors(subSamples[i0].pos, subSamples[i1].pos, t);
    const s = subSamples[i0];
    dummy.position.copy(p).addScaledVector(s.up, -0.15);
    mat.makeBasis(s.right, s.up, s.tan.clone().negate());
    dummy.quaternion.setFromRotationMatrix(mat);
    dummy.updateMatrix();
    sleepers.setMatrixAt(i, dummy.matrix);
  }
  sleepers.instanceMatrix.needsUpdate = true;
  parent.add(sleepers);

  // Switch point lever box at each turnout throat
  const leverMat = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.55, metalness: 0.7 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xa62a1d, roughness: 0.45 });
  for (const idx of [6, subSamples.length - 7]) {
    const sp = subSamples[idx];
    const g = new THREE.Group();
    g.position.copy(sp.pos).addScaledVector(sp.flatRight, side * 1.95);
    mat.makeBasis(sp.flatRight, new THREE.Vector3(0, 1, 0), sp.tan.clone().negate());
    g.quaternion.setFromRotationMatrix(mat);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.45), leverMat);
    box.position.y = 0.08;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6), leverMat);
    pole.position.set(0, 0.65, 0);
    pole.rotation.z = side * 0.24;
    const weight = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), redMat);
    weight.position.set(-side * 0.14, 1.12, 0);
    g.add(box, pole, weight);
    parent.add(g);
  }

  // Timber & steel stub-siding buffer stop visual near middle-side spur
  const spurBase = subSamples[Math.floor(subSamples.length * 0.5)];
  const spurG = new THREE.Group();
  spurG.position.copy(spurBase.pos).addScaledVector(spurBase.flatRight, side * 4.2);
  mat.makeBasis(spurBase.flatRight, new THREE.Vector3(0, 1, 0), spurBase.tan.clone().negate());
  spurG.quaternion.setFromRotationMatrix(mat);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.36, 0.28), redMat);
  beam.position.set(0, 0.85, 0);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.05, 0.18), leverMat);
  legL.position.set(-0.75, 0.35, 0.12);
  const legR = legL.clone();
  legR.position.x = 0.75;
  spurG.add(beam, legL, legR);
  parent.add(spurG);
}

export interface TrackSystem {
  group: THREE.Group;
  update(cameraPos: THREE.Vector3): void;
  setSnowCover(amount: number): void;
}

export function buildTrackSystem(route: RouteData, textures: WorldTextures): TrackSystem {
  const group = new THREE.Group();
  group.name = 'railway_permanent_way';

  const ballastMat = new THREE.MeshStandardMaterial({
    map: textures.ballast.map,
    normalMap: textures.ballast.normalMap,
    roughnessMap: textures.ballast.roughnessMap,
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.02,
    normalScale: new THREE.Vector2(1.1, 1.1),
  });

  const railMat = new THREE.MeshStandardMaterial({
    color: 0xb0b8c0,
    roughness: 0.25,
    metalness: 0.92,
  });

  const sleeperMat = new THREE.MeshStandardMaterial({
    map: textures.sleeper.map,
    normalMap: textures.sleeper.normalMap,
    roughnessMap: textures.sleeper.roughnessMap,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.04,
  });

  // Mainline deeply-skirted embankment ballast ribbon (eliminates floating gaps anywhere!)
  // Skips bridge decks slightly differently so stone masonry viaduct deck shows cleanly beneath rails
  const ballastCross: Array<[number, number, number]> = [
    [-4.8, -2.4, 0.0],
    [-2.85, -0.56, 0.22],
    [-1.65, -0.14, 0.36],
    [1.65, -0.14, 0.64],
    [2.85, -0.56, 0.78],
    [4.8, -2.4, 1.0],
  ];
  const ballastGeo = buildRibbonFromSamples(route.samples, ballastCross, true, (s) => s.onBridge);
  group.add(new THREE.Mesh(ballastGeo, ballastMat));

  // Shallow ballast bed across stone viaducts (sits flush inside stone parapets)
  const bridgeBallastCross: Array<[number, number, number]> = [
    [-2.35, -0.52, 0.0],
    [-1.65, -0.14, 0.25],
    [1.65, -0.14, 0.75],
    [2.35, -0.52, 1.0],
  ];
  const bridgeBallastGeo = buildRibbonFromSamples(route.samples, bridgeBallastCross, true, (s) => !s.onBridge);
  group.add(new THREE.Mesh(bridgeBallastGeo, ballastMat));

  // Continuous twin steel I-profile rails across entire 20.5 km loop with banking
  for (const side of [-1, 1]) {
    const rx = side * HALF_GAUGE;
    const railCross: Array<[number, number, number]> = [
      [rx - 0.072, -0.125, 0],
      [rx - 0.048, -0.02, 0.3],
      [rx - 0.042, 0.0, 0.45],
      [rx + 0.042, 0.0, 0.55],
      [rx + 0.048, -0.02, 0.7],
      [rx + 0.072, -0.125, 1],
    ];
    const railGeo = buildRibbonFromSamples(route.samples, railCross, true);
    group.add(new THREE.Mesh(railGeo, railMat));
  }

  // Spatially bucketed creosoted wooden sleepers (600 m sectors) -> 15x fewer rendered tris!
  const SECTOR = 600;
  const sleeperSpacing = 1.15;
  const sleeperCount = Math.floor(route.totalLength / sleeperSpacing);
  const slGeo = new THREE.BoxGeometry(2.48, 0.13, 0.25);

  const buckets = new Map<string, Array<{ mat: THREE.Matrix4; col: THREE.Color; x: number; z: number }>>();
  const dummy = new THREE.Object3D();
  const basisMat = new THREE.Matrix4();
  const rng = new SeededRNG(193601);

  for (let i = 0; i < sleeperCount; i++) {
    const s = (i / sleeperCount) * route.totalLength;
    const smp = route.sampleAtS(s);
    dummy.position.copy(smp.pos).addScaledVector(smp.up, -0.155);
    basisMat.makeBasis(smp.right, smp.up, smp.tan.clone().negate());
    dummy.quaternion.setFromRotationMatrix(basisMat);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();

    const shade = 0.82 + rng.next() * 0.32;
    const col = new THREE.Color(shade, shade * 0.96, shade * 0.90);
    const key = `${Math.floor(smp.pos.x / SECTOR)},${Math.floor(smp.pos.z / SECTOR)}`;
    let arr = buckets.get(key);
    if (!arr) { arr = []; buckets.set(key, arr); }
    arr.push({ mat: dummy.matrix.clone(), col, x: smp.pos.x, z: smp.pos.z });
  }

  const sleeperSectors: Array<{ cx: number; cz: number; mesh: THREE.InstancedMesh }> = [];
  for (const [key, items] of buckets) {
    const [sx, sz] = key.split(',').map(Number);
    const inst = new THREE.InstancedMesh(slGeo, sleeperMat, items.length);
    for (let i = 0; i < items.length; i++) {
      inst.setMatrixAt(i, items[i].mat);
      inst.setColorAt(i, items[i].col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
    sleeperSectors.push({ cx: (sx + 0.5) * SECTOR, cz: (sz + 0.5) * SECTOR, mesh: inst });
  }

  // Station passing loops / sidings & points (skip halts/water stops with no siding)
  for (const st of route.stations) {
    if (st.sidingLen > 10) {
      buildOffsetTrack(route, st.s, st.sidingLen, st.sidingSide, 4.15, railMat, ballastMat, sleeperMat, group);
    }
  }

  const SLEEPER_DRAW_DIST = 980;
  const baseWhite = new THREE.Color(0xffffff);
  const frostTint = new THREE.Color(0xe6eff7);
  const frostEmissive = new THREE.Color(0x000000);
  const snowGlow = new THREE.Color(0xcddae6);
  return {
    group,
    update(cameraPos: THREE.Vector3) {
      for (let i = 0; i < sleeperSectors.length; i++) {
        const sec = sleeperSectors[i];
        sec.mesh.visible = Math.hypot(sec.cx - cameraPos.x, sec.cz - cameraPos.z) < SLEEPER_DRAW_DIST;
      }
    },
    setSnowCover(amount: number) {
      const a = Math.max(0, Math.min(1, amount));
      ballastMat.color.copy(baseWhite).lerp(frostTint, a * 0.65);
      sleeperMat.color.copy(baseWhite).lerp(frostTint, a * 0.55);
      ballastMat.emissive.copy(frostEmissive).lerp(snowGlow, a * 0.42);
      sleeperMat.emissive.copy(frostEmissive).lerp(snowGlow, a * 0.40);
    },
  };
}
