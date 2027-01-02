import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { buildRoute, LOCH_CENTER, SEA_CENTER } from '../src/world/routeData';
import {
  computeHeightFogFactor,
  computeShadowFrustumFade,
  computeWaterShoreline,
  sampleTerrainHeight,
} from '../src/world/terrainMath';
import { snapShadowTargetToTexelGrid } from '../src/world/shadowSnap';
import { disposeObject3D } from '../src/world/geometryMerge';
import { createTerrainSystem } from '../src/world/terrain';
import { createAtmosphereSystem } from '../src/world/atmosphere';
import { WeatherSystem } from '../src/world/weather';
import type { WorldTextures } from '../src/world/textures';
import {
  buildRailCrossSection,
  buildRailCrossSectionColors,
  computeTrackSurfaceState,
  HALF_GAUGE,
  RAIL_HEAD_COLOR_HEX,
  RAIL_WEB_COLOR_HEX,
} from '../src/world/track';
import {
  GROUND_COVER_MAX_DIST_M,
  GROUND_COVER_MIN_DIST_M,
  isGroundCoverAllowed,
} from '../src/world/vegetation';
import { collectHorizonMarkers } from '../src/world/operationsLogic';
import { CameraRig } from '../src/app/cameraRig';
import { QUALITY_PRESETS } from '../src/config/quality';
import { SteamPhysics } from '../src/train/physics';
import { BOGIE_WHEEL_X, buildLocomotive, DRIVER_WHEEL_X, LOCO_BOUNDS, WHEEL_SPIN_SIGN } from '../src/train/locomotive';
import { COACH_CONFIGS, CONSIST_AXLE_XSPAN, CONSIST_BOUNDS, CONSIST_WHEEL_SPIN_SIGN } from '../src/train/consist';
import { CAB_LAYOUT_BOUNDS } from '../src/train/cab';
import { SteamParticleSystem } from '../src/train/steam';
import { LOCO_CATALOG } from '../src/career/runs';
import { RAIL_JOINT_LEN_M } from '../src/audio/layers';
import {
  SPEED_ARC_MAX_DEG,
  SPEED_ARC_MIN_DEG,
  computeMobileHudLayout,
  computeSpeedArcAngles,
  selectPrimaryHudAlert,
  shouldCruiseAutoFade,
  type PrimaryAlertInput,
} from '../src/ui/hudGauges';

function stubWorldTextures(): WorldTextures {
  const tex = () => new THREE.Texture();
  const pbr = () => ({ map: tex(), normalMap: tex(), roughnessMap: tex() });
  return {
    grass: { map: tex() }, peat: { map: tex() }, rock: { map: tex(), normalMap: tex() }, snow: { map: tex() },
    ballast: pbr(), masonry: pbr(), sleeper: pbr(), locoGreen: pbr(), castIron: pbr(),
    agedBrass: pbr(), cabMahogany: pbr(), coachCrimson: pbr(), coachCream: pbr(), coalPile: pbr(),
    softSprite: new THREE.Texture() as THREE.CanvasTexture,
    smokeSprite: new THREE.Texture() as THREE.CanvasTexture,
  };
}

function makeAlertInput(overrides: Partial<PrimaryAlertInput> = {}): PrimaryAlertInput {
  return {
    fusiblePlugBlown: false, inScriptedLevel: true, dryCrownSec: 0, slipActive: false, sandersOn: false,
    criticalWater: false, waterGlassPct: 75, lowWaterWarn: false, lowAirWarn: false,
    activePromptText: null, mailApproachText: null, onboardingText: null, ...overrides,
  };
}

test('CameraRig clamps chase/trackside above terrain, blends cabLeanOut, and uses deterministic slipShake', () => {
  const route = buildRoute();
  const s = 4157;
  const sp = route.sampleAtS(s);
  const rig = new CameraRig(route, s);
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  const basis = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tan.clone().negate());
  const coach = new THREE.Object3D();
  const phys = new SteamPhysics(s).state;

  rig.setMode('chase', s);
  rig.lookPitch = 0.65;
  rig.update(1 / 60, cam, sp, basis, phys, coach, false);
  const chaseGround = sampleTerrainHeight(route, cam.position.x, cam.position.z);
  assert.ok(cam.position.y >= chaseGround + 1.79);

  rig.setMode('trackside', s);
  rig.update(1 / 60, cam, sp, basis, phys, coach, false);
  const tsGround = sampleTerrainHeight(route, cam.position.x, cam.position.z);
  assert.ok(cam.position.y >= tsGround + 1.79);

  rig.setMode('cab', s);
  phys.slipActive = true; phys.wheelSlip = 1;
  rig.update(1 / 60, cam, sp, basis, phys, coach, false);
  const outPos = cam.position.clone();
  assert.equal(rig.toggleCabLeanOut(), false);
  for (let i = 0; i < 60; i++) rig.update(1 / 60, cam, sp, basis, phys, coach, false);
  const inPos = cam.position.clone();
  assert.ok(outPos.distanceTo(inPos) > 0.6);

  const rigA = new CameraRig(route, s);
  const rigB = new CameraRig(route, s);
  const camA = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  const camB = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  rigA.update(1 / 60, camA, sp, basis, phys, coach, false);
  rigB.update(1 / 60, camB, sp, basis, phys, coach, false);
  assert.equal(camA.position.x, camB.position.x);
  assert.equal(camA.position.y, camB.position.y);
  assert.equal(camA.position.z, camB.position.z);
});

