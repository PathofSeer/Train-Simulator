import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { buildRoute, SPIRAL_CENTER } from '../src/world/routeData';
import { buildChunkGeometry, CHUNK_SIZE } from '../src/world/terrain';
import { isInsidePortalArch } from '../src/world/terrainMath';
import { QUALITY_PRESETS, type QualityTierId } from '../src/config/quality';
import { CameraRig } from '../src/app/cameraRig';
import { SteamPhysics } from '../src/train/physics';
import { LOCO_BOUNDS, WHEEL_SPIN_SIGN, DRIVER_WHEEL_X, BOGIE_WHEEL_X } from '../src/train/locomotive';
import { CONSIST_BOUNDS, CONSIST_AXLE_XSPAN, CONSIST_WHEEL_SPIN_SIGN } from '../src/train/consist';
import { HALF_GAUGE } from '../src/world/track';
import { CAB_LAYOUT_BOUNDS } from '../src/train/cab';

function sampleChunkSurfaceY(
  geo: THREE.BufferGeometry,
  segs: number,
  cx: number,
  cz: number,
  wx: number,
  wz: number
): number {
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const cell = CHUNK_SIZE / segs;
  const u = (wx - x0) / cell;
  const v = (wz - z0) / cell;
  const ix = Math.max(0, Math.min(segs - 1, Math.floor(u)));
  const iz = Math.max(0, Math.min(segs - 1, Math.floor(v)));
  const fu = u - ix;
  const fv = v - iz;
  const pos = geo.attributes.position;
  const stride = segs + 1;
  const y00 = pos.getY(iz * stride + ix);
  const y10 = pos.getY(iz * stride + ix + 1);
  const y01 = pos.getY((iz + 1) * stride + ix);
  const y11 = pos.getY((iz + 1) * stride + ix + 1);
  // Three.js PlaneGeometry quad triangulation diagonal connects (10)-(01)
  if (fu + fv <= 1) {
    return y00 + fu * (y10 - y00) + fv * (y01 - y00);
  }
  return y11 + (1 - fu) * (y01 - y11) + (1 - fv) * (y10 - y11);
}

test('zero triangulated terrain encroachments at rendered LOD 0 across all 4 tiers and non-spiral LOD 1/2', () => {
  const route = buildRoute();
  const p0 = route.sampleAtS(route.tunnel.lowerPortalS);
  const p1 = route.sampleAtS(route.tunnel.upperPortalS);
  const p0Into = p0.tan.clone().normalize();
  const p1Into = p1.tan.clone().negate().normalize();

  for (const qid of ['high', 'medium', 'low', 'mobile'] as QualityTierId[]) {
    const q = QUALITY_PRESETS[qid];
    for (const lod of [0, 1, 2] as const) {
      const segs = lod === 0 ? q.terrainHighSegs : lod === 1 ? q.terrainMidSegs : q.terrainLowSegs;
      const cache = new Map<string, THREE.BufferGeometry>();
      try {
        for (const smp of route.samples) {
          if (smp.inTunnel) continue;
          // Spiral approaches (vertices within 380m of Ben Kestrel center) are always inside the 3x3 LOD 0 carpet when nearby.
          const spDist = Math.hypot(smp.pos.x - SPIRAL_CENTER.x, smp.pos.z - SPIRAL_CENTER.y);
          const cellStep = CHUNK_SIZE / segs;
          if (lod > 0 && spDist < 380 + cellStep) continue;

          const cx = Math.floor(smp.pos.x / CHUNK_SIZE);
          const cz = Math.floor(smp.pos.z / CHUNK_SIZE);
          const k = `${cx},${cz}`;
          let geo = cache.get(k);
          if (!geo) {
            geo = buildChunkGeometry(route, cx, cz, segs, lod);
            cache.set(k, geo);
          }
          const my = sampleChunkSurfaceY(geo, segs, cx, cz, smp.pos.x, smp.pos.z);
          if (my > smp.pos.y - 0.15) {
            const cutByPortal =
              isInsidePortalArch(smp.pos.x, my, smp.pos.z, p0.pos, p0Into) ||
              isInsidePortalArch(smp.pos.x, my, smp.pos.z, p1.pos, p1Into);
            assert.ok(
              cutByPortal,
              `${qid} LOD${lod} terrain encroaches at s=${smp.s.toFixed(0)} (${smp.biome}): mesh=${my.toFixed(2)} vs track=${smp.pos.y.toFixed(2)}`,
            );
          }
        }
      } finally {
        for (const g of cache.values()) g.dispose();
      }
    }
  }
});

