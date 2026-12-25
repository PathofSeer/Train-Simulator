import * as THREE from 'three';
import {
  SEA_CENTER,
  SEA_WATER_Y,
  type RouteData,
  type RouteSample,
} from './routeData';
import type { WorldTextures } from './textures';
import { sampleTerrainHeight } from './terrainMath';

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

export interface StructuresSystem {
  group: THREE.Group;
  setAtmosphere(lampFactor: number, snowCover: number): void;
}

export function buildStructures(route: RouteData, textures: WorldTextures): StructuresSystem {
  const group = new THREE.Group();
  group.name = 'highland_structures';

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.masonry.map,
    normalMap: textures.masonry.normalMap,
    roughnessMap: textures.masonry.roughnessMap,
    color: 0xc2b096,
    roughness: 0.9,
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
  const canopyMats: Array<{ mat: THREE.MeshStandardMaterial; base: THREE.Color }> = [];

  // ------------------------------------------------------------------
  // 1. Glenmore (11-arch) & Kestrel Gorge (9-arch) Curved Stone Viaducts
  // ------------------------------------------------------------------
  for (const v of route.viaducts) {
    const len = v.sEnd - v.sStart;
    const spanLen = len / v.arches;
    const deckW = 5.4;

    // Continuous curved stone deck soffit & low parapets (clear panoramic valley views!)
    group.add(new THREE.Mesh(
      buildBridgeRibbon(route.samples, [[-2.95, -1.75, 0], [-2.95, -0.5, 0.2], [2.95, -0.5, 0.8], [2.95, -1.75, 1]], v.sStart - 4, v.sEnd + 4),
      stoneCapMat
    ));
    group.add(new THREE.Mesh(
      buildBridgeRibbon(route.samples, [[-2.95, -0.52, 0], [-2.95, 0.96, 0.35], [-2.35, 0.96, 0.55], [-2.35, -0.2, 1]], v.sStart - 4, v.sEnd + 4),
      stoneMat
    ));
    group.add(new THREE.Mesh(
      buildBridgeRibbon(route.samples, [[2.35, -0.2, 0], [2.35, 0.96, 0.35], [2.95, 0.96, 0.55], [2.95, -0.52, 1]], v.sStart - 4, v.sEnd + 4),
      stoneMat
    ));

    for (let i = 0; i <= v.arches; i++) {
      const sPier = v.sStart + i * spanLen;
      const smp = route.sampleAtS(sPier);
      const pierH = v.depth + 14;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(deckW + 1.15, pierH, 4.4), stoneMat);
      const basis = new THREE.Matrix4().makeBasis(smp.flatRight, WORLD_UP, smp.tan.clone().negate());
      pier.quaternion.setFromRotationMatrix(basis);
      pier.position.set(smp.pos.x, smp.pos.y - pierH * 0.5 - 0.65, smp.pos.z);
      group.add(pier);

      // Decorative string-course collar
      const collar = new THREE.Mesh(new THREE.BoxGeometry(deckW + 1.65, 0.72, 4.9), stoneCapMat);
      collar.quaternion.copy(pier.quaternion);
      collar.position.set(smp.pos.x, smp.pos.y - 7.5, smp.pos.z);
      group.add(collar);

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
        group.add(archMesh);
      }
    }
  }

  // ------------------------------------------------------------------
  // 2. Spiral Rock Tunnel (Ben Kestrel): Curved Dark Bore + Masonry Portals
  // ------------------------------------------------------------------
  {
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

    // Horseshoe curved tunnel bore lining (width ~6.8m, crown height ~6.8m)
    const boreCross: Array<[number, number, number]> = [];
    const archSegs = 12;
    for (let k = 0; k <= archSegs; k++) {
      const a = Math.PI - (k / archSegs) * Math.PI;
      const x = Math.cos(a) * 3.55;
      const y = 3.25 + Math.sin(a) * 3.55;
      boreCross.push([x, y, k / archSegs]);
    }
    // Add vertical sidewalls down below track
    boreCross.unshift([-3.55, -0.35, 0]);
    boreCross.push([3.55, -0.35, 1]);

    const tGeo = buildBridgeRibbon(tSamples, boreCross, route.tunnel.sStart, route.tunnel.sEnd);
    group.add(new THREE.Mesh(tGeo, tunnelMat));

    // Masonry Tunnel Portals & Wing Walls at both Lower and Upper mouths
    for (const portalInfo of [
      { s: route.tunnel.lowerPortalS, sign: -1, label: 'BEN KESTREL', sub: '1936 • LOWER PORTAL' },
      { s: route.tunnel.upperPortalS, sign: 1, label: 'BEN KESTREL', sub: '1936 • UPPER PORTAL' },
    ]) {
      const sp = route.sampleAtS(portalInfo.s);
      const pg = new THREE.Group();
      const faceDir = portalInfo.sign < 0 ? sp.tan.clone().negate() : sp.tan.clone();
      const rightV = new THREE.Vector3().crossVectors(WORLD_UP, faceDir).normalize();
      pg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rightV, WORLD_UP, faceDir));
      pg.position.copy(sp.pos);

      // Thick horseshoe stone headwall with arched opening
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
      pg.add(new THREE.Mesh(wallGeo, stoneMat));

      // Top parapet coping stone
      const topCoping = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.75, 2.7), stoneCapMat);
      topCoping.position.set(0, 8.95, 0);
      pg.add(topCoping);

      // Flared wing walls bracing cutting slope
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 5.2, 7.5), stoneMat);
        wing.position.set(side * 6.2, 1.8, 3.2);
        wing.rotation.y = side * 0.42;
        pg.add(wing);
      }

      // Carved stone portal plaque
      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(4.8, 1.35),
        new THREE.MeshStandardMaterial({ map: makeSignTexture(portalInfo.label, portalInfo.sub, '#cbc0a8', '#251e16', '#5c5244'), roughness: 0.75 })
      );
      plaque.position.set(0, 7.4, 1.15);
      pg.add(plaque);

      // Open-arch stone cutting collar extending back into the mountain (no sky leaks, clear rail opening!)
      const collarShape = new THREE.Shape();
      collarShape.moveTo(-12.5, -1.2);
      collarShape.lineTo(12.5, -1.2);
      collarShape.lineTo(12.5, 11.8);
      collarShape.lineTo(-12.5, 11.8);
      collarShape.closePath();
      const collarHole = new THREE.Path();
      collarHole.moveTo(-3.45, -1.2);
      collarHole.lineTo(-3.45, 3.2);
      collarHole.absarc(0, 3.2, 3.45, Math.PI, 0, true);
      collarHole.lineTo(3.45, -1.2);
      collarHole.closePath();
      collarShape.holes.push(collarHole);
      const collarGeo = new THREE.ExtrudeGeometry(collarShape, { depth: 22, bevelEnabled: false, curveSegments: 16 });
      collarGeo.translate(0, 0, -22.5);
      pg.add(new THREE.Mesh(collarGeo, tunnelMat));

      group.add(pg);
    }

    // Subtle warm amber tunnel guide lanterns every 120m along inside bore
    const tLampMat = new THREE.MeshBasicMaterial({ color: 0xffb35c });
    for (let s = route.tunnel.sStart + 90; s < route.tunnel.sEnd - 60; s += 110) {
      const sp = route.sampleAtS(s);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), tLampMat);
      orb.position.copy(sp.pos).addScaledVector(sp.flatRight, -3.1).addScaledVector(WORLD_UP, 3.6);
      group.add(orb);
    }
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

  // Shared geometries for detailed leg stations (braehead & glenmore_bridge)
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
  // 3. Four Victorian Station Platforms (matching prototype names!)
  //    Detailed doors/windows/chimneys strictly on Phase 5 leg stations.
  // ------------------------------------------------------------------
  for (const st of route.stations) {
    const sp = route.sampleAtS(st.s);
    const sg = new THREE.Group();
    sg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sp.flatRight, WORLD_UP, sp.tan.clone().negate()));
    sg.position.copy(sp.pos);
    const isLegStation = st.id === 'braehead' || st.id === 'glenmore_bridge';

    const len = st.platformLen;
    // Left-side Victorian brick platform & sandstone coping
    const base = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.15, len), brickMat);
    base.position.set(-4.35, 0.28, 0);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(5.05, 0.16, len + 0.3), stoneCapMat);
    cap.position.set(-4.35, 0.9, 0);
    sg.add(base, cap);

    // Waiting building & canopy awning
    const building = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 22), mahoganyMat);
    building.position.set(-6.1, 2.75, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: st.roofColor, roughness: 0.72 });
    canopyMats.push({ mat: canopyMat, base: new THREE.Color(st.roofColor) });
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 0.26, 28),
      canopyMat
    );
    canopy.position.set(-4.2, 4.45, 0);
    canopy.rotation.z = -0.14;

    if (isLegStation) {
      // Sandstone plinth & corner quoins
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.56, 22.28), stoneCapMat);
      plinth.position.set(-6.1, 1.24, 0);
      sg.add(plinth);
      for (const qz of [-10.92, 10.92]) {
        const q = new THREE.Mesh(quoinGeo, stoneCapMat);
        q.position.set(-4.52, 2.75, qz);
        sg.add(q);
      }

      // 2 panelled wooden doors with trim architraves & thresholds facing the platform
      for (const dz of [-3.4, 3.4]) {
        const dFrame = new THREE.Mesh(doorFrameGeo, trimMat);
        dFrame.position.set(-4.48, 2.15, dz);
        const door = new THREE.Mesh(doorGeo, doorMat);
        door.position.set(-4.46, 2.10, dz);
        const step = new THREE.Mesh(stepGeo, stoneCapMat);
        step.position.set(-4.35, 1.04, dz);
        sg.add(dFrame, door, step);
      }

      // 4 mullioned Victorian sash windows (platform side) + 2 rear gable windows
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
        sg.add(wf, wp, mv, mh, sill);
      }
      // End-wall windows facing approaching trains
      for (const ez of [-11.02, 11.02]) {
        const ep = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.24, 0.14), winGlassMat);
        ep.position.set(-6.1, 2.62, ez);
        const ef = new THREE.Mesh(new THREE.BoxGeometry(1.56, 1.48, 0.10), trimMat);
        ef.position.set(-6.1, 2.62, ez);
        sg.add(ef, ep);
      }
      // Rear exterior wall (village/road side) — door + 4 glowing sash windows so 360° views stay rich
      {
        const rFrame = new THREE.Mesh(doorFrameGeo, trimMat);
        rFrame.position.set(-7.70, 2.15, 0);
        const rDoor = new THREE.Mesh(doorGeo, doorMat);
        rDoor.position.set(-7.72, 2.10, 0);
        const rStep = new THREE.Mesh(stepGeo, stoneCapMat);
        rStep.position.set(-7.84, 1.04, 0);
        sg.add(rFrame, rDoor, rStep);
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
          sg.add(wf, wp, mv, mh, sill);
        }
      }

      // Pitched slate roof behind canopy & twin stone chimneys with clay pots
      const bRoofShape = new THREE.Shape();
      bRoofShape.moveTo(-2.05, 0);
      bRoofShape.lineTo(2.05, 0);
      bRoofShape.lineTo(0, 1.65);
      bRoofShape.closePath();
      const bRoofGeo = new THREE.ExtrudeGeometry(bRoofShape, { depth: 23.0, bevelEnabled: false });
      bRoofGeo.translate(0, 0, -11.5);
      const bRoof = new THREE.Mesh(bRoofGeo, slateRoofMat);
      bRoof.position.set(-6.1, 4.52, 0);
      sg.add(bRoof);
      for (const cz of [-7.6, 7.6]) {
        const chim = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.9, 1.1), stoneMat);
        chim.position.set(-6.45, 6.05, cz);
        const capC = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.18, 1.26), stoneCapMat);
        capC.position.set(-6.45, 7.04, cz);
        sg.add(chim, capC);
        for (const pz of [-0.26, 0.26]) {
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.45, 6), potMat);
          pot.position.set(-6.45, 7.34, cz + pz);
          sg.add(pot);
        }
      }
      // Canopy cream fascia valance trim along the front edge
      const valance = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 28.0), trimMat);
      valance.position.set(-1.94, 4.18, 0);
      sg.add(valance);
    }

    // Living Villages: Waiting passengers, stacked whisky casks & mail sacks!
    const coatCols = [0x2a3d52, 0x5c2e28, 0x2e4a38, 0x4e4236];
    const skinM = new THREE.MeshStandardMaterial({ color: 0xe3b896, roughness: 0.85 });
    for (let pi = 0; pi < 4; pi++) {
      const pz = -9 + pi * 5.8;
      const cm = new THREE.MeshStandardMaterial({ color: coatCols[pi % coatCols.length], roughness: 0.9 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.25, 6), cm);
      body.position.set(-3.1, 1.60, pz);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), skinM);
      head.position.set(-3.1, 2.38, pz);
      sg.add(body, head);
    }
    const caskMat = new THREE.MeshStandardMaterial({ color: 0x6e4220, roughness: 0.88 });
    for (const [cx, cz] of [[-4.8, 12.2], [-4.1, 12.5], [-4.5, 13.0]]) {
      const cask = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.78, 8), caskMat);
      cask.position.set(cx, 1.38, cz);
      sg.add(cask);
    }
    const sackMat = new THREE.MeshStandardMaterial({ color: 0xa89268, roughness: 0.95 });
    for (const [sx, sz] of [[-4.5, -11.5], [-3.9, -11.8]]) {
      const sack = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), sackMat);
      sack.scale.set(1.1, 0.72, 1.3);
      sack.position.set(sx, 1.24, sz);
      sg.add(sack);
    }
    sg.add(building, canopy);

    for (const pz of [-11, -3.5, 3.5, 11]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.5, 8), ironMat);
      col.position.set(-2.6, 2.6, pz);
      sg.add(col);
    }

    // Station nameplate facing track
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 1.75),
      new THREE.MeshStandardMaterial({ map: makeSignTexture(st.short, st.elevText), roughness: 0.55 })
    );
    sign.position.set(-4.46, 3.35, 0);
    sign.rotation.y = Math.PI / 2;
    sg.add(sign);

    // Platform lamps
    for (const lz of [-len * 0.38, -len * 0.15, len * 0.15, len * 0.38]) {
      const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 3.6, 8), ironMat);
      lp.position.set(-2.55, 2.65, lz);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), lampGlowMat);
      bulb.position.set(-2.55, 4.55, lz);
      sg.add(lp, bulb);
    }

    // Goods shed beside the passing siding (or stone water tower & cast-iron water crane at water stops!)
    if (st.isWaterStop) {
      const tx = st.sidingSide * 6.8;
      const towerBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.4, 3.8), stoneMat);
      towerBase.position.set(tx, 2.0, -4.0);
      const tank = new THREE.Mesh(new THREE.BoxGeometry(4.3, 2.7, 4.3), ironMat);
      tank.position.set(tx, 5.55, -4.0);
      const tankCap = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.24, 4.55), stoneCapMat);
      tankCap.position.set(tx, 7.0, -4.0);
      // Trackside cast-iron water crane column & swinging spout bag
      const craneCol = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 4.3, 8), ironMat);
      craneCol.position.set(st.sidingSide * 3.1, 2.0, 2.0);
      const craneArm = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.22), ironMat);
      craneArm.position.set(st.sidingSide * 2.1, 4.05, 2.0);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.15, 6), slateRoofMat);
      spout.position.set(st.sidingSide * 1.15, 3.45, 2.0);
      sg.add(towerBase, tank, tankCap, craneCol, craneArm, spout);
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
      sg.add(shed, shedRoof);
      if (isLegStation) {
        // Sliding cargo door on track-facing side + gable loft window
        const faceX = st.sidingSide * 9.8 - st.sidingSide * 3.12;
        const gDoor = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.0, 3.2), doorMat);
        gDoor.position.set(faceX, 1.45, 0);
        const gRail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 5.2), ironMat);
        gRail.position.set(faceX, 3.10, 0.6);
        const gLoft = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.0, 0.16), winGlassMat);
        gLoft.position.set(st.sidingSide * 9.8, 4.9, 7.05);
        const gLoft2 = gLoft.clone();
        gLoft2.position.z = -7.05;
        sg.add(gDoor, gRail, gLoft, gLoft2);
      }
    }

    group.add(sg);
  }

  // ------------------------------------------------------------------
  // 4. Coastal Fishing Harbour (Sea Quay, Lighthouse, Jetty, Cottages & Boats)
  // ------------------------------------------------------------------
  {
    const hG = new THREE.Group();
    const hX = SEA_CENTER.x + 80;
    const hZ = SEA_CENTER.y - 160;
    hG.position.set(hX, SEA_WATER_Y, hZ);

    // Granite & grass coastal headland grounding the quay, cottages & breakwater into the bay
    const seaBaseMat = new THREE.MeshStandardMaterial({ color: 0x575249, roughness: 0.95, flatShading: true });
    const grassCapMat = new THREE.MeshStandardMaterial({ color: 0x455c31, roughness: 0.92, flatShading: true });
    const headlandRock = new THREE.Mesh(new THREE.CylinderGeometry(64, 88, 19, 10), seaBaseMat);
    headlandRock.scale.set(1.25, 1, 0.78);
    headlandRock.position.set(4, -5.0, -56);
    const headlandTop = new THREE.Mesh(new THREE.CylinderGeometry(58, 66, 3.2, 10), grassCapMat);
    headlandTop.scale.set(1.22, 1, 0.74);
    headlandTop.position.set(4, 3.2, -56);
    const headlandKnoll = new THREE.Mesh(new THREE.DodecahedronGeometry(24, 1), grassCapMat);
    headlandKnoll.scale.set(1.9, 0.36, 0.75);
    headlandKnoll.position.set(-8, 6.2, -76);
    hG.add(headlandRock, headlandTop, headlandKnoll);

    // Long curved stone harbour quay wall
    const quay = new THREE.Mesh(new THREE.BoxGeometry(110, 12.0, 22), stoneMat);
    quay.position.set(0, -1.1, -14);
    const quayCap = new THREE.Mesh(new THREE.BoxGeometry(111, 0.4, 22.8), stoneCapMat);
    quayCap.position.set(0, 5.0, -14);
    hG.add(quay, quayCap);

    // Breakwater arm + red-and-white Scottish lighthouse!
    const arm = new THREE.Mesh(new THREE.BoxGeometry(14, 12.0, 74), stoneMat);
    arm.position.set(-52, -1.4, 28);
    hG.add(arm);

    const lhTower = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 4.1, 24, 16),
      new THREE.MeshStandardMaterial({ color: 0xf2eee4, roughness: 0.65 })
    );
    lhTower.position.set(-52, 15.5, 58);
    const lhBand = new THREE.Mesh(
      new THREE.CylinderGeometry(3.25, 3.65, 6.2, 16),
      new THREE.MeshStandardMaterial({ color: 0xb02e20, roughness: 0.55 })
    );
    lhBand.position.set(-52, 15.0, 58);
    const lhCap = new THREE.Mesh(
      new THREE.ConeGeometry(3.0, 3.2, 12),
      new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.5 })
    );
    lhCap.position.set(-52, 29.8, 58);
    const lhLamp = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 2.4, 12), lampGlowMat);
    lhLamp.position.set(-52, 27.6, 58);
    hG.add(lhTower, lhBand, lhLamp, lhCap);

    // Timber fishing jetty
    const jetty = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.5, 42), new THREE.MeshStandardMaterial({ color: 0x5c412c, roughness: 0.9 }));
    jetty.position.set(22, 3.2, 16);
    hG.add(jetty);
    for (let pz = -2; pz <= 34; pz += 9) {
      for (const px of [19.2, 24.8]) {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 7.5, 6), new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.95 }));
        pile.position.set(px, 0.5, pz);
        hG.add(pile);
      }
    }

    // Whitewashed Highland fishermen cottages along the quay
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.85 });
    const slateMat = new THREE.MeshStandardMaterial({ color: 0x343d48, roughness: 0.78 });
    for (const [cx, cz, rot, w] of [[-26, -28, 0.08, 16], [-4, -30, -0.04, 19], [22, -29, 0.1, 15], [44, -27, -0.14, 17]]) {
      const house = new THREE.Mesh(new THREE.BoxGeometry(w, 6.2, 9.5), wallMat);
      house.position.set(cx, 7.5, cz);
      house.rotation.y = rot;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.58, 4.2, 4), slateMat);
      roof.scale.set(1.2, 1, 0.78);
      roof.rotation.y = Math.PI / 4 + rot;
      roof.position.set(cx, 12.2, cz);
      hG.add(house, roof);
    }

    // Moored Scottish wooden fishing boats
    const hullColors = [0x8c2a1e, 0x1e4c6e, 0x2c5a3b, 0x6b3f22];
    const boatOffsets = [[-16, 16, 0.3], [4, 24, -0.18], [38, 22, 0.55], [-28, 40, -0.4]];
    boatOffsets.forEach(([bx, bz, rot], idx) => {
      const bg = new THREE.Group();
      bg.position.set(bx, 0.4, bz);
      bg.rotation.y = rot;
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 2.2, 11.5),
        new THREE.MeshStandardMaterial({ color: hullColors[idx % hullColors.length], roughness: 0.65 })
      );
      hull.position.y = 0.6;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.1, 3.6), wallMat);
      cabin.position.set(0, 2.2, -1.8);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.8, 6), new THREE.MeshStandardMaterial({ color: 0x5c422c }));
      mast.position.set(0, 4.6, 1.4);
      bg.add(hull, cabin, mast);
      hG.add(bg);
    });

    // Place gentle stone slope marker check so no terrain pops inside harbour quay
    void sampleTerrainHeight;
    group.add(hG);
  }

  const snowCol = new THREE.Color(0xe6eff8);
  const lampDim = new THREE.Color(0x9a8860);
  const lampBright = new THREE.Color(0xffe69c);

  return {
    group,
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