test('consist has 5 passenger carriages + 1 tender within British loading gauge and Cairn Moor platform', () => {
  assert.equal(COACH_CONFIGS.length, 5);
  assert.equal(CONSIST_BOUNDS.vehicleCount, 6);
  assert.ok(CONSIST_BOUNDS.coachWidth <= 2.82);
  assert.ok(CONSIST_BOUNDS.coachRoofMaxY <= 4.02);

  const tenderCenter = (CONSIST_BOUNDS.tenderFrontOffsetM + CONSIST_BOUNDS.tenderRearOffsetM) * 0.5;
  const tenderRear = tenderCenter + CONSIST_BOUNDS.tenderLenM * 0.5;
  assert.ok(CONSIST_BOUNDS.coachStartCursorM > tenderRear);

  let cursor = CONSIST_BOUNDS.coachStartCursorM;
  let rakeLen = 0;
  for (let i = 0; i < COACH_CONFIGS.length; i++) {
    const cfg = COACH_CONFIGS[i];
    assert.ok(cfg.len > 10 && cfg.len <= 14.5);
    rakeLen += cfg.len;
    cursor += cfg.len + CONSIST_BOUNDS.gangwayGapM;
  }
  assert.ok(Math.abs(rakeLen - CONSIST_BOUNDS.rakeLengthM) < 0.01);
  assert.equal(COACH_CONFIGS[COACH_CONFIGS.length - 1].isBrakeVan, true);

  const route = buildRoute();
  const minPlatformLen = Math.min(...route.stations.map((s) => s.platformLen));
  assert.ok(rakeLen + (COACH_CONFIGS.length - 1) * CONSIST_BOUNDS.gangwayGapM < minPlatformLen);
});

test('locomotive bounds respect British loading gauge, cab.ts interior clearance, and aligned particle anchors', () => {
  assert.ok(LOCO_BOUNDS.width <= 2.82);
  assert.ok(LOCO_BOUNDS.height <= 4.02);
  assert.ok(LOCO_BOUNDS.cabRoofMaxY <= 4.02);
  assert.ok(LOCO_BOUNDS.cabSideCenterX - LOCO_BOUNDS.cabSideThickness * 0.5 >= 1.34);
  assert.equal(LOCO_BOUNDS.wheelRadiusDrive, 0.915);
  assert.equal(LOCO_BOUNDS.wheelRadiusBogie, 0.48);
  assert.deepEqual([...LOCO_BOUNDS.axleZ], [-4.8, -2.75, -0.7]);
  assert.equal(LOCO_BOUNDS.crankRadius, 0.34);

  for (const a of [LOCO_BOUNDS.chimneyLocal, LOCO_BOUNDS.whistleLocal, LOCO_BOUNDS.safetyLocal, LOCO_BOUNDS.cylLeftLocal, LOCO_BOUNDS.cylRightLocal]) {
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z));
    assert.ok(a.z < 0 && a.z > -9.2);
  }
  assert.ok(LOCO_BOUNDS.chimneyLocal.y >= 3.98 && LOCO_BOUNDS.chimneyLocal.y <= 4.05);
  assert.ok(LOCO_BOUNDS.cylLeftLocal.x < 0 && LOCO_BOUNDS.cylRightLocal.x > 0);
  assert.equal(LOCO_BOUNDS.cylLeftLocal.x, -LOCO_BOUNDS.cylRightLocal.x);
});

test('LOCO_CATALOG livery palette uses true Brunswick Green for Highland No. 42 and distinct heritage paints', () => {
  assert.equal(LOCO_CATALOG.length, 4);
  const highland = LOCO_CATALOG.find((l) => l.id === 'highland42');
  assert.ok(highland);
  assert.equal(highland.boilerHex, 0x1e4d33);
  const uniqueHexes = new Set<number>();
  for (const spec of LOCO_CATALOG) {
    assert.ok(spec.boilerHex >= 0 && spec.boilerHex <= 0xffffff);
    uniqueHexes.add(spec.boilerHex);
  }
  assert.equal(uniqueHexes.size, 4);
});