test('isInsidePortalArch opens both Ben Kestrel tunnel mouths while preserving roof and trackbed', () => {
  const route = buildRoute();
  for (const [label, s, sign] of [
    ['lower', route.tunnel.lowerPortalS, 1],
    ['upper', route.tunnel.upperPortalS, -1],
  ] as const) {
    const sp = route.sampleAtS(s);
    const into = sp.tan.clone().multiplyScalar(sign).normalize();
    // Mouth centerline inside arch opening -> cut out
    assert.equal(
      isInsidePortalArch(sp.pos.x + into.x * 5, sp.pos.y + into.y * 5 + 2.0, sp.pos.z + into.z * 5, sp.pos, into),
      true,
      `${label} portal mouth center should be cut out`,
    );
    // Mountain roof 12 m above track -> kept solid
    assert.equal(
      isInsidePortalArch(sp.pos.x + into.x * 5, sp.pos.y + into.y * 5 + 12.0, sp.pos.z + into.z * 5, sp.pos, into),
      false,
      `${label} portal roof must stay solid`,
    );
    // Trackbed below rails (-0.6 m) -> kept solid
    assert.equal(
      isInsidePortalArch(sp.pos.x + into.x * 5, sp.pos.y + into.y * 5 - 0.6, sp.pos.z + into.z * 5, sp.pos, into),
      false,
      `${label} portal trackbed must stay solid`,
    );
  }
});

test('Chase camera stays behind locomotive with zero teleport across tunnel portals and stations', () => {
  const route = buildRoute();
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  const coach = new THREE.Object3D();
  const basis = new THREE.Matrix4();

  for (const [label, s0, s1] of [
    ['lower_portal', route.tunnel.sStart - 40, route.tunnel.sStart + 50],
    ['upper_portal', route.tunnel.sEnd - 50, route.tunnel.sEnd + 50],
    ['braehead', 1580, 1700],
  ] as const) {
    const rig = new CameraRig(route, s0);
    rig.setMode('chase', s0);
    const phys = new SteamPhysics(s0).state;
    let prev: THREE.Vector3 | null = null;
    for (let s = s0; s <= s1; s += 18 / 60) {
      phys.s = s;
      const sp = route.sampleAtS(s);
      basis.makeBasis(sp.right, sp.up, sp.tan.clone().negate());
      rig.update(1 / 60, cam, sp, basis, phys, coach, false);
      if (prev) {
        const jump = cam.position.distanceTo(prev);
        assert.ok(jump < 2.5, `${label}: single-frame chase cam jump ${jump.toFixed(2)} m at s=${s.toFixed(1)}`);
      }
      prev = cam.position.clone();
      const forwardDot = cam.position.clone().sub(sp.pos).dot(sp.tan);
      assert.ok(forwardDot < 0, `${label}: chase cam flipped ahead of locomotive at s=${s.toFixed(1)}`);
      if (sp.inTunnel) {
        assert.ok(
          cam.position.y <= sp.pos.y + 6.0,
          `${label}: chase cam rose above tunnel ceiling (${(cam.position.y - sp.pos.y).toFixed(2)} m)`,
        );
      }
    }
  }
});

test('OpenGL +Y normals, grayscale roughness PNGs, and 7 unused terrain PNGs removed', () => {
  const texDir = path.resolve('public/assets/textures');
  const removed = [
    'grass_meadow_normal.png',
    'grass_meadow_roughness.png',
    'peat_moor_normal.png',
    'peat_moor_roughness.png',
    'granite_rock_roughness.png',
    'snow_alpine_normal.png',
    'snow_alpine_roughness.png',
  ];
  for (const name of removed) {
    assert.equal(fs.existsSync(path.join(texDir, name)), false, `Expected unused texture removed: ${name}`);
  }

  for (const roughName of ['loco_green_roughness.png', 'cast_iron_roughness.png']) {
    const buf = fs.readFileSync(path.join(texDir, roughName));
    // PNG IHDR color type sits at byte offset 25 (8 sig + 4 len + 4 'IHDR' + 4 w + 4 h + 1 depth)
    assert.equal(buf[25], 0, `${roughName}: expected grayscale PNG (colorType 0), got ${buf[25]}`);
  }

  const genSrc = fs.readFileSync(path.resolve('scripts/generate-pbr-textures.mjs'), 'utf8');
  assert.ok(genSrc.includes('const ny = dy;'), 'Expected OpenGL +Y normal generation (ny = dy)');
  assert.equal(genSrc.includes('const ny = -dy;'), false, 'Found legacy DirectX -Y normal flip (ny = -dy)');
});

