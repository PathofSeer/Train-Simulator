import * as THREE from 'three';
import type { RouteData, RouteSample } from './routeData';
import { collectWorldTextures, type WorldTextures } from './textures';
import { SeededRNG } from './noise';
import { StaticMeshBatcher, disposeObject3D } from './geometryMerge';

export const STANDARD_GAUGE = 1.435;
export const HALF_GAUGE = STANDARD_GAUGE * 0.5;

/** Polished steel running railhead vs. weathered rusty rail web/foot (zero extra draw calls). */
export const RAIL_HEAD_COLOR_HEX = 0xd8e0e8;
export const RAIL_WEB_COLOR_HEX = 0x5c4338;

export function buildRailCrossSection(centerX: number, halfFoot: number): Array<[number, number, number]> {
  return [
    [centerX - halfFoot, -0.125, 0],
    [centerX - 0.048, -0.02, 0.3],
    [centerX - 0.042, 0.0, 0.45],
    [centerX + 0.042, 0.0, 0.55],
    [centerX + 0.048, -0.02, 0.7],
    [centerX + halfFoot, -0.125, 1],
  ];
}

export function buildRailCrossSectionColors(): Array<[number, number, number]> {
  const head = new THREE.Color(RAIL_HEAD_COLOR_HEX);
  const web = new THREE.Color(RAIL_WEB_COLOR_HEX);
  return [
    [web.r, web.g, web.b],   // left foot
    [web.r, web.g, web.b],   // left web top
    [head.r, head.g, head.b], // left head top
    [head.r, head.g, head.b], // right head top
    [web.r, web.g, web.b],   // right web top
    [web.r, web.g, web.b],   // right foot
  ];
}

export function computeTrackSurfaceState(snowCover: number, railWetness: number): {
  railRoughness: number;
  ballastRoughness: number;
  sleeperRoughness: number;
} {
  const w = Math.max(0, Math.min(1, railWetness));
  void snowCover;
  return {
    railRoughness: 0.24 - w * 0.16,
    ballastRoughness: 0.96 - w * 0.40,
    sleeperRoughness: 0.92 - w * 0.40,
  };
}