test('track rail cross-section vertex colors differentiate railhead vs web and surface state is idempotent', () => {
  const cross = buildRailCrossSection(HALF_GAUGE, 0.072);
  const cols = buildRailCrossSectionColors();
  assert.equal(cross.length, cols.length);
  assert.equal(cross.length, 6);
  const headRef = new THREE.Color(RAIL_HEAD_COLOR_HEX);
  const webRef = new THREE.Color(RAIL_WEB_COLOR_HEX);
  const headLum = (cols[2][0] + cols[2][1] + cols[2][2]) / 3;
  const webLum = (cols[0][0] + cols[0][1] + cols[0][2]) / 3;
  assert.ok(headLum > webLum * 2.0);
  assert.ok(Math.abs(cols[2][0] - headRef.r) < 1e-4);
  assert.ok(Math.abs(cols[0][0] - webRef.r) < 1e-4);

  const dry = computeTrackSurfaceState(0, 0);
  const wet = computeTrackSurfaceState(0, 1);
  assert.ok(wet.railRoughness < dry.railRoughness);
  assert.ok(wet.ballastRoughness < dry.ballastRoughness);
  assert.ok(wet.sleeperRoughness < dry.sleeperRoughness);
  assert.deepEqual(computeTrackSurfaceState(0.8, 0.6), computeTrackSurfaceState(0.8, 0.6));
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
      if (prev) assert.ok(cam.position.distanceTo(prev) < 2.5, `${label}: jump at s=${s.toFixed(1)}`);
      prev = cam.position.clone();
      assert.ok(cam.position.clone().sub(sp.pos).dot(sp.tan) < 0, `${label}: flipped ahead at s=${s.toFixed(1)}`);
      if (sp.inTunnel) assert.ok(cam.position.y <= sp.pos.y + 6.0);
    }
  }
});

test('OpenGL +Y normals, grayscale roughness PNGs, and 7 unused terrain PNGs removed', () => {
  const texDir = path.resolve('public/assets/textures');
  for (const name of [
    'grass_meadow_normal.png', 'grass_meadow_roughness.png', 'peat_moor_normal.png',
    'peat_moor_roughness.png', 'granite_rock_roughness.png', 'snow_alpine_normal.png', 'snow_alpine_roughness.png',
  ]) assert.equal(fs.existsSync(path.join(texDir, name)), false);
  for (const roughName of ['loco_green_roughness.png', 'cast_iron_roughness.png']) {
    assert.equal(fs.readFileSync(path.join(texDir, roughName))[25], 0);
  }
  const genSrc = fs.readFileSync(path.resolve('scripts/generate-pbr-textures.mjs'), 'utf8');
  assert.ok(genSrc.includes('const ny = dy;'));
  assert.equal(genSrc.includes('const ny = -dy;'), false);
});

test('forward wheel spin, standard-gauge wheel flange fit, and loco-tender-coach couplings', () => {
  assert.equal(WHEEL_SPIN_SIGN, -1);
  assert.equal(CONSIST_WHEEL_SPIN_SIGN, -1);
  assert.ok(DRIVER_WHEEL_X - 0.16 * 0.42 < HALF_GAUGE);
  assert.ok(BOGIE_WHEEL_X - 0.13 * 0.42 < HALF_GAUGE);
  assert.ok(CONSIST_AXLE_XSPAN * 0.48 - 0.052 < HALF_GAUGE);

  const tenderCenter = (CONSIST_BOUNDS.tenderFrontOffsetM + CONSIST_BOUNDS.tenderRearOffsetM) * 0.5;
  const tenderFront = tenderCenter - CONSIST_BOUNDS.tenderLenM * 0.5;
  const tenderRear = tenderCenter + CONSIST_BOUNDS.tenderLenM * 0.5;
  assert.ok(LOCO_BOUNDS.rearDrawbarEndZ >= tenderFront);
  assert.ok(LOCO_BOUNDS.fallplateEndZ >= tenderFront);
  assert.ok(Math.abs(tenderRear + 0.42 - (CONSIST_BOUNDS.coachStartCursorM - 0.23)) < 0.01);
});

test('CAB_LAYOUT_BOUNDS maintains zero overlap between gauges, spectacles, manifold, sight glass, regulator, and whistle', () => {
  assert.ok(CAB_LAYOUT_BOUNDS.innerHalfWidth <= 1.34);
  const { gauges, spectacles, manifoldY, manifoldR, sightGlass, regulator, whistle, roofInnerCrownY } = CAB_LAYOUT_BOUNDS;
  for (let i = 0; i < gauges.length; i++) {
    for (let j = i + 1; j < gauges.length; j++) {
      const a = gauges[i];
      const b = gauges[j];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + 0.04);
    }
    for (const sp of spectacles) assert.ok(Math.abs(gauges[i].x - sp.x) - gauges[i].r >= sp.rx);
  }
  const minGaugeBottom = Math.min(...gauges.map((g) => g.y - g.r));
  assert.ok(regulator.pivotY + regulator.armLen < minGaugeBottom);
  assert.ok(sightGlass.yMax < manifoldY - manifoldR);
  assert.ok(whistle.anchorY <= roofInnerCrownY);
  assert.ok(whistle.anchorZ > spectacles[1].z + 0.35);
});