test('forward wheel spin, standard-gauge wheel flange fit, and loco-tender-coach couplings', () => {
  assert.equal(WHEEL_SPIN_SIGN, -1);
  assert.equal(CONSIST_WHEEL_SPIN_SIGN, -1);

  // Inner flanges must sit inside standard gauge HALF_GAUGE (0.7175 m)
  const drvFlangeX = DRIVER_WHEEL_X - 0.16 * 0.42;
  const bogFlangeX = BOGIE_WHEEL_X - 0.13 * 0.42;
  const conFlangeX = CONSIST_AXLE_XSPAN * 0.48 - 0.052;
  assert.ok(drvFlangeX < HALF_GAUGE, `Driver flange (${drvFlangeX.toFixed(3)}) outside HALF_GAUGE (${HALF_GAUGE})`);
  assert.ok(bogFlangeX < HALF_GAUGE, `Bogie flange (${bogFlangeX.toFixed(3)}) outside HALF_GAUGE (${HALF_GAUGE})`);
  assert.ok(conFlangeX < HALF_GAUGE, `Consist flange (${conFlangeX.toFixed(3)}) outside HALF_GAUGE (${HALF_GAUGE})`);

  // Loco rear drawbar & fallplate reach solidly into tender front deck (3.35 m)
  const tenderCenter = (CONSIST_BOUNDS.tenderFrontOffsetM + CONSIST_BOUNDS.tenderRearOffsetM) * 0.5;
  const tenderFront = tenderCenter - CONSIST_BOUNDS.tenderLenM * 0.5;
  const tenderRear = tenderCenter + CONSIST_BOUNDS.tenderLenM * 0.5;
  assert.ok(LOCO_BOUNDS.rearDrawbarEndZ >= tenderFront, `Drawbar ends short of tender front ${tenderFront}`);
  assert.ok(LOCO_BOUNDS.fallplateEndZ >= tenderFront, `Fallplate ends short of tender front ${tenderFront}`);

  // Tender rear buffers meet Coach 0 front buffers head-to-head
  const tenderRearBuffer = tenderRear + 0.42;
  const coach0FrontBuffer = CONSIST_BOUNDS.coachStartCursorM - 0.23;
  assert.ok(
    Math.abs(tenderRearBuffer - coach0FrontBuffer) < 0.01,
    `Tender rear buffer (${tenderRearBuffer}) misaligned with Coach 0 front buffer (${coach0FrontBuffer})`,
  );
});

test('CAB_LAYOUT_BOUNDS maintains zero overlap between gauges, spectacles, manifold, sight glass, regulator, and whistle', () => {
  assert.ok(CAB_LAYOUT_BOUNDS.innerHalfWidth <= 1.34);

  const { gauges, spectacles, manifoldY, manifoldR, sightGlass, regulator, whistle, roofInnerCrownY } = CAB_LAYOUT_BOUNDS;
  for (let i = 0; i < gauges.length; i++) {
    for (let j = i + 1; j < gauges.length; j++) {
      const a = gauges[i];
      const b = gauges[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(
        dist >= a.r + b.r + 0.04,
        `Gauges ${a.id} and ${b.id} overlap or lack margin (${dist.toFixed(3)} < ${(a.r + b.r + 0.04).toFixed(3)})`,
      );
    }
    for (const sp of spectacles) {
      const dx = Math.abs(gauges[i].x - sp.x) - gauges[i].r;
      assert.ok(dx >= sp.rx, `Gauge ${gauges[i].id} encroaches spectacle oval horizontally`);
    }
  }

  const minGaugeBottom = Math.min(...gauges.map((g) => g.y - g.r));
  assert.ok(
    regulator.pivotY + regulator.armLen < minGaugeBottom,
    `Regulator sweep (${(regulator.pivotY + regulator.armLen).toFixed(3)}) overlaps gauges (${minGaugeBottom.toFixed(3)})`,
  );
  assert.ok(
    sightGlass.yMax < manifoldY - manifoldR,
    `Sight glass top (${sightGlass.yMax}) intersects copper manifold bottom (${(manifoldY - manifoldR).toFixed(3)})`,
  );
  assert.ok(whistle.anchorY <= roofInnerCrownY, 'Whistle anchor protrudes above cab roof');
  assert.ok(whistle.anchorZ > spectacles[1].z + 0.35, 'Whistle cord obstructs right spectacle window');
});
