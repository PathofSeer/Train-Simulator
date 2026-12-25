import * as THREE from 'three';
import { LOCH_WATER_Y, SEA_WATER_Y, type RouteData } from './routeData';
import { sampleTerrainHeight } from './terrainMath';
import { SeededRNG } from './noise';
import type { QualityPreset } from '../config/quality';
import { mergeNormalizedGeometries } from './geometryMerge';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Biome-aware instanced vegetation & trackside line furniture:
 *  - 3 tree species (Spruce, Scots Pine, Silver Birch), each merged into 1 trunk + 1 crown InstancedMesh
 *  - Upper crown brightening baked as Float32 linear vertex-color multipliers (> 1.0 supported)
 *  - Base-anchored GPU wind sway rescaled so crown tips match original Phase 5 amplitude
 *  - Granite moor boulders, telegraph poles & batched sagging catenary wires
 */
export interface VegetationSystem {
  group: THREE.Group;
  update(cameraPos: THREE.Vector3): void;
  setSeasonAndWeather(foliageTint: THREE.Color, snowCover: number, windStrength: number, dt: number): void;
}

export function buildVegetationAndLineFurniture(route: RouteData, quality: QualityPreset): VegetationSystem {
  const group = new THREE.Group();
  group.name = 'vegetation_and_poles';

  const rng = new SeededRNG(193642);
  const treeCountTarget = Math.min(2200, quality.treesPerChunk * 42);
  const rockCountTarget = Math.min(480, quality.rocksPerChunk * 32);

  const braeSt = route.stations.find((x) => x.id === 'braehead');
  const glenSt = route.stations.find((x) => x.id === 'glenmore_bridge');
  const legSMin = (braeSt ? braeSt.s : 1640) - 180;
  const legSMax = (glenSt ? glenSt.s : 5784) + 220;

  type TreeKind = 0 | 1 | 2; // 0: Highland Spruce, 1: Scots Pine, 2: Silver Birch
  type TreeRec = { x: number; y: number; z: number; s: number; ry: number; color: THREE.Color; kind: TreeKind };
  const trees: TreeRec[] = [];

  let attempts = 0;
  while (trees.length < treeCountTarget && attempts < treeCountTarget * 7) {
    attempts++;
    let x: number;
    let z: number;
    if (rng.next() < 0.72) {
      const smp = route.samples[Math.floor(rng.next() * route.samples.length)];
      if (smp.inTunnel) continue;
      const side = rng.next() < 0.5 ? -1 : 1;
      const dist = 16 + Math.pow(rng.next(), 1.35) * 280;
      x = smp.pos.x + smp.flatRight.x * side * dist + (rng.next() - 0.5) * 40;
      z = smp.pos.z + smp.flatRight.z * side * dist + (rng.next() - 0.5) * 40;
    } else {
      x = rng.range(-3600, 3600);
      z = rng.range(-2900, 3100);
    }

    const near = route.getNearestNonTunnel(x, z);
    if (near.sample) {
      const clear = near.sample.isStation ? 24 : near.sample.onBridge ? 36 : 13.5;
      if (near.dist < clear) continue;
    }

    const y = sampleTerrainHeight(route, x, z);
    if (y < LOCH_WATER_Y + 0.8 || y < SEA_WATER_Y + 1.4 || y > 172) continue;

    const moorDist = Math.hypot((x + 500) * 0.68, z + 2250);
    if (moorDist < 1050 && rng.next() < 0.82) continue;

    const inLeg = Boolean(near.sample && near.sample.s >= legSMin && near.sample.s <= legSMax);
    const kind: TreeKind = inLeg
      ? (rng.next() < 0.36 ? 0 : rng.next() < 0.55 ? 1 : 2)
      : 0;

    const sc = rng.range(0.85, 1.95);
    const col = new THREE.Color();
    if (y > 142) {
      col.setHSL(0.32, 0.22, rng.range(0.28, 0.42));
    } else if (kind === 1) {
      col.setHSL(0.26 + rng.range(-0.03, 0.03), rng.range(0.34, 0.48), rng.range(0.18, 0.27));
    } else if (kind === 2) {
      col.setHSL(0.21 + rng.range(-0.04, 0.04), rng.range(0.38, 0.52), rng.range(0.26, 0.38));
    } else {
      col.setHSL(0.28 + rng.range(-0.04, 0.04), rng.range(0.34, 0.50), rng.range(0.17, 0.27));
    }
    trees.push({ x, y, z, s: sc, ry: rng.range(0, Math.PI * 2), color: col, kind });
  }

  // Build base-anchored merged crown geometries with Float32 >1.0 linear multipliers
  const matOf = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

  // Shape 0: Highland Spruce
  const trunkGeo = new THREE.CylinderGeometry(0.26, 0.48, 4.8, 5);
  trunkGeo.translate(0, 2.0, 0);
  const c1 = new THREE.ConeGeometry(3.8, 7.6, 6);
  const c2 = new THREE.ConeGeometry(2.8, 6.2, 6);
  const c3 = new THREE.ConeGeometry(1.85, 4.8, 6);
  const spruceCrownGeo = mergeNormalizedGeometries([
    { geometry: c1, matrix: matOf(0, 6.0, 0), vertexColor: new THREE.Color(1.0, 1.0, 1.0) },
    { geometry: c2, matrix: matOf(0, 9.4, 0), vertexColor: new THREE.Color(1.16, 1.16, 1.16) },
    { geometry: c3, matrix: matOf(0, 12.2, 0), vertexColor: new THREE.Color(1.32, 1.32, 1.32) },
  ], 'spruce_crown');
  c1.dispose();
  c2.dispose();
  c3.dispose();

  // Shape 1: Scots Pine (tall slender trunk + wide umbrella crown)
  const pineTrunkGeo = new THREE.CylinderGeometry(0.22, 0.40, 8.6, 5);
  pineTrunkGeo.translate(0, 4.1, 0);
  const pLo = new THREE.DodecahedronGeometry(3.9, 0);
  pLo.scale(1.22, 0.42, 1.15);
  const pHi = new THREE.DodecahedronGeometry(2.8, 0);
  pHi.scale(1.18, 0.38, 1.12);
  const pineCrownGeo = mergeNormalizedGeometries([
    { geometry: pLo, matrix: matOf(0, 8.6, 0), vertexColor: new THREE.Color(1.0, 1.0, 1.0) },
    { geometry: pHi, matrix: matOf(0.9, 10.2, 0), vertexColor: new THREE.Color(1.18, 1.18, 1.18) },
  ], 'pine_crown');
  pLo.dispose();
  pHi.dispose();

  // Shape 2: Silver Birch (pale slender trunk + airy rounded cluster crown)
  const birchTrunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 6.6, 5);
  birchTrunkGeo.translate(0, 3.1, 0);
  const bLo = new THREE.IcosahedronGeometry(2.9, 0);
  bLo.scale(1.05, 0.88, 1.0);
  const bHi = new THREE.IcosahedronGeometry(2.1, 0);
  bHi.scale(1.0, 0.82, 0.96);
  const birchCrownGeo = mergeNormalizedGeometries([
    { geometry: bLo, matrix: matOf(0, 6.8, 0), vertexColor: new THREE.Color(1.0, 1.0, 1.0) },
    { geometry: bHi, matrix: matOf(0.95, 8.6, 0.7), vertexColor: new THREE.Color(1.15, 1.15, 1.15) },
  ], 'birch_crown');
  bLo.dispose();
  bHi.dispose();

  const windUniforms = {
    uWindTime: { value: 0 },
    uWindAmp: { value: 0.22 },
  };
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    flatShading: true,
    vertexColors: true,
  });
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindAmp = windUniforms.uWindAmp;
    shader.vertexShader = `uniform float uWindTime;\nuniform float uWindAmp;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      // Rescaled for base-anchored merged crowns so upper tips match original Phase 5 amplitude
      float swayH = clamp((position.y - 2.0) / 10.0, 0.0, 1.0) * 0.8;
      float phase = 0.0;
      #ifdef USE_INSTANCING
        phase = instanceMatrix[3][0] * 0.09 + instanceMatrix[3][2] * 0.07;
      #endif
      transformed.x += sin(uWindTime * 1.45 + phase) * uWindAmp * swayH;
      transformed.z += cos(uWindTime * 1.15 + phase * 1.3) * uWindAmp * 0.6 * swayH;`
    );
  };

  const TREE_SECTOR = 900;
  const treeBuckets = new Map<string, TreeRec[]>();
  for (const t of trees) {
    const k = `${Math.floor(t.x / TREE_SECTOR)},${Math.floor(t.z / TREE_SECTOR)}`;
    let arr = treeBuckets.get(k);
    if (!arr) { arr = []; treeBuckets.set(k, arr); }
    arr.push(t);
  }

  const darkBark = new THREE.Color(0x4f3520);
  const pineBark = new THREE.Color(0x6e472c);
  const birchBark = new THREE.Color(0xd2d0c7);
  const dummy = new THREE.Object3D();
  const treeSectors: Array<{ cx: number; cz: number; grp: THREE.Group }> = [];

  for (const [k, list] of treeBuckets) {
    const [sx, sz] = k.split(',').map(Number);
    const sGrp = new THREE.Group();

    const addSpecies = (
      items: TreeRec[],
      tGeo: THREE.BufferGeometry,
      crGeo: THREE.BufferGeometry,
      barkCol: THREE.Color,
      scaleMul = 1.0,
    ) => {
      if (items.length === 0) return;
      const n = items.length;
      const trunks = new THREE.InstancedMesh(tGeo, trunkMat, n);
      const crowns = new THREE.InstancedMesh(crGeo, leafMat, n);
      for (let i = 0; i < n; i++) {
        const t = items[i];
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.ry, 0);
        dummy.scale.setScalar(t.s * scaleMul);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        trunks.setColorAt(i, barkCol);
        crowns.setMatrixAt(i, dummy.matrix);
        crowns.setColorAt(i, t.color);
      }
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      sGrp.add(trunks, crowns);
    };

    addSpecies(list.filter((t) => t.kind === 0), trunkGeo, spruceCrownGeo, darkBark, 1.0);
    addSpecies(list.filter((t) => t.kind === 1), pineTrunkGeo, pineCrownGeo, pineBark, 1.0);
    addSpecies(list.filter((t) => t.kind === 2), birchTrunkGeo, birchCrownGeo, birchBark, 0.92);

    group.add(sGrp);
    treeSectors.push({ cx: (sx + 0.5) * TREE_SECTOR, cz: (sz + 0.5) * TREE_SECTOR, grp: sGrp });
  }

  // Granite boulders & moorland tors
  const bGeo = new THREE.DodecahedronGeometry(1.6, 0);
  const bMat = new THREE.MeshStandardMaterial({ color: 0x736c61, roughness: 0.94, flatShading: true });
  const boulders = new THREE.InstancedMesh(bGeo, bMat, rockCountTarget);
  let placed = 0;
  attempts = 0;
  while (placed < rockCountTarget && attempts < rockCountTarget * 6) {
    attempts++;
    const smp = route.samples[Math.floor(rng.next() * route.samples.length)];
    if (smp.inTunnel) continue;
    const side = rng.next() < 0.5 ? -1 : 1;
    const dist = 14 + rng.next() * 220;
    const x = smp.pos.x + smp.flatRight.x * side * dist;
    const z = smp.pos.z + smp.flatRight.z * side * dist;
    const near = route.getNearestNonTunnel(x, z);
    if (near.sample && near.dist < 11) continue;
    const y = sampleTerrainHeight(route, x, z);
    if (y < SEA_WATER_Y + 0.5) continue;

    dummy.position.set(x, y + 0.35, z);
    dummy.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
    const sx = rng.range(0.7, 3.2);
    dummy.scale.set(sx, sx * rng.range(0.45, 0.9), sx * rng.range(0.7, 1.3));
    dummy.updateMatrix();
    boulders.setMatrixAt(placed++, dummy.matrix);
  }
  boulders.count = placed;
  boulders.instanceMatrix.needsUpdate = true;
  boulders.frustumCulled = false;
  group.add(boulders);

  // Telegraph poles & twin sagging catenary wires
  const poleStep = 68;
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.15, 6.2, 6);
  const barGeo = new THREE.BoxGeometry(1.75, 0.12, 0.12);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.92 });
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x221d18, side: THREE.DoubleSide });
  const poleNodes: Array<{ pos: THREE.Vector3; right: THREE.Vector3 } | null> = [];
  const basisMat = new THREE.Matrix4();

  const poleCountMax = Math.ceil(route.totalLength / poleStep) + 2;
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleCountMax);
  const barInst = new THREE.InstancedMesh(barGeo, poleMat, poleCountMax);
  let pCount = 0;

  for (let s = 40; s < route.totalLength - 40; s += poleStep) {
    const sp = route.sampleAtS(s);
    if (sp.inTunnel || sp.onBridge || sp.bridgeDepth > 0.3 || sp.isStation) {
      poleNodes.push(null);
      continue;
    }
    const px = sp.pos.x + sp.flatRight.x * 4.9;
    const pz = sp.pos.z + sp.flatRight.z * 4.9;
    const py = sampleTerrainHeight(route, px, pz);

    basisMat.makeBasis(sp.flatRight, WORLD_UP, sp.tan.clone().negate());
    dummy.quaternion.setFromRotationMatrix(basisMat);
    dummy.scale.set(1, 1, 1);

    dummy.position.set(px, py + 2.8, pz);
    dummy.updateMatrix();
    poleInst.setMatrixAt(pCount, dummy.matrix);

    dummy.position.set(px, py + 5.55, pz);
    dummy.updateMatrix();
    barInst.setMatrixAt(pCount, dummy.matrix);

    poleNodes.push({
      pos: new THREE.Vector3(px, py + 5.62, pz),
      right: sp.flatRight.clone(),
    });
    pCount++;
  }
  poleInst.count = pCount;
  barInst.count = pCount;
  poleInst.instanceMatrix.needsUpdate = true;
  barInst.instanceMatrix.needsUpdate = true;
  poleInst.frustumCulled = false;
  barInst.frustumCulled = false;
  group.add(poleInst, barInst);

  const wireVerts: number[] = [];
  const wireIdx: number[] = [];
  const halfH = 0.032;
  const segs = 10;
  for (let i = 0; i < poleNodes.length - 1; i++) {
    const a = poleNodes[i];
    const b = poleNodes[i + 1];
    if (!a || !b || a.pos.distanceTo(b.pos) > 95) continue;
    for (const off of [-0.68, 0.68]) {
      const ax = a.pos.x + a.right.x * off;
      const az = a.pos.z + a.right.z * off;
      const bx = b.pos.x + b.right.x * off;
      const bz = b.pos.z + b.right.z * off;
      const base = wireVerts.length / 3;
      for (let k = 0; k <= segs; k++) {
        const t = k / segs;
        const x = ax + (bx - ax) * t;
        const y = a.pos.y + (b.pos.y - a.pos.y) * t - Math.sin(t * Math.PI) * 0.95;
        const z = az + (bz - az) * t;
        wireVerts.push(x, y - halfH, z, x, y + halfH, z);
        if (k > 0) {
          const p = base + (k - 1) * 2;
          const c = base + k * 2;
          wireIdx.push(p, p + 1, c + 1, p, c + 1, c);
        }
      }
    }
  }
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
  wGeo.setIndex(wireIdx);
  const wireMesh = new THREE.Mesh(wGeo, wireMat);
  wireMesh.frustumCulled = false;
  group.add(wireMesh);

  const TREE_DRAW_DIST = 1850;
  const snowTint = new THREE.Color(0xeef5fc);
  return {
    group,
    update(cameraPos: THREE.Vector3) {
      for (let i = 0; i < treeSectors.length; i++) {
        const sec = treeSectors[i];
        sec.grp.visible = Math.hypot(sec.cx - cameraPos.x, sec.cz - cameraPos.z) < TREE_DRAW_DIST;
      }
    },
    setSeasonAndWeather(foliageTint: THREE.Color, snowCover: number, windStrength: number, dt: number) {
      windUniforms.uWindTime.value += dt * (0.75 + windStrength * 0.65);
      windUniforms.uWindAmp.value = 0.08 + windStrength * 0.24;
      leafMat.color.copy(foliageTint).lerp(snowTint, snowCover * 0.42);
      leafMat.emissive.setHex(0xcbd8e6).multiplyScalar(snowCover * 0.14);
    },
  };
}