test('exterior locomotive and interior cab clearance envelopes stay nested cleanly', () => {
  assert.ok(LOCO_BOUNDS.width <= 2.82);
  assert.ok(LOCO_BOUNDS.height <= 4.02);
  assert.ok(LOCO_BOUNDS.cabRoofMaxY <= 4.02);
  assert.ok(LOCO_BOUNDS.cabSideCenterX - LOCO_BOUNDS.cabSideThickness * 0.5 >= 1.34);
  assert.ok(CAB_LAYOUT_BOUNDS.innerHalfWidth <= 1.34);
  assert.ok(CAB_LAYOUT_BOUNDS.innerHalfWidth < LOCO_BOUNDS.cabSideCenterX - LOCO_BOUNDS.cabSideThickness * 0.5);
});

test('cab windowsill stays low and lean-out camera has unobstructed exterior sightline to locomotive boiler and chimney', () => {
  assert.ok(CAB_LAYOUT_BOUNDS.sideWindowSillMaxY <= 2.48);
  for (const sp of CAB_LAYOUT_BOUNDS.spectacles) assert.ok(sp.rx >= 0.40 && sp.ry >= 0.35);
  assert.ok(CAB_LAYOUT_BOUNDS.whistle.anchorX < CAB_LAYOUT_BOUNDS.spectacles[1].x - 0.30);

  const route = buildRoute();
  const s = 1640;
  const sp = route.sampleAtS(s);
  const basis = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tan.clone().negate());
  const locoToWorld = (lx: number, ly: number, lz: number) => new THREE.Vector3(lx, ly, lz).applyMatrix4(basis).add(sp.pos);
  const coach = new THREE.Object3D();

  for (const [label, aspect] of [['desktop', 1280 / 720], ['mobile', 390 / 844]] as const) {
    const rig = new CameraRig(route, s);
    rig.setMode('cab', s);
    const cam = new THREE.PerspectiveCamera(60, aspect, 0.1, 200);
    rig.update(1 / 60, cam, sp, basis, new SteamPhysics(s).state, coach, true);
    cam.updateMatrixWorld(true);
    const pillarNdc = locoToWorld(1.415, 2.88, 0.22).project(cam);
    const boilerNdc = locoToWorld(0.84, 2.50, -3.0).project(cam);
    const chimneyNdc = locoToWorld(0.0, 3.90, -7.35).project(cam);
    assert.ok(boilerNdc.x > pillarNdc.x, `${label}: boiler occluded`);
    assert.ok(chimneyNdc.x > pillarNdc.x, `${label}: chimney occluded`);
    assert.ok(Math.abs(boilerNdc.x) < 0.95 && Math.abs(chimneyNdc.x) < 0.95, `${label}: out of viewport`);
  }
});

test('snapShadowTargetToTexelGrid aligns in light space and stabilizes sub-texel perturbations', () => {
  const sunDir = new THREE.Vector3(0.55, 0.35, -0.75).normalize();
  const texelWorldSize = (54 * 2) / 2048;
  const lightDir = sunDir.clone().normalize();
  const lightRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), lightDir).normalize();
  const lightUp = new THREE.Vector3().crossVectors(lightDir, lightRight).normalize();

  const rawTarget = new THREE.Vector3(123.456, 24.789, -567.321);
  const out = new THREE.Vector3();
  assert.equal(snapShadowTargetToTexelGrid(rawTarget, sunDir, 54, 2048, out), out);
  const rxUnits = out.dot(lightRight) / texelWorldSize;
  const uyUnits = out.dot(lightUp) / texelWorldSize;
  assert.ok(Math.abs(rxUnits - Math.round(rxUnits)) < 1e-9);
  assert.ok(Math.abs(uyUnits - Math.round(uyUnits)) < 1e-9);
  assert.ok(Math.abs(out.dot(lightDir) - rawTarget.dot(lightDir)) < 1e-9);

  const perturbed = out.clone().addScaledVector(lightRight, texelWorldSize * 0.18).addScaledVector(lightUp, -texelWorldSize * 0.17);
  const outPerturbed = new THREE.Vector3();
  snapShadowTargetToTexelGrid(perturbed, sunDir, 54, 2048, outPerturbed);
  assert.deepEqual(outPerturbed.toArray(), out.toArray());
});