function buildRibbonFromSamples(
  samples: RouteSample[],
  crossSection: Array<[number, number, number]>, // [offsetRight, offsetUp, u]
  closed: boolean,
  skipFn?: (s: RouteSample) => boolean,
  crossSectionColors?: Array<[number, number, number]>
): THREE.BufferGeometry {
  const nSec = crossSection.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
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
      if (crossSectionColors) {
        const [cr, cg, cb] = crossSectionColors[k];
        colors.push(cr, cg, cb);
      }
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
  if (crossSectionColors) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface TrackSectorBucket {
  cx: number;
  cz: number;
  objects: THREE.Object3D[];
}

function buildChunkedRibbon(
  samples: RouteSample[],
  crossSection: Array<[number, number, number]>,
  closed: boolean,
  sectorSize: number,
  skipFn?: (s: RouteSample) => boolean,
  crossSectionColors?: Array<[number, number, number]>
): Map<string, THREE.BufferGeometry> {
  const fullGeo = buildRibbonFromSamples(samples, crossSection, closed, skipFn, crossSectionColors);
  const fullPos = fullGeo.attributes.position as THREE.BufferAttribute;
  const fullNorm = fullGeo.attributes.normal as THREE.BufferAttribute;
  const fullUv = fullGeo.attributes.uv as THREE.BufferAttribute;
  const fullColor = fullGeo.attributes.color as THREE.BufferAttribute | undefined;
  const fullIdx = fullGeo.index!;
  const nSec = crossSection.length;
  const segTris = (nSec - 1) * 2;
  const segIndices = segTris * 3;

  // Map each consecutive sample pair (i -> i+1, including wrap len-1 -> 0) to its sector
  const buckets = new Map<string, {
    positions: number[];
    normals: number[];
    uvs: number[];
    colors: number[];
    indices: number[];
    remap: Map<number, number>;
  }>();

  const totalIdx = fullIdx.count;
  const totalRingCount = closed ? samples.length + 1 : samples.length;
  let ringIdx = 0;

  // Walk the exact same ring pairs that buildRibbonFromSamples emitted
  let prevValid = false;
  for (let i = 0; i < totalRingCount; i++) {
    const smp = samples[i % samples.length];
    const valid = skipFn ? !skipFn(smp) : true;
    if (i > 0 && valid && prevValid) {
      const aSmp = samples[(i - 1) % samples.length];
      const mx = (aSmp.pos.x + smp.pos.x) * 0.5;
      const mz = (aSmp.pos.z + smp.pos.z) * 0.5;
      const key = `${Math.floor(mx / sectorSize)},${Math.floor(mz / sectorSize)}`;
      let b = buckets.get(key);
      if (!b) {
        b = { positions: [], normals: [], uvs: [], colors: [], indices: [], remap: new Map() };
        buckets.set(key, b);
      }
      const start = ringIdx * segIndices;
      if (start + segIndices <= totalIdx) {
        for (let k = start; k < start + segIndices; k++) {
          const origV = fullIdx.getX(k);
          let localV = b.remap.get(origV);
          if (localV === undefined) {
            localV = b.positions.length / 3;
            b.remap.set(origV, localV);
            b.positions.push(fullPos.getX(origV), fullPos.getY(origV), fullPos.getZ(origV));
            b.normals.push(fullNorm.getX(origV), fullNorm.getY(origV), fullNorm.getZ(origV));
            b.uvs.push(fullUv.getX(origV), fullUv.getY(origV));
            if (fullColor) {
              b.colors.push(fullColor.getX(origV), fullColor.getY(origV), fullColor.getZ(origV));
            }
          }
          b.indices.push(localV);
        }
      }
      ringIdx++;
    }
    prevValid = valid;
  }

  fullGeo.dispose();

  const out = new Map<string, THREE.BufferGeometry>();
  for (const [key, b] of buckets) {
    if (b.indices.length === 0) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
    if (fullColor) {
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
    }
    geo.setIndex(b.indices);
    geo.computeBoundingSphere();
    out.set(key, geo);
  }
  return out;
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
  leverMat: THREE.Material,
  redMat: THREE.Material,
  parent: THREE.Group
): void {
  const step = 4.0;
  const count = Math.floor(length / step);
  const startS = sCenter - length * 0.5;
  const subSamples: RouteSample[] = [];
  const batcher = new StaticMeshBatcher();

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
  const sidingBallast = new THREE.Mesh(bGeo, ballastMat);
  sidingBallast.receiveShadow = true;
  parent.add(sidingBallast);

  // Twin steel rails along siding merged into 1 draw call (matching vertex colors!)
  const railColors = buildRailCrossSectionColors();
  for (const rs of [-1, 1]) {
    const rx = rs * HALF_GAUGE;
    const rGeo = buildRibbonFromSamples(
      subSamples,
      buildRailCrossSection(rx, 0.065),
      false,
      undefined,
      railColors
    );
    batcher.add(rGeo, railMat);
    rGeo.dispose();
  }

  // Instanced sleepers on siding
  const slCount = Math.floor(length / 0.95);
  const slGeo = new THREE.BoxGeometry(2.38, 0.13, 0.24);
  const sleepers = new THREE.InstancedMesh(slGeo, sleeperMat, slCount);
  sleepers.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const mat = new THREE.Matrix4();
  const negTan = new THREE.Vector3();
  const upY = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < slCount; i++) {
    const f = (i / Math.max(1, slCount - 1)) * (subSamples.length - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(subSamples.length - 1, i0 + 1);
    const t = f - i0;
    const p = new THREE.Vector3().lerpVectors(subSamples[i0].pos, subSamples[i1].pos, t);
    const s = subSamples[i0];
    dummy.position.copy(p).addScaledVector(s.up, -0.15);
    negTan.copy(s.tan).negate();
    mat.makeBasis(s.right, s.up, negTan);
    dummy.quaternion.setFromRotationMatrix(mat);
    dummy.updateMatrix();
    sleepers.setMatrixAt(i, dummy.matrix);
  }
  sleepers.instanceMatrix.needsUpdate = true;
  sleepers.computeBoundingSphere();
  parent.add(sleepers);

  // Switch point lever box at each turnout throat
  const propGroup = new THREE.Group();
  for (const idx of [6, subSamples.length - 7]) {
    const sp = subSamples[idx];
    const g = new THREE.Group();
    g.position.copy(sp.pos).addScaledVector(sp.flatRight, side * 1.95);
    negTan.copy(sp.tan).negate();
    mat.makeBasis(sp.flatRight, upY, negTan);
    g.quaternion.setFromRotationMatrix(mat);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.45), leverMat);
    box.position.y = 0.08;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6), leverMat);
    pole.position.set(0, 0.65, 0);
    pole.rotation.z = side * 0.24;
    const weight = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), redMat);
    weight.position.set(-side * 0.14, 1.12, 0);
    g.add(box, pole, weight);
    propGroup.add(g);
  }

  // Timber & steel stub-siding buffer stop visual near middle-side spur
  const spurBase = subSamples[Math.floor(subSamples.length * 0.5)];
  const spurG = new THREE.Group();
  spurG.position.copy(spurBase.pos).addScaledVector(spurBase.flatRight, side * 4.2);
  negTan.copy(spurBase.tan).negate();
  mat.makeBasis(spurBase.flatRight, upY, negTan);
  spurG.quaternion.setFromRotationMatrix(mat);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.36, 0.28), redMat);
  beam.position.set(0, 0.85, 0);
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.05, 0.18), leverMat);
  legL.position.set(-0.75, 0.35, 0.12);
  const legR = legL.clone();
  legR.position.x = 0.75;
  spurG.add(beam, legL, legR);
  propGroup.add(spurG);

  propGroup.updateMatrixWorld(true);
  propGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      batcher.add(obj.geometry, obj.material as THREE.Material, obj.matrixWorld.clone());
    }
  });
  batcher.flushInto(parent, 'siding_static');
  propGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.geometry.dispose();
  });
}

