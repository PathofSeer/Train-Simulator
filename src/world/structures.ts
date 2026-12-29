import * as THREE from 'three';
import {
  SEA_CENTER,
  SEA_WATER_Y,
  type RouteData,
  type RouteSample,
} from './routeData';
import { sampleTerrainHeight } from './terrainMath';
import type { WorldTextures } from './textures';
import { StaticMeshBatcher } from './geometryMerge';

export const VIADUCT_APPROACH_LEN_M = 44;
export const PORTAL_COLLAR_BOUNDS = { halfWidth: 6.9, maxY: 8.4, frontZ: -1.1 };

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function makeSignTexture(title: string, sub: string, bg = '#f3e8ce', fg = '#24170c', border = '#3f2610'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = border;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 22, 468, 116);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText(title, 256, sub ? 64 : 80);
  if (sub) {
    ctx.font = 'italic 23px Georgia, serif';
    ctx.fillText(sub, 256, 114);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildBridgeRibbon(
  samples: RouteSample[],
  cross: Array<[number, number, number]>,
  sStart: number,
  sEnd: number
): THREE.BufferGeometry {
  const filtered = samples.filter((sp) => sp.s >= sStart && sp.s <= sEnd);
  const nSec = cross.length;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  let vAcc = 0;

  for (let i = 0; i < filtered.length; i++) {
    const smp = filtered[i];
    if (i > 0) vAcc += smp.pos.distanceTo(filtered[i - 1].pos);
    const base = pos.length / 3;
    for (let k = 0; k < nSec; k++) {
      const [cx, cy, cu] = cross[k];
      pos.push(
        smp.pos.x + smp.flatRight.x * cx,
        smp.pos.y + cy,
        smp.pos.z + smp.flatRight.z * cx
      );
      uvs.push(cu, vAcc * 0.08);
    }
    if (i > 0) {
      const prev = base - nSec;
      for (let k = 0; k < nSec - 1; k++) {
        idx.push(prev + k, prev + k + 1, base + k + 1, prev + k, base + k + 1, base + k);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

interface CullGroup {
  cx: number;
  cz: number;
  maxDist: number;
  obj: THREE.Group;
}

export interface StructuresSystem {
  group: THREE.Group;
  update(cameraPos: THREE.Vector3): void;
  setAtmosphere(lampFactor: number, snowCover: number): void;
}

export function buildStructures(route: RouteData, textures: WorldTextures): StructuresSystem {
  const group = new THREE.Group();
  group.name = 'highland_structures';
  const cullGroups: CullGroup[] = [];

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.masonry.map,
    normalMap: textures.masonry.normalMap,
    roughnessMap: textures.masonry.roughnessMap,
    color: 0xc2b096,
    roughness: 1.0,
    metalness: 0.02,
  });
  const stoneCapMat = new THREE.MeshStandardMaterial({
    color: 0xa2937c,
    roughness: 0.86,
    metalness: 0.02,
  });
  const mahoganyMat = new THREE.MeshStandardMaterial({ color: 0x4b2412, roughness: 0.72 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.58, metalness: 0.65 });
  const brickMat = new THREE.MeshStandardMaterial({ color: 0x7c3e32, roughness: 0.88 });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe49c });
  const propVertexMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    vertexColors: true,
  });
  const harbourVertexMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    flatShading: true,
    vertexColors: true,
  });
  const canopyMats: Array<{ mat: THREE.MeshStandardMaterial; base: THREE.Color }> = [];

  // ------------------------------------------------------------------
  // 1. Glenmore (11-arch) & Kestrel Gorge (9-arch) Curved Stone Viaducts
  // ------------------------------------------------------------------
  const sampleApproachSpan = (s0: number, s1: number, step = 4): RouteSample[] => {
    const out: RouteSample[] = [];
    for (let s = s0; s < s1; s += step) out.push(route.sampleAtS(s));
    out.push(route.sampleAtS(s1));
    return out;
  };

  for (const v of route.viaducts) {
    const vGroup = new THREE.Group();
    const vBatch = new StaticMeshBatcher();
    const len = v.sEnd - v.sStart;
    const spanLen = len / v.arches;
    const deckW = 5.4;

    vBatch.add(
      buildBridgeRibbon(route.samples, [[-2.95, -1.75, 0], [-2.95, -0.5, 0.2], [2.95, -0.5, 0.8], [2.95, -1.75, 1]], v.sStart - 4, v.sEnd + 4),
      stoneCapMat,
    );
    vBatch.add(
      buildBridgeRibbon(route.samples, [[-2.95, -0.52, 0], [-2.95, 0.96, 0.35], [-2.35, 0.96, 0.55], [-2.35, -0.2, 1]], v.sStart - 4, v.sEnd + 4),
      stoneMat,
    );
    vBatch.add(
      buildBridgeRibbon(route.samples, [[2.35, -0.2, 0], [2.35, 0.96, 0.35], [2.95, 0.96, 0.55], [2.95, -0.52, 1]], v.sStart - 4, v.sEnd + 4),
      stoneMat,
    );

    // Solid 44 m stone approach abutments at both ends so viaduct approaches never float over gorge walls
    const approachSpans: Array<[number, number, number]> = [
      [Math.max(0, v.sStart - VIADUCT_APPROACH_LEN_M), v.sStart + 2, v.sStart],
      [v.sEnd - 2, Math.min(route.totalLength, v.sEnd + VIADUCT_APPROACH_LEN_M), v.sEnd],
    ];
    for (const [aS0, aS1, endS] of approachSpans) {
      const aSamples = sampleApproachSpan(aS0, aS1, 4);
      let maxGap = 0;
      for (const asp of aSamples) {
        const gMin = Math.min(
          sampleTerrainHeight(route, asp.pos.x, asp.pos.z),
          sampleTerrainHeight(route, asp.pos.x + asp.flatRight.x * 5, asp.pos.z + asp.flatRight.z * 5),
          sampleTerrainHeight(route, asp.pos.x - asp.flatRight.x * 5, asp.pos.z - asp.flatRight.z * 5),
        );
        maxGap = Math.max(maxGap, asp.pos.y - gMin);
      }
      const wallDrop = Math.max(18, maxGap + 12);
      const wallHalfBot = Math.min(7.5, 3.0 + wallDrop * 0.08);
      vBatch.add(
        buildBridgeRibbon(aSamples, [[-wallHalfBot, -wallDrop, 0], [-2.95, -0.5, 0.25], [2.95, -0.5, 0.75], [wallHalfBot, -wallDrop, 1]], aS0, aS1),
        stoneMat,
      );
      vBatch.add(
        buildBridgeRibbon(aSamples, [[-2.95, -1.75, 0], [-2.95, -0.5, 0.2], [2.95, -0.5, 0.8], [2.95, -1.75, 1]], aS0, aS1),
        stoneCapMat,
      );
      vBatch.add(
        buildBridgeRibbon(aSamples, [[-2.95, -0.52, 0], [-2.95, 0.96, 0.35], [-2.35, 0.96, 0.55], [-2.35, -0.2, 1]], aS0, aS1),
        stoneMat,
      );
      vBatch.add(
        buildBridgeRibbon(aSamples, [[2.35, -0.2, 0], [2.35, 0.96, 0.35], [2.95, 0.96, 0.55], [2.95, -0.52, 1]], aS0, aS1),
        stoneMat,
      );

      // Stepped masonry abutment end pier framing each bridge transition
      const endSp = route.sampleAtS(endS);
      const endGY = Math.min(
        sampleTerrainHeight(route, endSp.pos.x, endSp.pos.z),
        sampleTerrainHeight(route, endSp.pos.x + endSp.flatRight.x * 4, endSp.pos.z + endSp.flatRight.z * 4),
        sampleTerrainHeight(route, endSp.pos.x - endSp.flatRight.x * 4, endSp.pos.z - endSp.flatRight.z * 4),
      );
      const endH = Math.max(v.depth + 16, endSp.pos.y - endGY + 14);
      const endBasis = new THREE.Matrix4().makeBasis(endSp.flatRight, WORLD_UP, endSp.tan.clone().negate());
      const endQuat = new THREE.Quaternion().setFromRotationMatrix(endBasis);
      const abutmentPier = new THREE.Mesh(new THREE.BoxGeometry(deckW + 2.4, endH, 6.2), stoneMat);
      abutmentPier.quaternion.copy(endQuat);
      abutmentPier.position.set(endSp.pos.x, endSp.pos.y - endH * 0.5 - 0.65, endSp.pos.z);
      vBatch.addMesh(abutmentPier);
      const abutmentCap = new THREE.Mesh(new THREE.BoxGeometry(deckW + 2.8, 0.55, 6.6), stoneCapMat);
      abutmentCap.quaternion.copy(endQuat);
      abutmentCap.position.set(endSp.pos.x, endSp.pos.y - 0.48, endSp.pos.z);
      vBatch.addMesh(abutmentCap);
    }

    for (let i = 0; i <= v.arches; i++) {
      const sPier = v.sStart + i * spanLen;
      const smp = route.sampleAtS(sPier);
      const gY = Math.min(
        sampleTerrainHeight(route, smp.pos.x, smp.pos.z),
        sampleTerrainHeight(route, smp.pos.x + smp.flatRight.x * 3, smp.pos.z + smp.flatRight.z * 3),
        sampleTerrainHeight(route, smp.pos.x - smp.flatRight.x * 3, smp.pos.z - smp.flatRight.z * 3),
      );
      const pierH = Math.max(v.depth + 14, smp.pos.y - gY + 12);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(deckW + 1.15, pierH, 4.4), stoneMat);
      const basis = new THREE.Matrix4().makeBasis(smp.flatRight, WORLD_UP, smp.tan.clone().negate());
      pier.quaternion.setFromRotationMatrix(basis);
      pier.position.set(smp.pos.x, smp.pos.y - pierH * 0.5 - 0.65, smp.pos.z);
      vBatch.addMesh(pier);

      const collar = new THREE.Mesh(new THREE.BoxGeometry(deckW + 1.65, 0.72, 4.9), stoneCapMat);
      collar.quaternion.copy(pier.quaternion);
      collar.position.set(smp.pos.x, smp.pos.y - 7.5, smp.pos.z);
      vBatch.addMesh(collar);

      // Deck stringcourse coping & twin parapet refuge pilasters above every pier
      const stringCourse = new THREE.Mesh(new THREE.BoxGeometry(deckW + 1.55, 0.38, 4.8), stoneCapMat);
      stringCourse.quaternion.copy(pier.quaternion);
      stringCourse.position.set(smp.pos.x, smp.pos.y - 0.46, smp.pos.z);
      vBatch.addMesh(stringCourse);
      for (const side of [-1, 1]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.18, 1.25), stoneCapMat);
        pil.quaternion.copy(pier.quaternion);
        pil.position.copy(smp.pos)
          .addScaledVector(smp.flatRight, side * 2.65)
          .addScaledVector(WORLD_UP, 0.52);
        vBatch.addMesh(pil);
      }

      if (i < v.arches) {
        const a0 = route.sampleAtS(sPier);
        const a1 = route.sampleAtS(sPier + spanLen);
        const chord = a0.pos.distanceTo(a1.pos);
        const midP = new THREE.Vector3().addVectors(a0.pos, a1.pos).multiplyScalar(0.5);
        const dir = new THREE.Vector3().subVectors(a1.pos, a0.pos).normalize();
        const rightV = new THREE.Vector3().crossVectors(dir, WORLD_UP).normalize();
        const archR = Math.max(5, chord * 0.5 - 2.0);

        const shape = new THREE.Shape();
        shape.moveTo(-chord * 0.5, 0);
        shape.lineTo(-chord * 0.5, -archR - 1.4);
        shape.lineTo(-archR, -archR - 1.4);
        shape.absarc(0, -archR - 1.4, archR, Math.PI, 0, true);
        shape.lineTo(chord * 0.5, -archR - 1.4);
        shape.lineTo(chord * 0.5, 0);
        shape.closePath();

        const archGeo = new THREE.ExtrudeGeometry(shape, { depth: deckW, bevelEnabled: false, curveSegments: 16 });
        archGeo.translate(0, 0, -deckW * 0.5);
        const archMesh = new THREE.Mesh(archGeo, stoneMat);
        archMesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(dir, WORLD_UP, rightV));
        archMesh.position.set(midP.x, midP.y - 0.65, midP.z);
        vBatch.addMesh(archMesh);
        archGeo.dispose();
      }
    }

    const vMeshes = vBatch.flushInto(vGroup, `viaduct_${v.name}`);
    for (const vm of vMeshes) vm.receiveShadow = true;
    group.add(vGroup);
    const mid = route.sampleAtS((v.sStart + v.sEnd) * 0.5).pos;
    cullGroups.push({ cx: mid.x, cz: mid.z, maxDist: 2200, obj: vGroup });
  }

  // ------------------------------------------------------------------
  // 2. Spiral Rock Tunnel (Ben Kestrel): Curved Dark Bore + Masonry Portals
  // ------------------------------------------------------------------
  {
    const tGroup = new THREE.Group();
    const tBatch = new StaticMeshBatcher();
    const tunnelMat = new THREE.MeshStandardMaterial({
      map: textures.rock.map,
      normalMap: textures.rock.normalMap,
      color: 0x2a2623,
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    const tSamples: RouteSample[] = [];
    const step = 10;
    for (let s = route.tunnel.sStart; s <= route.tunnel.sEnd; s += step) {
      tSamples.push(route.sampleAtS(s));
    }
    tSamples.push(route.sampleAtS(route.tunnel.sEnd));

    const boreCross: Array<[number, number, number]> = [];
    const archSegs = 12;
    for (let k = 0; k <= archSegs; k++) {
      const a = Math.PI - (k / archSegs) * Math.PI;
      boreCross.push([Math.cos(a) * 3.55, 3.25 + Math.sin(a) * 3.55, k / archSegs]);
    }
    boreCross.unshift([-3.55, -0.35, 0]);
    boreCross.push([3.55, -0.35, 1]);
    tBatch.add(buildBridgeRibbon(tSamples, boreCross, route.tunnel.sStart, route.tunnel.sEnd), tunnelMat);

    for (const portalInfo of [
      { s: route.tunnel.lowerPortalS, sign: -1, label: 'BEN KESTREL', sub: '1936 • LOWER PORTAL' },
      { s: route.tunnel.upperPortalS, sign: 1, label: 'BEN KESTREL', sub: '1936 • UPPER PORTAL' },
    ]) {
      const sp = route.sampleAtS(portalInfo.s);
      const pMat = new THREE.Matrix4();
      const faceDir = portalInfo.sign < 0 ? sp.tan.clone().negate() : sp.tan.clone();
      const rightV = new THREE.Vector3().crossVectors(WORLD_UP, faceDir).normalize();
      const pQuat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(rightV, WORLD_UP, faceDir));
      pMat.compose(sp.pos, pQuat, new THREE.Vector3(1, 1, 1));

      const addPortalMesh = (mesh: THREE.Mesh) => {
        mesh.updateMatrix();
        const combined = new THREE.Matrix4().multiplyMatrices(pMat, mesh.matrix);
        tBatch.add(mesh.geometry, mesh.material as THREE.Material, combined);
      };

      const shape = new THREE.Shape();
      shape.moveTo(-7.2, -0.8);
      shape.lineTo(7.2, -0.8);
      shape.lineTo(7.2, 8.6);
      shape.lineTo(-7.2, 8.6);
      shape.closePath();
      const hole = new THREE.Path();
      hole.moveTo(-3.45, -0.8);
      hole.lineTo(-3.45, 3.2);
      hole.absarc(0, 3.2, 3.45, Math.PI, 0, true);
      hole.lineTo(3.45, -0.8);
      hole.closePath();
      shape.holes.push(hole);
      const wallGeo = new THREE.ExtrudeGeometry(shape, { depth: 2.2, bevelEnabled: false, curveSegments: 16 });
      wallGeo.translate(0, 0, -1.1);
      addPortalMesh(new THREE.Mesh(wallGeo, stoneMat));
      wallGeo.dispose();

      // Raised stone voussoir arch ring & protruding carved keystone
      const voussoir = new THREE.Mesh(new THREE.TorusGeometry(3.58, 0.28, 8, 22, Math.PI), stoneCapMat);
      voussoir.position.set(0, 3.2, 1.12);
      addPortalMesh(voussoir);
      const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.86, 0.44), stoneCapMat);
      keystone.position.set(0, 6.72, 1.18);
      addPortalMesh(keystone);

      const topCoping = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.75, 2.7), stoneCapMat);
      topCoping.position.set(0, 8.95, 0);
      addPortalMesh(topCoping);

      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 5.2, 7.5), stoneMat);
        wing.position.set(side * 6.2, 1.8, 3.2);
        wing.rotation.y = side * 0.42;
        addPortalMesh(wing);

        // Stone coping cap crowning each splayed wing wall
        const wingCap = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.38, 7.8), stoneCapMat);
        wingCap.position.set(side * 6.2, 4.55, 3.2);
        wingCap.rotation.y = side * 0.42;
        addPortalMesh(wingCap);

        // Stepped flanking corner pilasters framing the masonry headwall
        const pilBase = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.4, 0.85), stoneCapMat);
        pilBase.position.set(side * 6.75, 0.4, 1.05);
        const pilShaft = new THREE.Mesh(new THREE.BoxGeometry(1.15, 6.8, 0.56), stoneMat);
        pilShaft.position.set(side * 6.75, 4.9, 1.05);
        const pilCap = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.48, 0.78), stoneCapMat);
        pilCap.position.set(side * 6.75, 8.42, 1.08);
        addPortalMesh(pilBase);
        addPortalMesh(pilShaft);
        addPortalMesh(pilCap);
      }

      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(4.8, 1.18),
        new THREE.MeshStandardMaterial({ map: makeSignTexture(portalInfo.label, portalInfo.sub, '#cbc0a8', '#251e16', '#5c5244'), roughness: 0.75 })
      );
      plaque.position.set(0, 7.94, 1.15);
      plaque.updateMatrix();
      plaque.applyMatrix4(pMat);
      tGroup.add(plaque);

      // Tucked strictly behind masonry headwall (frontZ <= -1.1) so zero black backing protrudes
      const collarShape = new THREE.Shape();
      collarShape.moveTo(-PORTAL_COLLAR_BOUNDS.halfWidth, -1.0);
      collarShape.lineTo(PORTAL_COLLAR_BOUNDS.halfWidth, -1.0);
      collarShape.lineTo(PORTAL_COLLAR_BOUNDS.halfWidth, PORTAL_COLLAR_BOUNDS.maxY);
      collarShape.lineTo(-PORTAL_COLLAR_BOUNDS.halfWidth, PORTAL_COLLAR_BOUNDS.maxY);
      collarShape.closePath();
      const collarHole = new THREE.Path();
      collarHole.moveTo(-3.45, -1.0);
      collarHole.lineTo(-3.45, 3.2);
      collarHole.absarc(0, 3.2, 3.45, Math.PI, 0, true);
      collarHole.lineTo(3.45, -1.0);
      collarHole.closePath();
      collarShape.holes.push(collarHole);
      const collarGeo = new THREE.ExtrudeGeometry(collarShape, { depth: 22, bevelEnabled: false, curveSegments: 16 });
      collarGeo.translate(0, 0, PORTAL_COLLAR_BOUNDS.frontZ - 22);
      addPortalMesh(new THREE.Mesh(collarGeo, tunnelMat));
      collarGeo.dispose();
    }

    const tLampMat = new THREE.MeshBasicMaterial({ color: 0xffb35c });
    for (let s = route.tunnel.sStart + 90; s < route.tunnel.sEnd - 60; s += 110) {
      const sp = route.sampleAtS(s);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), tLampMat);
      orb.position.copy(sp.pos).addScaledVector(sp.flatRight, -3.1).addScaledVector(WORLD_UP, 3.6);
      tBatch.addMesh(orb);
    }

    tBatch.flushInto(tGroup, 'tunnel');
    group.add(tGroup);
    const tMid = route.sampleAtS((route.tunnel.sStart + route.tunnel.sEnd) * 0.5).pos;
    cullGroups.push({ cx: tMid.x, cz: tMid.z, maxDist: 2200, obj: tGroup });
  }

  const winGlassMat = new THREE.MeshStandardMaterial({
    color: 0x3b4852,
    emissive: 0xffc66e,
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.35,
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x5c2d14, roughness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xdfd3b8, roughness: 0.78 });
  const potMat = new THREE.MeshStandardMaterial({ color: 0x9c4c33, roughness: 0.85 });
  const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x3b434c, roughness: 0.82 });

  const doorGeo = new THREE.BoxGeometry(0.14, 2.22, 1.18);
  const doorFrameGeo = new THREE.BoxGeometry(0.10, 2.38, 1.44);
  const stepGeo = new THREE.BoxGeometry(0.42, 0.14, 1.56);
  const winFrameGeo = new THREE.BoxGeometry(0.10, 1.48, 1.56);
  const winPaneGeo = new THREE.BoxGeometry(0.14, 1.24, 1.28);
  const mullionVGeo = new THREE.BoxGeometry(0.16, 1.28, 0.08);
  const mullionHGeo = new THREE.BoxGeometry(0.16, 0.08, 1.32);
  const sillGeo = new THREE.BoxGeometry(0.24, 0.14, 1.72);
  const quoinGeo = new THREE.BoxGeometry(0.24, 3.65, 0.36);

  // ------------------------------------------------------------------
  // 3. Five Victorian Station Platforms (merged by material per station!)
  // ------------------------------------------------------------------
  const coatCols = [0x2a3d52, 0x5c2e28, 0x2e4a38, 0x4e4236];
  const skinColor = new THREE.Color().setHex(0xe3b896);
  const caskColor = new THREE.Color().setHex(0x6e4220);
  const sackColor = new THREE.Color().setHex(0xa89268);

  for (const st of route.stations) {
    const sp = route.sampleAtS(st.s);
    const sg = new THREE.Group();
    sg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sp.flatRight, WORLD_UP, sp.tan.clone().negate()));
    sg.position.copy(sp.pos);
    const isLegStation = st.id === 'braehead' || st.id === 'glenmore_bridge';
    const sBatch = new StaticMeshBatcher();
    const len = st.platformLen;

    const base = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.15, len), brickMat);
    base.position.set(-4.35, 0.28, 0);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(5.05, 0.16, len + 0.3), stoneCapMat);
    cap.position.set(-4.35, 0.9, 0);
    sBatch.addMesh(base);
    sBatch.addMesh(cap);

    const building = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 22), mahoganyMat);
    building.position.set(-6.1, 2.75, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: st.roofColor, roughness: 0.72 });
    canopyMats.push({ mat: canopyMat, base: new THREE.Color(st.roofColor) });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.26, 28), canopyMat);
    canopy.position.set(-4.2, 4.45, 0);
    canopy.rotation.z = -0.14;
    sBatch.addMesh(building);
    sBatch.addMesh(canopy);

    if (isLegStation) {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.56, 22.28), stoneCapMat);
      plinth.position.set(-6.1, 1.24, 0);
      sBatch.addMesh(plinth);
      for (const qz of [-10.92, 10.92]) {
        const q = new THREE.Mesh(quoinGeo, stoneCapMat);
        q.position.set(-4.52, 2.75, qz);
        sBatch.addMesh(q);
      }

      for (const dz of [-3.4, 3.4]) {
        const dFrame = new THREE.Mesh(doorFrameGeo, trimMat);
        dFrame.position.set(-4.48, 2.15, dz);
        const door = new THREE.Mesh(doorGeo, doorMat);
        door.position.set(-4.46, 2.10, dz);
        const step = new THREE.Mesh(stepGeo, stoneCapMat);
        step.position.set(-4.35, 1.04, dz);
        sBatch.addMesh(dFrame);
        sBatch.addMesh(door);
        sBatch.addMesh(step);
      }

      for (const wz of [-8.2, -6.0, 6.0, 8.2]) {
        const wf = new THREE.Mesh(winFrameGeo, trimMat);
        wf.position.set(-4.48, 2.62, wz);
        const wp = new THREE.Mesh(winPaneGeo, winGlassMat);
        wp.position.set(-4.46, 2.62, wz);
        const mv = new THREE.Mesh(mullionVGeo, ironMat);
        mv.position.set(-4.45, 2.62, wz);
        const mh = new THREE.Mesh(mullionHGeo, ironMat);
        mh.position.set(-4.45, 2.62, wz);
        const sill = new THREE.Mesh(sillGeo, stoneCapMat);
        sill.position.set(-4.44, 1.84, wz);
        sBatch.addMesh(wf);
        sBatch.addMesh(wp);
        sBatch.addMesh(mv);
        sBatch.addMesh(mh);
        sBatch.addMesh(sill);
      }
      for (const ez of [-11.02, 11.02]) {
        const ep = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.24, 0.14), winGlassMat);
        ep.position.set(-6.1, 2.62, ez);
        const ef = new THREE.Mesh(new THREE.BoxGeometry(1.56, 1.48, 0.10), trimMat);
        ef.position.set(-6.1, 2.62, ez);
        sBatch.addMesh(ef);
        sBatch.addMesh(ep);
      }

      const rFrame = new THREE.Mesh(doorFrameGeo, trimMat);
      rFrame.position.set(-7.70, 2.15, 0);
      const rDoor = new THREE.Mesh(doorGeo, doorMat);
      rDoor.position.set(-7.72, 2.10, 0);
      const rStep = new THREE.Mesh(stepGeo, stoneCapMat);
      rStep.position.set(-7.84, 1.04, 0);
      sBatch.addMesh(rFrame);
      sBatch.addMesh(rDoor);
      sBatch.addMesh(rStep);
      for (const wz of [-8.0, -4.4, 4.4, 8.0]) {
        const wf = new THREE.Mesh(winFrameGeo, trimMat);
        wf.position.set(-7.70, 2.62, wz);
        const wp = new THREE.Mesh(winPaneGeo, winGlassMat);
        wp.position.set(-7.72, 2.62, wz);
        const mv = new THREE.Mesh(mullionVGeo, ironMat);
        mv.position.set(-7.73, 2.62, wz);
        const mh = new THREE.Mesh(mullionHGeo, ironMat);
        mh.position.set(-7.73, 2.62, wz);
        const sill = new THREE.Mesh(sillGeo, stoneCapMat);
        sill.position.set(-7.74, 1.84, wz);
        sBatch.addMesh(wf);
        sBatch.addMesh(wp);
        sBatch.addMesh(mv);
        sBatch.addMesh(mh);
        sBatch.addMesh(sill);
      }

      const bRoofShape = new THREE.Shape();
      bRoofShape.moveTo(-2.05, 0);
      bRoofShape.lineTo(2.05, 0);
      bRoofShape.lineTo(0, 1.65);
      bRoofShape.closePath();
      const bRoofGeo = new THREE.ExtrudeGeometry(bRoofShape, { depth: 23.0, bevelEnabled: false });
      bRoofGeo.translate(0, 0, -11.5);
      const bRoof = new THREE.Mesh(bRoofGeo, slateRoofMat);
      bRoof.position.set(-6.1, 4.52, 0);
      sBatch.addMesh(bRoof);
      for (const cz of [-7.6, 7.6]) {
        const chim = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.9, 1.1), stoneMat);
        chim.position.set(-6.45, 6.05, cz);
        const capC = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.18, 1.26), stoneCapMat);
        capC.position.set(-6.45, 7.04, cz);
        sBatch.addMesh(chim);
        sBatch.addMesh(capC);
        for (const pz of [-0.26, 0.26]) {
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.45, 6), potMat);
          pot.position.set(-6.45, 7.34, cz + pz);
          sBatch.addMesh(pot);
        }
      }
      const valance = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 28.0), trimMat);
      valance.position.set(-1.94, 4.18, 0);
      sBatch.addMesh(valance);
    }

    // Living Villages props merged into 1 linear vertex-colored mesh per station!
    for (let pi = 0; pi < 4; pi++) {
      const pz = -9 + pi * 5.8;
      const coatCol = new THREE.Color().setHex(coatCols[pi % coatCols.length]);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.25, 6), propVertexMat);
      body.position.set(-3.1, 1.60, pz);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), propVertexMat);
      head.position.set(-3.1, 2.38, pz);
      sBatch.addMesh(body, coatCol);
      sBatch.addMesh(head, skinColor);
    }
    for (const [cx, cz] of [[-4.8, 12.2], [-4.1, 12.5], [-4.5, 13.0]]) {
      const cask = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.78, 8), propVertexMat);
      cask.position.set(cx, 1.38, cz);
      sBatch.addMesh(cask, caskColor);
    }
    for (const [sx, sz] of [[-4.5, -11.5], [-3.9, -11.8]]) {
      const sack = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), propVertexMat);
      sack.scale.set(1.1, 0.72, 1.3);
      sack.position.set(sx, 1.24, sz);
      sBatch.addMesh(sack, sackColor);
    }

    for (const pz of [-11, -3.5, 3.5, 11]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.5, 8), ironMat);
      col.position.set(-2.6, 2.6, pz);
      sBatch.addMesh(col);
    }

    for (const lz of [-len * 0.38, -len * 0.15, len * 0.15, len * 0.38]) {
      const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 3.6, 8), ironMat);
      lp.position.set(-2.55, 2.65, lz);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), lampGlowMat);
      bulb.position.set(-2.55, 4.55, lz);
      sBatch.addMesh(lp);
      sBatch.addMesh(bulb);
    }

    if (st.isWaterStop) {
      const tx = st.sidingSide * 6.8;
      const towerBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.4, 3.8), stoneMat);
      towerBase.position.set(tx, 2.0, -4.0);
      const tank = new THREE.Mesh(new THREE.BoxGeometry(4.3, 2.7, 4.3), ironMat);
      tank.position.set(tx, 5.55, -4.0);
      const tankCap = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.24, 4.55), stoneCapMat);
      tankCap.position.set(tx, 7.0, -4.0);
      const craneCol = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 4.3, 8), ironMat);
      craneCol.position.set(st.sidingSide * 3.1, 2.0, 2.0);
      const craneArm = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.22), ironMat);
      craneArm.position.set(st.sidingSide * 2.1, 4.05, 2.0);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.15, 6), slateRoofMat);
      spout.position.set(st.sidingSide * 1.15, 3.45, 2.0);
      sBatch.addMesh(towerBase);
      sBatch.addMesh(tank);
      sBatch.addMesh(tankCap);
      sBatch.addMesh(craneCol);
      sBatch.addMesh(craneArm);
      sBatch.addMesh(spout);
    } else {
      const shed = new THREE.Mesh(new THREE.BoxGeometry(6.2, 4.4, 14), stoneMat);
      shed.position.set(st.sidingSide * 9.8, 2.0, 0);
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-3.55, 0);
      roofShape.lineTo(3.55, 0);
      roofShape.lineTo(0, 2.15);
      roofShape.closePath();
      const shedRoofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 14.9, bevelEnabled: false });
      shedRoofGeo.translate(0, 0, -7.45);
      const shedRoof = new THREE.Mesh(shedRoofGeo, slateRoofMat);
      shedRoof.position.set(st.sidingSide * 9.8, 4.18, 0);
      sBatch.addMesh(shed);
      sBatch.addMesh(shedRoof);
      if (isLegStation) {
        const faceX = st.sidingSide * 9.8 - st.sidingSide * 3.12;
        const gDoor = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.0, 3.2), doorMat);
        gDoor.position.set(faceX, 1.45, 0);
        const gRail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 5.2), ironMat);
        gRail.position.set(faceX, 3.10, 0.6);
        const gLoft = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.0, 0.16), winGlassMat);
        gLoft.position.set(st.sidingSide * 9.8, 4.9, 7.05);
        const gLoft2 = gLoft.clone();
        gLoft2.position.z = -7.05;
        sBatch.addMesh(gDoor);
        sBatch.addMesh(gRail);
        sBatch.addMesh(gLoft);
        sBatch.addMesh(gLoft2);
      }
    }

    const sMeshes = sBatch.flushInto(sg, `station_${st.id}`);
    for (const sm of sMeshes) sm.receiveShadow = true;

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 1.75),
      new THREE.MeshStandardMaterial({ map: makeSignTexture(st.short, st.elevText), roughness: 0.55 })
    );
    sign.position.set(-4.46, 3.35, 0);
    sign.rotation.y = Math.PI / 2;
    sg.add(sign);

    group.add(sg);
    cullGroups.push({ cx: sp.pos.x, cz: sp.pos.z, maxDist: 1850, obj: sg });
  }

  // ------------------------------------------------------------------
  // 4. Coastal Fishing Harbour (merged with linear vertex colors + culled)
  // ------------------------------------------------------------------
  {
    const hG = new THREE.Group();
    const hBatch = new StaticMeshBatcher();
    const hX = SEA_CENTER.x + 80;
    const hZ = SEA_CENTER.y - 160;
    hG.position.set(hX, SEA_WATER_Y, hZ);

    const headlandRockCol = new THREE.Color().setHex(0x575249);
    const headlandGrassCol = new THREE.Color().setHex(0x455c31);
    const lhWhiteCol = new THREE.Color().setHex(0xf2eee4);
    const lhRedCol = new THREE.Color().setHex(0xb02e20);
    const lhCapCol = new THREE.Color().setHex(0x22252a);
    const jettyCol = new THREE.Color().setHex(0x5c412c);
    const pileCol = new THREE.Color().setHex(0x3b2a1c);
    const wallCol = new THREE.Color().setHex(0xe6dfd0);
    const slateCol = new THREE.Color().setHex(0x343d48);

    const headlandRock = new THREE.Mesh(new THREE.CylinderGeometry(64, 88, 19, 10), harbourVertexMat);
    headlandRock.scale.set(1.25, 1, 0.78);
    headlandRock.position.set(4, -5.0, -56);
    const headlandTop = new THREE.Mesh(new THREE.CylinderGeometry(58, 66, 3.2, 10), harbourVertexMat);
    headlandTop.scale.set(1.22, 1, 0.74);
    headlandTop.position.set(4, 3.2, -56);
    const headlandKnoll = new THREE.Mesh(new THREE.DodecahedronGeometry(24, 1), harbourVertexMat);
    headlandKnoll.scale.set(1.9, 0.36, 0.75);
    headlandKnoll.position.set(-8, 6.2, -76);
    hBatch.addMesh(headlandRock, headlandRockCol);
    hBatch.addMesh(headlandTop, headlandGrassCol);
    hBatch.addMesh(headlandKnoll, headlandGrassCol);

    const quay = new THREE.Mesh(new THREE.BoxGeometry(110, 12.0, 22), stoneMat);
    quay.position.set(0, -1.1, -14);
    const quayCap = new THREE.Mesh(new THREE.BoxGeometry(111, 0.4, 22.8), stoneCapMat);
    quayCap.position.set(0, 5.0, -14);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(14, 12.0, 74), stoneMat);
    arm.position.set(-52, -1.4, 28);
    hBatch.addMesh(quay);
    hBatch.addMesh(quayCap);
    hBatch.addMesh(arm);

    const lhTower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.1, 24, 16), propVertexMat);
    lhTower.position.set(-52, 15.5, 58);
    const lhBand = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.65, 6.2, 16), propVertexMat);
    lhBand.position.set(-52, 15.0, 58);
    const lhCap = new THREE.Mesh(new THREE.ConeGeometry(3.0, 3.2, 12), propVertexMat);
    lhCap.position.set(-52, 29.8, 58);
    const lhLamp = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 2.4, 12), lampGlowMat);
    lhLamp.position.set(-52, 27.6, 58);
    hBatch.addMesh(lhTower, lhWhiteCol);
    hBatch.addMesh(lhBand, lhRedCol);
    hBatch.addMesh(lhCap, lhCapCol);
    hBatch.addMesh(lhLamp);

    const jetty = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.5, 42), propVertexMat);
    jetty.position.set(22, 3.2, 16);
    hBatch.addMesh(jetty, jettyCol);
    for (let pz = -2; pz <= 34; pz += 9) {
      for (const px of [19.2, 24.8]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 7.5, 6), propVertexMat);
        pile.position.set(px, 0.5, pz);
        hBatch.addMesh(pile, pileCol);
      }
    }

    for (const [cx, cz, rot, w] of [[-26, -28, 0.08, 16], [-4, -30, -0.04, 19], [22, -29, 0.1, 15], [44, -27, -0.14, 17]]) {
      const house = new THREE.Mesh(new THREE.BoxGeometry(w, 6.2, 9.5), propVertexMat);
      house.position.set(cx, 7.5, cz);
      house.rotation.y = rot;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.58, 4.2, 4), propVertexMat);
      roof.scale.set(1.2, 1, 0.78);
      roof.rotation.y = Math.PI / 4 + rot;
      roof.position.set(cx, 12.2, cz);
      hBatch.addMesh(house, wallCol);
      hBatch.addMesh(roof, slateCol);
    }

    const hullColors = [0x8c2a1e, 0x1e4c6e, 0x2c5a3b, 0x6b3f22];
    const boatOffsets = [[-16, 16, 0.3], [4, 24, -0.18], [38, 22, 0.55], [-28, 40, -0.4]];
    const mastCol = new THREE.Color().setHex(0x5c422c);
    boatOffsets.forEach(([bx, bz, rot], idx) => {
      const bMat = new THREE.Matrix4().compose(
        new THREE.Vector3(bx, 0.4, bz),
        new THREE.Quaternion().setFromAxisAngle(WORLD_UP, rot),
        new THREE.Vector3(1, 1, 1),
      );
      const hull = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 11.5), propVertexMat);
      hull.position.y = 0.6;
      hull.updateMatrix();
      hBatch.add(hull.geometry, propVertexMat, new THREE.Matrix4().multiplyMatrices(bMat, hull.matrix), new THREE.Color().setHex(hullColors[idx % hullColors.length]));

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.1, 3.6), propVertexMat);
      cabin.position.set(0, 2.2, -1.8);
      cabin.updateMatrix();
      hBatch.add(cabin.geometry, propVertexMat, new THREE.Matrix4().multiplyMatrices(bMat, cabin.matrix), wallCol);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.8, 6), propVertexMat);
      mast.position.set(0, 4.6, 1.4);
      mast.updateMatrix();
      hBatch.add(mast.geometry, propVertexMat, new THREE.Matrix4().multiplyMatrices(bMat, mast.matrix), mastCol);
    });

    hBatch.flushInto(hG, 'harbour');
    group.add(hG);
    cullGroups.push({ cx: hX, cz: hZ, maxDist: 2600, obj: hG });
  }

  const snowCol = new THREE.Color(0xe6eff8);
  const lampDim = new THREE.Color(0x9a8860);
  const lampBright = new THREE.Color(0xffe69c);

  return {
    group,
    update(cameraPos: THREE.Vector3) {
      for (let i = 0; i < cullGroups.length; i++) {
        const cg = cullGroups[i];
        cg.obj.visible = Math.hypot(cg.cx - cameraPos.x, cg.cz - cameraPos.z) < cg.maxDist;
      }
    },
    setAtmosphere(lampFactor: number, snowCover: number) {
      const lf = Math.max(0, Math.min(1, lampFactor));
      const sc = Math.max(0, Math.min(1, snowCover));
      lampGlowMat.color.copy(lampDim).lerp(lampBright, 0.35 + lf * 0.65);
      winGlassMat.emissiveIntensity = 0.08 + lf * 0.95;
      for (const c of canopyMats) {
        c.mat.color.copy(c.base).lerp(snowCol, sc * 0.85);
        c.mat.emissive.setHex(0xd4e2f0).multiplyScalar(sc * 0.25);
      }
    },
  };
}