test('GPU disposal helpers release owned resources and preserve shared textures', () => {
  const spy = <T extends { dispose(): void }>(obj: T) => {
    let calls = 0;
    const orig = obj.dispose.bind(obj);
    obj.dispose = () => { calls++; orig(); };
    return { count: () => calls };
  };

  const group = new THREE.Group();
  const sharedTex = new THREE.Texture();
  const ownedMap = new THREE.Texture();
  const ownedUniformTex = new THREE.Texture();
  const meshGeo = new THREE.BoxGeometry(1, 1, 1);
  const instGeo = new THREE.PlaneGeometry(1, 1);
  const stdMat = new THREE.MeshStandardMaterial({ map: ownedMap, roughnessMap: sharedTex });
  const shaderMat = new THREE.ShaderMaterial({ uniforms: { uOwned: { value: ownedUniformTex }, uShared: { value: sharedTex } } });
  const inst = new THREE.InstancedMesh(instGeo, shaderMat, 4);
  group.add(new THREE.Mesh(meshGeo, stdMat), inst);

  const sharedSpy = spy(sharedTex);
  const ownedMapSpy = spy(ownedMap);
  const ownedUniformSpy = spy(ownedUniformTex);
  const meshGeoSpy = spy(meshGeo);
  const instGeoSpy = spy(instGeo);
  const stdMatSpy = spy(stdMat);
  const shaderMatSpy = spy(shaderMat);
  const instSpy = spy(inst);

  disposeObject3D(group, { disposeTextures: true, sharedTextures: new Set([sharedTex]) });
  assert.equal(group.children.length, 0);
  assert.equal(meshGeoSpy.count(), 1);
  assert.equal(instGeoSpy.count(), 1);
  assert.equal(stdMatSpy.count(), 1);
  assert.equal(shaderMatSpy.count(), 1);
  assert.equal(instSpy.count(), 1);
  assert.equal(ownedMapSpy.count(), 1);
  assert.equal(ownedUniformSpy.count(), 1);
  assert.equal(sharedSpy.count(), 0);
  sharedTex.dispose();

  const route = buildRoute();
  const terrain = createTerrainSystem(route, stubWorldTextures(), new THREE.Vector3(0.55, 0.24, -0.78).normalize(), QUALITY_PRESETS.low);
  terrain.update(route.samples[0].pos, 1 / 60, QUALITY_PRESETS.low);
  assert.ok(terrain.group.children.length > 2);
  terrain.dispose();
  assert.equal(terrain.group.children.length, 0);

  const atmosphere = createAtmosphereSystem();
  assert.equal(atmosphere.sunShafts.children.length, 3);
  atmosphere.invalidateEnvironment();
  atmosphere.dispose();
  assert.equal(atmosphere.sunShafts.children.length, 0);

  const sharedSmoke = new THREE.Texture() as THREE.CanvasTexture;
  const smokeSpy = spy(sharedSmoke);
  const weather = new WeatherSystem('low');
  const steam = new SteamParticleSystem(sharedSmoke, 'low');
  weather.dispose();
  steam.dispose();
  assert.equal(weather.group.children.length, 0);
  assert.equal(steam.group.children.length, 0);
  assert.equal(smokeSpy.count(), 0);
  sharedSmoke.dispose();
});

test('CameraRig.toggleCabLeanOut transitions cabLeanBlend smoothly and monotonically', () => {
  const route = buildRoute();
  const startS = route.stations[0].s;
  const sp = route.sampleAtS(startS);
  const phys = new SteamPhysics(startS);
  const rig = new CameraRig(route, startS);
  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 2000);
  const basisMat = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tan.clone().negate());
  const dummyCoach = new THREE.Object3D();

  assert.equal(rig.cabLeanOut, true);
  assert.equal(rig.cabLeanBlendValue, 1);
  assert.equal(rig.toggleCabLeanOut(), false);
  let prev = rig.cabLeanBlendValue;
  for (let i = 0; i < 60; i++) {
    rig.update(1 / 60, cam, sp, basisMat, phys.state, dummyCoach, false);
    assert.ok(rig.cabLeanBlendValue <= prev);
    prev = rig.cabLeanBlendValue;
  }
  assert.ok(rig.cabLeanBlendValue < 0.01);

  assert.equal(rig.toggleCabLeanOut(), true);
  prev = rig.cabLeanBlendValue;
  for (let i = 0; i < 60; i++) {
    rig.update(1 / 60, cam, sp, basisMat, phys.state, dummyCoach, false);
    assert.ok(rig.cabLeanBlendValue >= prev);
    prev = rig.cabLeanBlendValue;
  }
  assert.ok(rig.cabLeanBlendValue > 0.99);
});