export interface TrackSystem {
  group: THREE.Group;
  update(cameraPos: THREE.Vector3): void;
  setSnowCover(amount: number): void;
  setRailWetness(wet: number): void;
  dispose(): void;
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
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.24,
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

  const leverMat = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.55, metalness: 0.7 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xa62a1d, roughness: 0.45 });

  // Spatially bucketed permanent way (600 m sectors) -> culls ~90% of off-range ballast, rails & sleepers!
  const SECTOR = 600;
  const sectorMap = new Map<string, TrackSectorBucket>();
  const ensureSector = (key: string): TrackSectorBucket => {
    let sec = sectorMap.get(key);
    if (!sec) {
      const [sx, sz] = key.split(',').map(Number);
      sec = { cx: (sx + 0.5) * SECTOR, cz: (sz + 0.5) * SECTOR, objects: [] };
      sectorMap.set(key, sec);
    }
    return sec;
  };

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
  for (const [key, geo] of buildChunkedRibbon(route.samples, ballastCross, true, SECTOR, (s) => s.onBridge)) {
    const m = new THREE.Mesh(geo, ballastMat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
    ensureSector(key).objects.push(m);
  }

  // Shallow ballast bed across stone viaducts (sits flush inside stone parapets)
  const bridgeBallastCross: Array<[number, number, number]> = [
    [-2.35, -0.52, 0.0],
    [-1.65, -0.14, 0.25],
    [1.65, -0.14, 0.75],
    [2.35, -0.52, 1.0],
  ];
  for (const [key, geo] of buildChunkedRibbon(route.samples, bridgeBallastCross, true, SECTOR, (s) => !s.onBridge)) {
    const m = new THREE.Mesh(geo, ballastMat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
    ensureSector(key).objects.push(m);
  }

  // Continuous twin steel I-profile rails across entire 20.5 km loop merged per 600 m sector (1 DC/sector)
  // Vertex colors differentiate gleaming railhead (#d8e0e8) vs. weathered rusty web/foot (#5c4338)
  // Plus inner steel check rails strictly across stone viaducts (merged into same railBatches -> 0 extra DC!)
  const railBatches = new Map<string, StaticMeshBatcher>();
  const railColors = buildRailCrossSectionColors();
  for (const side of [-1, 1]) {
    const rx = side * HALF_GAUGE;
    const railCross = buildRailCrossSection(rx, 0.072);
    for (const [key, geo] of buildChunkedRibbon(route.samples, railCross, true, SECTOR, undefined, railColors)) {
      let b = railBatches.get(key);
      if (!b) {
        b = new StaticMeshBatcher();
        railBatches.set(key, b);
      }
      b.add(geo, railMat);
      geo.dispose();
    }
    const checkX = side * (HALF_GAUGE - 0.145);
    const checkCross = buildRailCrossSection(checkX, 0.052);
    for (const [key, geo] of buildChunkedRibbon(route.samples, checkCross, true, SECTOR, (s) => !s.onBridge, railColors)) {
      let b = railBatches.get(key);
      if (!b) {
        b = new StaticMeshBatcher();
        railBatches.set(key, b);
      }
      b.add(geo, railMat);
      geo.dispose();
    }
  }
  for (const [key, batcher] of railBatches) {
    const railHolder = new THREE.Group();
    batcher.flushInto(railHolder, `rails_${key}`);
    for (const child of [...railHolder.children]) {
      child.matrixAutoUpdate = false;
      child.updateMatrix();
      group.add(child);
      ensureSector(key).objects.push(child);
    }
  }

  // Spatially bucketed creosoted wooden sleepers (600 m sectors) -> 15x fewer rendered tris!
  const sleeperSpacing = 1.15;
  const sleeperCount = Math.floor(route.totalLength / sleeperSpacing);
  const slGeo = new THREE.BoxGeometry(2.48, 0.13, 0.25);

  const buckets = new Map<string, Array<{ mat: THREE.Matrix4; col: THREE.Color }>>();
  const dummy = new THREE.Object3D();
  const basisMat = new THREE.Matrix4();
  const negTan = new THREE.Vector3();
  const rng = new SeededRNG(193601);

  for (let i = 0; i < sleeperCount; i++) {
    const s = (i / sleeperCount) * route.totalLength;
    const smp = route.sampleAtS(s);
    dummy.position.copy(smp.pos).addScaledVector(smp.up, -0.155);
    negTan.copy(smp.tan).negate();
    basisMat.makeBasis(smp.right, smp.up, negTan);
    dummy.quaternion.setFromRotationMatrix(basisMat);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();

    const shade = 0.82 + rng.next() * 0.32;
    const col = new THREE.Color(shade, shade * 0.96, shade * 0.90);
    const key = `${Math.floor(smp.pos.x / SECTOR)},${Math.floor(smp.pos.z / SECTOR)}`;
    let arr = buckets.get(key);
    if (!arr) { arr = []; buckets.set(key, arr); }
    arr.push({ mat: dummy.matrix.clone(), col });
  }

  for (const [key, items] of buckets) {
    const inst = new THREE.InstancedMesh(slGeo, sleeperMat, items.length);
    inst.receiveShadow = true;
    for (let i = 0; i < items.length; i++) {
      inst.setMatrixAt(i, items[i].mat);
      inst.setColorAt(i, items[i].col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
    ensureSector(key).objects.push(inst);
  }

  // Trackside white-and-black cast-iron mileposts (every 1,609.3 m) & gradient posts
  const makePostTex = (text: string, w = 128, h = 96, fontPx = 42): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#efeae0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1b1d20';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#15171a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${fontPx}px Georgia, serif`;
    ctx.fillText(text, w * 0.5, h * 0.52);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  const postWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: 0.72 });
  const postBlackMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.62, metalness: 0.35 });
  const worldUp = new THREE.Vector3(0, 1, 0);

  const isPostSiteClear = (s: number): boolean => {
    const sp = route.sampleAtS(s);
    if (sp.inTunnel || sp.onBridge || sp.bridgeDepth > 0.25 || sp.isStation) return false;
    if (Math.abs(s - route.tunnel.lowerPortalS) < 20 || Math.abs(s - route.tunnel.upperPortalS) < 20) return false;
    return true;
  };

  for (let m = 1; m * 1609.34 < route.totalLength - 80; m++) {
    const s = m * 1609.34;
    if (!isPostSiteClear(s)) continue;
    const sp = route.sampleAtS(s);
    const mp = new THREE.Group();
    mp.position.copy(sp.pos).addScaledVector(sp.flatRight, -2.45);
    negTan.copy(sp.tan).negate();
    basisMat.makeBasis(sp.flatRight, worldUp, negTan);
    mp.quaternion.setFromRotationMatrix(basisMat);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.15, 0.14), postWhiteMat);
    post.position.y = 0.50;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.22), postBlackMat);
    hood.position.y = 1.12;
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.26, 0.22),
      new THREE.MeshStandardMaterial({ map: makePostTex(`${m}`, 96, 80, 48), roughness: 0.65 }),
    );
    plate.position.set(0, 0.86, 0.08);
    mp.add(post, hood, plate);
    group.add(mp);
    const key = `${Math.floor(sp.pos.x / SECTOR)},${Math.floor(sp.pos.z / SECTOR)}`;
    ensureSector(key).objects.push(mp);
  }

  for (const baseS of [6000, 10200, 13200, 16000, 18500]) {
    let s = baseS;
    if (!isPostSiteClear(s)) {
      for (const off of [20, -20, 40, -40, 60, -60]) {
        if (baseS + off > 0 && baseS + off < route.totalLength && isPostSiteClear(baseS + off)) {
          s = baseS + off;
          break;
        }
      }
      if (!isPostSiteClear(s)) continue;
    }
    const sp = route.sampleAtS(s);
    const gPrev = route.sampleAtS(Math.max(0, s - 80)).grade;
    const gNext = route.sampleAtS(Math.min(route.totalLength - 1, s + 80)).grade;
    const fmtGrade = (gr: number) => (Math.abs(gr) < 0.002 ? 'LVL' : `1:${Math.min(999, Math.round(1 / Math.abs(gr)))}`);

    const gp = new THREE.Group();
    gp.position.copy(sp.pos).addScaledVector(sp.flatRight, -2.75);
    negTan.copy(sp.tan).negate();
    basisMat.makeBasis(sp.flatRight, worldUp, negTan);
    gp.quaternion.setFromRotationMatrix(basisMat);

    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.25, 0.14), postBlackMat);
    mast.position.y = 1.05;
    gp.add(mast);

    for (const [side, gr] of [[-1, gPrev], [1, gNext]] as Array<[-1 | 1, number]>) {
      const slopeAng = Math.abs(gr) < 0.002 ? 0 : (gr > 0 ? 0.24 : -0.24);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.24, 0.07), postWhiteMat);
      arm.position.set(side * 0.44, 1.92, 0);
      arm.rotation.z = side * slopeAng;
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(0.82, 0.22),
        new THREE.MeshStandardMaterial({ map: makePostTex(fmtGrade(gr), 160, 48, 28), roughness: 0.65 }),
      );
      face.position.set(side * 0.44, 1.92, 0.042);
      face.rotation.z = side * slopeAng;
      gp.add(arm, face);
    }
    group.add(gp);
    const key = `${Math.floor(sp.pos.x / SECTOR)},${Math.floor(sp.pos.z / SECTOR)}`;
    ensureSector(key).objects.push(gp);
  }

  const trackSectors = Array.from(sectorMap.values());

  // Station passing loops / sidings & points (skip halts/water stops with no siding), distance-culled
  const sidingGroups: Array<{ cx: number; cz: number; group: THREE.Group }> = [];
  for (const st of route.stations) {
    if (st.sidingLen > 10) {
      const sg = new THREE.Group();
      sg.name = `siding_${st.id}`;
      buildOffsetTrack(
        route,
        st.s,
        st.sidingLen,
        st.sidingSide,
        4.15,
        railMat,
        ballastMat,
        sleeperMat,
        leverMat,
        redMat,
        sg
      );
      group.add(sg);
      const stPos = route.sampleAtS(st.s).pos;
      sidingGroups.push({ cx: stPos.x, cz: stPos.z, group: sg });
    }
  }

  const SLEEPER_DRAW_DIST = 980;
  const baseWhite = new THREE.Color(0xffffff);
  const wetTint = new THREE.Color(0xd6d6d6);
  const frostTint = new THREE.Color(0xe6eff7);
  const frostEmissive = new THREE.Color(0x000000);
  const snowGlow = new THREE.Color(0xcddae6);
  const tmpColor = new THREE.Color();
  let snowCover = 0;
  let railWetness = 0;

  const applySurfaceState = () => {
    const s = snowCover;
    const w = railWetness;
    tmpColor.copy(baseWhite).lerp(wetTint, w * (1 - s * 0.7)).lerp(frostTint, s * 0.65);
    ballastMat.color.copy(tmpColor);
    tmpColor.copy(baseWhite).lerp(wetTint, w * (1 - s * 0.7)).lerp(frostTint, s * 0.55);
    sleeperMat.color.copy(tmpColor);

    ballastMat.emissive.copy(frostEmissive).lerp(snowGlow, s * 0.42);
    sleeperMat.emissive.copy(frostEmissive).lerp(snowGlow, s * 0.40);

    const surf = computeTrackSurfaceState(s, w);
    railMat.roughness = surf.railRoughness;
    ballastMat.roughness = surf.ballastRoughness;
    sleeperMat.roughness = surf.sleeperRoughness;
  };

  return {
    group,
    update(cameraPos: THREE.Vector3) {
      for (let i = 0; i < trackSectors.length; i++) {
        const sec = trackSectors[i];
        const vis = Math.hypot(sec.cx - cameraPos.x, sec.cz - cameraPos.z) < SLEEPER_DRAW_DIST;
        for (let j = 0; j < sec.objects.length; j++) {
          sec.objects[j].visible = vis;
        }
      }
      for (let i = 0; i < sidingGroups.length; i++) {
        const sg = sidingGroups[i];
        sg.group.visible = Math.hypot(sg.cx - cameraPos.x, sg.cz - cameraPos.z) < SLEEPER_DRAW_DIST;
      }
    },
    setSnowCover(amount: number) {
      snowCover = Math.max(0, Math.min(1, amount));
      applySurfaceState();
    },
    setRailWetness(wet: number) {
      railWetness = Math.max(0, Math.min(1, wet));
      applySurfaceState();
    },
    dispose() {
      disposeObject3D(group, { disposeTextures: true, sharedTextures: collectWorldTextures(textures) });
    },
  };
}