test('Locomotive valveGearGroup culls 28 meshes, skips updates when hidden, resyncs on reveal, and preserves shared textures', () => {
  const g = globalThis as { document?: unknown };
  const hadDoc = Object.prototype.hasOwnProperty.call(g, 'document');
  const prevDoc = g.document;
  g.document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`Unexpected element: ${tag}`);
      return {
        width: 0, height: 0,
        getContext: () => ({ fillStyle: '', strokeStyle: '', lineWidth: 0, textAlign: '', textBaseline: '', font: '', fillRect: () => {}, strokeRect: () => {}, fillText: () => {} }),
      };
    },
  };
  try {
    const stubTextures = stubWorldTextures();
    let sharedDisposeCalls = 0;
    const origDispose = stubTextures.locoGreen.map.dispose.bind(stubTextures.locoGreen.map);
    stubTextures.locoGreen.map.dispose = () => { sharedDisposeCalls++; origDispose(); };

    const loco = buildLocomotive(stubTextures);
    const vg = loco.group.getObjectByName('walschaerts_valve_gear');
    assert.ok(vg);
    assert.equal(vg.visible, true);

    let meshCount = 0;
    let rodMesh: THREE.Mesh | null = null;
    vg.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) { meshCount++; if (!rodMesh) rodMesh = obj as THREE.Mesh; }
    });
    assert.equal(meshCount, 28);
    assert.ok(rodMesh);
    const trackedRod: THREE.Mesh = rodMesh;

    loco.update(0.4, 0.5);
    const poseAt04Pos = trackedRod.position.clone();
    const poseAt04Rot = trackedRod.rotation.clone();

    loco.setValveGearVisible(false);
    assert.equal(vg.visible, false);
    loco.update(2.2, -0.35);
    assert.deepEqual(trackedRod.position.toArray(), poseAt04Pos.toArray());
    assert.equal(trackedRod.rotation.x, poseAt04Rot.x);

    loco.setValveGearVisible(true);
    assert.equal(vg.visible, true);
    assert.ok(trackedRod.position.distanceTo(poseAt04Pos) > 1e-4 || Math.abs(trackedRod.rotation.x - poseAt04Rot.x) > 1e-4);

    loco.dispose();
    assert.equal(loco.group.children.length, 0);
    assert.equal(sharedDisposeCalls, 0);
    origDispose();
  } finally {
    if (hadDoc) g.document = prevDoc; else delete g.document;
  }
});

test('computeHeightFogFactor pools mist in lochs/gorges, clears peaks, and suppresses inside tunnel', () => {
  assert.ok(computeHeightFogFactor(180, 400, 16, 0.028, 0.78) < 0.03);
  assert.ok(computeHeightFogFactor(8, 400, 16, 0.028, 0.78) > 0.30);
  assert.ok(computeHeightFogFactor(16, 400, 16, 0.028, 0.78) > 0.30);
  assert.equal(computeHeightFogFactor(16, 400, 16, 0.028, 0), 0);
});

test('computeWaterShoreline fades shore alpha to 0, foams shallow band, and drops foam in deep water', () => {
  assert.equal(computeWaterShoreline(0).alpha, 0);
  assert.equal(computeWaterShoreline(0).foam, 0);
  assert.equal(computeWaterShoreline(-1.2).alpha, 0);
  for (const d of [0.25, 0.5, 0.72]) {
    const s = computeWaterShoreline(d, 0.4);
    assert.ok(s.alpha > 0 && s.foam > 0);
  }
  const deep = computeWaterShoreline(6.0, 0.4);
  assert.equal(deep.foam, 0);
  assert.equal(deep.depthFactor, 1);
});

test('computeShadowFrustumFade returns 1.0 in center, 0.0 at outer border, and smoothly ramps at edges', () => {
  assert.equal(computeShadowFrustumFade(0.5, 0.5, 0.5), 1.0);
  assert.equal(computeShadowFrustumFade(0.01, 0.5, 0.5), 0.0);
  assert.equal(computeShadowFrustumFade(0.99, 0.5, 0.5), 0.0);
  assert.equal(computeShadowFrustumFade(0.5, 0.015, 0.5), 0.0);
  assert.equal(computeShadowFrustumFade(0.5, 0.985, 0.5), 0.0);
  assert.equal(computeShadowFrustumFade(0.5, 0.5, -0.05), 0.0);
  assert.equal(computeShadowFrustumFade(0.5, 0.5, 1.05), 0.0);
  const ramp = computeShadowFrustumFade(0.04, 0.5, 0.5);
  assert.ok(ramp > 0 && ramp < 1);
});

test('isGroundCoverAllowed rejects tunnels, viaducts, station platforms, water basins, and steep slopes', () => {
  const route = buildRoute();
  const midTun = route.sampleAtS((route.tunnel.sStart + route.tunnel.sEnd) * 0.5);
  assert.equal(isGroundCoverAllowed(route, midTun.pos.x + midTun.flatRight.x * 8, midTun.pos.z + midTun.flatRight.z * 8).ok, false);
  const p0 = route.sampleAtS(route.tunnel.lowerPortalS);
  assert.equal(isGroundCoverAllowed(route, p0.pos.x + p0.flatRight.x * 8, p0.pos.z + p0.flatRight.z * 8).ok, false);
  for (const v of route.viaducts) {
    const midV = route.sampleAtS((v.sStart + v.sEnd) * 0.5);
    assert.equal(isGroundCoverAllowed(route, midV.pos.x + midV.flatRight.x * 8, midV.pos.z + midV.flatRight.z * 8).ok, false);
  }
  for (const st of route.stations) {
    const sp = route.sampleAtS(st.s);
    assert.equal(isGroundCoverAllowed(route, sp.pos.x + sp.flatRight.x * 8, sp.pos.z + sp.flatRight.z * 8).ok, false);
  }
  assert.equal(isGroundCoverAllowed(route, LOCH_CENTER.x, LOCH_CENTER.y, 4.0, 0.05).ok, false);
  assert.equal(isGroundCoverAllowed(route, SEA_CENTER.x, SEA_CENTER.y, 1.0, 0.05).ok, false);

  let accepted = 0;
  for (let s = 2200; s < 3500; s += 80) {
    const sp = route.sampleAtS(s);
    if (sp.inTunnel || sp.onBridge || sp.isStation) continue;
    const tx = sp.pos.x + sp.flatRight.x * 9.0;
    const tz = sp.pos.z + sp.flatRight.z * 9.0;
    const chk = isGroundCoverAllowed(route, tx, tz);
    if (chk.ok) {
      accepted++;
      assert.equal(isGroundCoverAllowed(route, tx, tz, chk.y, 0.85).ok, false);
      assert.equal(isGroundCoverAllowed(route, sp.pos.x + sp.flatRight.x * (GROUND_COVER_MIN_DIST_M - 1.2), sp.pos.z + sp.flatRight.z * (GROUND_COVER_MIN_DIST_M - 1.2)).ok, false);
      assert.equal(isGroundCoverAllowed(route, sp.pos.x + sp.flatRight.x * (GROUND_COVER_MAX_DIST_M + 8.0), sp.pos.z + sp.flatRight.z * (GROUND_COVER_MAX_DIST_M + 8.0)).ok, false);
    }
  }
  assert.ok(accepted >= 4);
});

test('CameraRig kinesthetics: inertia pitch kick, 60-ft rail-joint jolt, dynamic FOV, and reducedMotion damping', () => {
  const route = buildRoute();
  const rig = new CameraRig(route, 1640);
  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.18, 2000);
  const coach = new THREE.Object3D();
  const sp = route.sampleAtS(1640);
  const basisMat = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tan.clone().negate());
  const phys = new SteamPhysics(1640).state;

  phys.accelMs2 = 2.0;
  for (let i = 0; i < 60; i++) rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  const accelDebug = rig.getKinestheticDebug();
  assert.ok(accelDebug.inertiaPitch > 0.008 && accelDebug.inertiaPitch <= 0.01801);

  phys.accelMs2 = -2.0;
  for (let i = 0; i < 60; i++) rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  assert.ok(rig.getKinestheticDebug().inertiaPitch < -0.01 && rig.getKinestheticDebug().inertiaPitch >= -0.02401);

  rig.resetKinesthetics(0);
  phys.absSpeedMPH = 45; phys.wheelTravelM = 1.0;
  rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  phys.wheelTravelM = RAIL_JOINT_LEN_M + 0.5;
  rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  assert.ok(Math.abs(rig.getKinestheticDebug().jointJoltPos) > 0.003);

  phys.absSpeedMPH = 60;
  for (let i = 0; i < 120; i++) rig.update(1 / 60, cam, sp, basisMat, phys, coach, false);
  assert.ok(cam.fov > 62.5 && cam.fov <= 64.05);

  const tunnelSp = route.sampleAtS(route.tunnel.sStart + 200);
  for (let i = 0; i < 120; i++) rig.update(1 / 60, cam, tunnelSp, basisMat, phys, coach, false);
  assert.ok(cam.fov < 56.5 && cam.fov >= 54.95);

  const rmRig = new CameraRig(route, 1640);
  const rmCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.18, 2000);
  phys.accelMs2 = 2.0;
  for (let i = 0; i < 60; i++) rmRig.update(1 / 60, rmCam, sp, basisMat, phys, coach, true);
  assert.ok(rmRig.getKinestheticDebug().inertiaPitch < accelDebug.inertiaPitch * 0.25);
});

test('Pure HUD helpers: Speed Arc angles, cruise auto-fade, mobile touch layout, and Horizon markers', () => {
  const safe = computeSpeedArcAngles(30, 35, 85);
  assert.ok(safe.speedDeg > SPEED_ARC_MIN_DEG && safe.speedDeg < safe.limitDeg);
  assert.equal(safe.dangerStartDeg, safe.limitDeg);
  assert.equal(safe.dangerEndDeg, SPEED_ARC_MAX_DEG);
  assert.equal(safe.overspeeding, false);

  const over = computeSpeedArcAngles(41, 35, 85);
  assert.equal(over.overspeeding, true);
  assert.ok(over.speedDeg > over.limitDeg);

  assert.equal(shouldCruiseAutoFade({ absSpeedMPH: 25, idleSec: 4.0, isPaused: false, pointerOverChrome: false, hasActiveWarning: false, hasActiveApproachOrPrompt: false }), true);
  assert.equal(shouldCruiseAutoFade({ absSpeedMPH: 7.5, idleSec: 5.0, isPaused: false, pointerOverChrome: false, hasActiveWarning: false, hasActiveApproachOrPrompt: false }), false);
  assert.equal(shouldCruiseAutoFade({ absSpeedMPH: 30, idleSec: 3.0, isPaused: false, pointerOverChrome: false, hasActiveWarning: false, hasActiveApproachOrPrompt: false }), false);
  assert.equal(shouldCruiseAutoFade({ absSpeedMPH: 30, idleSec: 6.0, isPaused: false, pointerOverChrome: true, hasActiveWarning: false, hasActiveApproachOrPrompt: false }), false);
  assert.equal(shouldCruiseAutoFade({ absSpeedMPH: 30, idleSec: 6.0, isPaused: false, pointerOverChrome: false, hasActiveWarning: true, hasActiveApproachOrPrompt: false }), false);
  assert.equal(shouldCruiseAutoFade({ absSpeedMPH: 30, idleSec: 6.0, isPaused: false, pointerOverChrome: false, hasActiveWarning: false, hasActiveApproachOrPrompt: true }), false);
  assert.equal(shouldCruiseAutoFade({ absSpeedMPH: 30, idleSec: 6.0, isPaused: true, pointerOverChrome: false, hasActiveWarning: false, hasActiveApproachOrPrompt: false }), false);

  const mob = computeMobileHudLayout(390, 844);
  assert.ok(mob.paddleW >= 44 && mob.actionBtnH >= 44);
  assert.equal(mob.speedArcSize, 112);
  assert.equal(mob.overlapsHorizontally, false);

  const route = buildRoute();
  const markers = collectHorizonMarkers({
    s: route.viaducts[0].sStart - 400,
    totalLength: route.totalLength,
    speedZones: [{ sStart: route.viaducts[0].sStart - 160, sEnd: route.viaducts[0].sEnd + 80, limitMPH: 35 }],
    defaultLimitMPH: 55,
    speedBonusMPH: 0,
    viaducts: route.viaducts,
    tunnelStartS: route.tunnel.sStart,
    upcomingSignal: { distanceM: 220, aspect: 'yellow' },
    signedDistToStationM: 900,
  });
  assert.ok(markers.some((m) => m.kind === 'speed_drop' && m.label === '▼35'));
  assert.ok(markers.some((m) => m.kind === 'viaduct'));
  assert.ok(markers.some((m) => m.kind === 'signal' && m.aspect === 'yellow'));
  assert.ok(markers.some((m) => m.kind === 'stop'));
});

test('selectPrimaryHudAlert returns at most one pill with strict critical priority order', () => {
  assert.equal(selectPrimaryHudAlert(makeAlertInput()), null);
  assert.equal(selectPrimaryHudAlert(makeAlertInput({ onboardingText: 'Depart' }))?.id, 'onboarding');
  assert.equal(selectPrimaryHudAlert(makeAlertInput({ onboardingText: 'Depart', mailApproachText: 'Mail Exchange' }))?.id, 'mail');
  assert.equal(selectPrimaryHudAlert(makeAlertInput({ onboardingText: 'Depart', mailApproachText: 'Mail Exchange', activePromptText: 'Watch viaduct limit' }))?.id, 'prompt');
  const lowAir = selectPrimaryHudAlert(makeAlertInput({ lowAirWarn: true, activePromptText: 'Watch viaduct limit' }));
  assert.equal(lowAir?.id, 'low_air'); assert.equal(lowAir?.isCritical, true);
  assert.equal(selectPrimaryHudAlert(makeAlertInput({ lowWaterWarn: true, lowAirWarn: true }))?.id, 'low_water');
  assert.equal(selectPrimaryHudAlert(makeAlertInput({ criticalWater: true, waterGlassPct: 8, lowWaterWarn: true, lowAirWarn: true }))?.id, 'crit_water');
  const slip = selectPrimaryHudAlert(makeAlertInput({ slipActive: true, sandersOn: false, criticalWater: true, waterGlassPct: 6, lowAirWarn: true }));
  assert.equal(slip?.id, 'wheelslip'); assert.match(slip?.text ?? '', /\[X\]/);
  assert.match(selectPrimaryHudAlert(makeAlertInput({ slipActive: true, sandersOn: true }))?.text ?? '', /SANDING RAILS/);
  assert.equal(selectPrimaryHudAlert(makeAlertInput({ dryCrownSec: 0.4, slipActive: true, criticalWater: true }))?.id, 'dry_crown');
  const plugLevel = selectPrimaryHudAlert(makeAlertInput({ fusiblePlugBlown: true, dryCrownSec: 8, slipActive: true }));
  assert.equal(plugLevel?.id, 'fusible_plug'); assert.ok(!/Tap Repair/.test(plugLevel?.text ?? ''));
  assert.match(selectPrimaryHudAlert(makeAlertInput({ fusiblePlugBlown: true, inScriptedLevel: false }))?.text ?? '', /Tap Repair/);
});
