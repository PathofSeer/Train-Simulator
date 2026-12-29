import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRoute, createRouteSample, type RouteSample } from '../src/world/routeData';
import { expLerpFactor, lerpWrapped } from '../src/world/noise';
import { snapShadowTargetToTexelGrid } from '../src/world/shadowSnap';
import { disposeObject3D } from '../src/world/geometryMerge';
import { createTerrainSystem } from '../src/world/terrain';
import { createAtmosphereSystem } from '../src/world/atmosphere';
import { WeatherSystem } from '../src/world/weather';
import type { WorldTextures } from '../src/world/textures';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { buildLocomotive } from '../src/train/locomotive';
import { SteamParticleSystem } from '../src/train/steam';
import { ComfortTracker } from '../src/game/scoring';
import { CameraRig } from '../src/app/cameraRig';
import { QUALITY_PRESETS } from '../src/config/quality';

const NEUTRAL_DRIVER_INPUT: PhysicsInput = {
  mode: 'driver',
  easyLever: 0,
  regulator: 0,
  reverser: 0.55,
  brakeCmd: 0,
  sanders: false,
  damper: 0.55,
  injector: false,
  whistle: false,
  emergencyBrake: false,
};

function stubWorldTextures(): WorldTextures {
  const tex = () => new THREE.Texture();
  const pbr = () => ({ map: tex(), normalMap: tex(), roughnessMap: tex() });
  return {
    grass: { map: tex() },
    peat: { map: tex() },
    rock: { map: tex(), normalMap: tex() },
    snow: { map: tex() },
    ballast: pbr(),
    masonry: pbr(),
    sleeper: pbr(),
    locoGreen: pbr(),
    castIron: pbr(),
    agedBrass: pbr(),
    cabMahogany: pbr(),
    coachCrimson: pbr(),
    coachCream: pbr(),
    coalPile: pbr(),
    softSprite: new THREE.Texture() as THREE.CanvasTexture,
    smokeSprite: new THREE.Texture() as THREE.CanvasTexture,
  };
}

function assertSampleEqual(actual: RouteSample, expected: RouteSample, label: string): void {
  assert.equal(actual.s, expected.s, `${label}: s`);
  assert.deepEqual(actual.pos.toArray(), expected.pos.toArray(), `${label}: pos`);
  assert.deepEqual(actual.tan.toArray(), expected.tan.toArray(), `${label}: tan`);
  assert.deepEqual(actual.right.toArray(), expected.right.toArray(), `${label}: right`);
  assert.deepEqual(actual.up.toArray(), expected.up.toArray(), `${label}: up`);
  assert.deepEqual(actual.flatRight.toArray(), expected.flatRight.toArray(), `${label}: flatRight`);
  assert.equal(actual.grade, expected.grade, `${label}: grade`);
  assert.equal(actual.curvature, expected.curvature, `${label}: curvature`);
  assert.equal(actual.bankAngle, expected.bankAngle, `${label}: bankAngle`);
  assert.equal(actual.biome, expected.biome, `${label}: biome`);
  assert.equal(actual.inTunnel, expected.inTunnel, `${label}: inTunnel`);
  assert.equal(actual.onBridge, expected.onBridge, `${label}: onBridge`);
  assert.equal(actual.bridgeDepth, expected.bridgeDepth, `${label}: bridgeDepth`);
  assert.equal(actual.isStation, expected.isStation, `${label}: isStation`);
}

test('Mild-grade static hold prevents chatter, steeper grade/throttle breaks away, and ctor matches resetForLevelStart', () => {
  const route = buildRoute();
  const startS = route.stations[0].s;

  const constructed = new SteamPhysics(startS);
  const reset = new SteamPhysics(0);
  reset.resetForLevelStart(startS);

  for (const phys of [constructed, reset]) {
    assert.equal(phys.state.boilerPSI, 185);
    assert.equal(phys.state.fireboxTempF, 880);
    assert.equal(phys.state.cylinderCutoff, 0.55);
    assert.equal(phys.state.brakePipePSI, 90);
    assert.equal(phys.state.waterLevel, 78);
    assert.equal(phys.state.coalBed, 76);
  }
  assert.deepEqual(constructed.state, reset.state);

  const mildSample = createRouteSample();
  mildSample.s = startS;
  mildSample.grade = 0.001; // +0.10% leveled platform grade

  // Hold test in both Easy and Driver modes
  for (const input of [
    { ...NEUTRAL_DRIVER_INPUT, mode: 'easy' as const },
    NEUTRAL_DRIVER_INPUT,
  ]) {
    const p = new SteamPhysics(startS);
    for (let i = 0; i < 600; i++) {
      p.step(1 / 60, input, mildSample, route.totalLength);
      assert.equal(p.state.speedMs, 0, `${input.mode} tick ${i}: speedMs must remain 0`);
      assert.equal(p.state.accelMs2, 0, `${input.mode} tick ${i}: accelMs2 must remain 0`);
      assert.equal(p.state.distanceDrivenM, 0, `${input.mode} tick ${i}: distanceDrivenM must remain 0`);
      assert.ok(Math.abs(p.state.s - startS) < 1e-11, `${input.mode} tick ${i}: s drifted to ${p.state.s}`);
    }
  }

  // Steep grade breakaway (+1.5%, unbraked)
  const steepSample = createRouteSample();
  steepSample.s = startS;
  steepSample.grade = 0.015;
  const steepPhys = new SteamPhysics(startS);
  for (let i = 0; i < 60; i++) {
    steepPhys.step(1 / 60, NEUTRAL_DRIVER_INPUT, steepSample, route.totalLength);
  }
  assert.ok(Math.abs(steepPhys.state.speedMs) > 0.1, `Expected steep-grade breakaway, got ${steepPhys.state.speedMs}`);

  // Mild grade breakaway under throttle
  const throttlePhys = new SteamPhysics(startS);
  const throttleInput: PhysicsInput = { ...NEUTRAL_DRIVER_INPUT, regulator: 0.4, reverser: 0.55 };
  for (let i = 0; i < 60; i++) {
    throttlePhys.step(1 / 60, throttleInput, mildSample, route.totalLength);
  }
  assert.ok(throttlePhys.state.speedMs > 0.1, `Expected throttle breakaway, got ${throttlePhys.state.speedMs}`);
});

test('expLerpFactor and ComfortTracker are frame-rate invariant and lerpWrapped stays continuous across loop seam', () => {
  for (const rate of [3.5, 8.0]) {
    const exact = 1 - Math.exp(-rate);
    for (const hz of [30, 60, 120]) {
      let x = 0;
      const dt = 1 / hz;
      for (let i = 0; i < hz; i++) {
        x += (1 - x) * expLerpFactor(rate, dt);
      }
      assert.ok(Math.abs(x - exact) < 1e-10, `rate=${rate} hz=${hz}: got ${x}, expected ${exact}`);
    }
  }

  const runComfortProfile = (hz: number): number => {
    const tracker = new ComfortTracker();
    const dt = 1 / hz;
    const totalSteps = 4 * hz;
    // Prime at cruising state before applying a 4 s braking decel
    tracker.step(dt, 0, 12);
    for (let i = 1; i <= totalSteps; i++) {
      const t = i / totalSteps;
      const speedMPH = 12 - 8 * t; // 12 -> 4 MPH
      tracker.step(dt, -0.8, speedMPH);
    }
    return tracker.scorePct;
  };
  const c30 = runComfortProfile(30);
  const c60 = runComfortProfile(60);
  const c120 = runComfortProfile(120);
  assert.ok(Math.abs(c30 - c60) <= 1.5, `Comfort 30 Hz (${c30}) vs 60 Hz (${c60})`);
  assert.ok(Math.abs(c60 - c120) <= 1.5, `Comfort 60 Hz (${c60}) vs 120 Hz (${c120})`);
  assert.ok(Math.abs(c30 - c120) <= 1.5, `Comfort 30 Hz (${c30}) vs 120 Hz (${c120})`);

  const period = 20440.0;
  const fwd = lerpWrapped(20439.0, 1.0, 0.5, period);
  assert.ok(Math.abs(fwd) < 1e-9 || Math.abs(fwd - period) < 1e-9, `Forward wrap gave ${fwd}`);
  const bwd = lerpWrapped(1.0, 20439.0, 0.5, period);
  assert.ok(Math.abs(bwd) < 1e-9 || Math.abs(bwd - period) < 1e-9, `Backward wrap gave ${bwd}`);
  assert.equal(lerpWrapped(100, 110, 0.25, period), 102.5);
});

test('route.sampleAtSInto matches sampleAtS bit-for-bit and packed spatial hash matches brute force', () => {
  const route = buildRoute();
  const len = route.totalLength;
  const out = createRouteSample();

  const testSValues = [
    -125.4,
    -0.01,
    0,
    0.5,
    12.34,
    route.stations[0].s,
    route.stations[1].s,
    route.stations[2].s,
    route.stations[3].s,
    route.stations[4].s,
    route.viaducts[0].sStart,
    (route.viaducts[0].sStart + route.viaducts[0].sEnd) * 0.5,
    route.viaducts[0].sEnd,
    route.viaducts[1].sStart,
    route.viaducts[1].sEnd,
    route.tunnel.sStart - 5,
    route.tunnel.sStart + 50,
    (route.tunnel.sStart + route.tunnel.sEnd) * 0.5,
    route.tunnel.sEnd + 5,
    route.landmarks.deerS,
    route.landmarks.piperS,
    route.landmarks.ghostS,
    route.landmarks.summitS,
    len - 0.01,
    len + 12.5,
  ];

  for (const s of testSValues) {
    const ret = route.sampleAtSInto(s, out);
    assert.equal(ret, out, `sampleAtSInto(${s}) must return out in place`);
    assertSampleEqual(ret, route.sampleAtS(s), `s=${s}`);
  }

  const probeCoords: Array<[number, number]> = [
    [route.stations[0].s, 0],
    ...route.stations.slice(0, 5).map((st): [number, number] => {
      const sp = route.sampleAtS(st.s);
      return [sp.pos.x + 12, sp.pos.z - 8];
    }),
    // Tunnel region & negative quadrants
    (() => {
      const sp = route.sampleAtS((route.tunnel.sStart + route.tunnel.sEnd) * 0.5);
      return [sp.pos.x + 5, sp.pos.z + 5] as [number, number];
    })(),
    (() => {
      const sp = route.sampleAtS(route.tunnel.lowerPortalS + 100);
      return [sp.pos.x - 18, sp.pos.z + 10] as [number, number];
    })(),
    [-350, 1540],
    [-800, -400],
    [-1200, 900],
    [1550, -1650],
    [1720, 3160],
    [400, -900],
    [0, 0],
    [2500, 2500],
    [-2500, -2500],
    [route.sampleAtS(route.landmarks.summitS).pos.x - 35, route.sampleAtS(route.landmarks.summitS).pos.z + 25],
    [route.sampleAtS(route.landmarks.harbourS).pos.x + 28, route.sampleAtS(route.landmarks.harbourS).pos.z - 22],
    [route.sampleAtS(3500).pos.x + 90, route.sampleAtS(3500).pos.z - 60],
  ];
  probeCoords.shift(); // keep exact 20 coords
  // Add one more far off-track coordinate so total is 20
  probeCoords.push([-1900, 2600]);
  assert.equal(probeCoords.length, 20);

  const CELL = 120;
  for (const [wx, wz] of probeCoords) {
    const qcx = Math.floor(wx / CELL);
    const qcz = Math.floor(wz / CELL);
    let bruteAnyDist = Infinity;
    let bruteNonTunnelDist = Infinity;
    for (let i = 0; i < route.samples.length; i += 2) {
      const sp = route.samples[i];
      const scx = Math.floor(sp.pos.x / CELL);
      const scz = Math.floor(sp.pos.z / CELL);
      if (Math.abs(scx - qcx) > 1 || Math.abs(scz - qcz) > 1) continue;
      const d = Math.hypot(wx - sp.pos.x, wz - sp.pos.z);
      if (d < bruteAnyDist) bruteAnyDist = d;
      if (!sp.inTunnel && d < bruteNonTunnelDist) bruteNonTunnelDist = d;
    }

    const gotAny = route.getNearestAny(wx, wz);
    if (Number.isFinite(bruteAnyDist)) {
      assert.ok(
        Math.abs(gotAny.dist - bruteAnyDist) < 1e-6,
        `getNearestAny(${wx}, ${wz}): got ${gotAny.dist}, brute ${bruteAnyDist}`,
      );
    } else {
      assert.equal(gotAny.dist, Infinity, `getNearestAny(${wx}, ${wz}) expected Infinity outside 3x3 window`);
    }

    const gotNonTunnel = route.getNearestNonTunnel(wx, wz);
    if (Number.isFinite(bruteNonTunnelDist)) {
      assert.ok(gotNonTunnel.sample !== null, `getNearestNonTunnel(${wx}, ${wz}) expected sample`);
      assert.equal(gotNonTunnel.sample.inTunnel, false);
      assert.ok(
        Math.abs(gotNonTunnel.dist - bruteNonTunnelDist) < 1e-6,
        `getNearestNonTunnel(${wx}, ${wz}): got ${gotNonTunnel.dist}, brute ${bruteNonTunnelDist}`,
      );
    } else {
      assert.equal(gotNonTunnel.sample, null, `getNearestNonTunnel(${wx}, ${wz}) expected null outside 3x3 window`);
    }
  }
});

test('snapShadowTargetToTexelGrid aligns in light space and stabilizes sub-texel perturbations', () => {
  const sunDir = new THREE.Vector3(0.55, 0.35, -0.75).normalize();
  const frustumHalfExtent = 54;
  const mapSize = 2048;
  const texelWorldSize = (frustumHalfExtent * 2) / mapSize;

  const worldUp = new THREE.Vector3(0, 1, 0);
  const lightDir = sunDir.clone().normalize();
  const lightRight = new THREE.Vector3().crossVectors(worldUp, lightDir).normalize();
  const lightUp = new THREE.Vector3().crossVectors(lightDir, lightRight).normalize();

  const rawTarget = new THREE.Vector3(123.456, 24.789, -567.321);
  const out = new THREE.Vector3();
  const ret = snapShadowTargetToTexelGrid(rawTarget, sunDir, frustumHalfExtent, mapSize, out);
  assert.equal(ret, out);

  const rxUnits = out.dot(lightRight) / texelWorldSize;
  const uyUnits = out.dot(lightUp) / texelWorldSize;
  assert.ok(Math.abs(rxUnits - Math.round(rxUnits)) < 1e-9, `rx not integer texels: ${rxUnits}`);
  assert.ok(Math.abs(uyUnits - Math.round(uyUnits)) < 1e-9, `uy not integer texels: ${uyUnits}`);
  assert.ok(
    Math.abs(out.dot(lightDir) - rawTarget.dot(lightDir)) < 1e-9,
    'light-axis depth must be preserved',
  );

  // Align base center near texel center so small +/- 0.2 texel moves stay in the same cell
  const centered = out.clone();
  const perturbed = centered
    .clone()
    .addScaledVector(lightRight, texelWorldSize * 0.18)
    .addScaledVector(lightUp, -texelWorldSize * 0.17);
  const outPerturbed = new THREE.Vector3();
  snapShadowTargetToTexelGrid(perturbed, sunDir, frustumHalfExtent, mapSize, outPerturbed);
  assert.equal(outPerturbed.x, out.x);
  assert.equal(outPerturbed.y, out.y);
  assert.equal(outPerturbed.z, out.z);
});

test('GPU disposal helpers release owned resources and preserve shared textures', () => {
  const spy = <T extends { dispose(): void }>(obj: T): { count: () => number } => {
    let calls = 0;
    const orig = obj.dispose.bind(obj);
    obj.dispose = () => {
      calls++;
      orig();
    };
    return { count: () => calls };
  };

  // 1. disposeObject3D
  const group = new THREE.Group();
  const sharedTex = new THREE.Texture();
  const ownedMap = new THREE.Texture();
  const ownedUniformTex = new THREE.Texture();
  const meshGeo = new THREE.BoxGeometry(1, 1, 1);
  const instGeo = new THREE.PlaneGeometry(1, 1);
  const stdMat = new THREE.MeshStandardMaterial({ map: ownedMap, roughnessMap: sharedTex });
  const shaderMat = new THREE.ShaderMaterial({
    uniforms: { uOwned: { value: ownedUniformTex }, uShared: { value: sharedTex } },
  });
  const mesh = new THREE.Mesh(meshGeo, stdMat);
  const inst = new THREE.InstancedMesh(instGeo, shaderMat, 4);
  group.add(mesh, inst);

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

  // 2. TerrainSystem.dispose()
  const route = buildRoute();
  const stubTextures = stubWorldTextures();
  const sunDir = new THREE.Vector3(0.55, 0.24, -0.78).normalize();
  const terrain = createTerrainSystem(route, stubTextures, sunDir, QUALITY_PRESETS.low);
  terrain.update(route.samples[0].pos, 1 / 60, QUALITY_PRESETS.low);
  assert.ok(terrain.group.children.length > 2, 'Expected terrain chunks plus water planes');
  terrain.dispose();
  assert.equal(terrain.group.children.length, 0);

  // 3. AtmosphereSystem.dispose()
  const atmosphere = createAtmosphereSystem();
  assert.equal(atmosphere.sunShafts.children.length, 3);
  atmosphere.invalidateEnvironment();
  atmosphere.dispose();
  assert.equal(atmosphere.sunShafts.children.length, 0);

  // 4. WeatherSystem.dispose() & SteamParticleSystem.dispose()
  const sharedSmoke = new THREE.Texture() as THREE.CanvasTexture;
  const smokeSpy = spy(sharedSmoke);
  const weather = new WeatherSystem('low');
  const steam = new SteamParticleSystem(sharedSmoke, 'low');
  weather.dispose();
  steam.dispose();
  assert.equal(weather.group.children.length, 0);
  assert.equal(steam.group.children.length, 0);
  assert.equal(smokeSpy.count(), 0, 'SteamParticleSystem must not dispose shared smoke texture');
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
    assert.ok(rig.cabLeanBlendValue <= prev, `frame ${i}: blend must decrease monotonically`);
    prev = rig.cabLeanBlendValue;
  }
  assert.ok(rig.cabLeanBlendValue < 0.01, `Expected < 0.01 after 1 s, got ${rig.cabLeanBlendValue}`);

  assert.equal(rig.toggleCabLeanOut(), true);
  prev = rig.cabLeanBlendValue;
  for (let i = 0; i < 60; i++) {
    rig.update(1 / 60, cam, sp, basisMat, phys.state, dummyCoach, false);
    assert.ok(rig.cabLeanBlendValue >= prev, `frame ${i}: blend must increase monotonically`);
    prev = rig.cabLeanBlendValue;
  }
  assert.ok(rig.cabLeanBlendValue > 0.99, `Expected > 0.99 after 1 s, got ${rig.cabLeanBlendValue}`);
});

test('Locomotive valveGearGroup culls 28 meshes, skips updates when hidden, resyncs on reveal, and preserves shared textures', () => {
  const g = globalThis as { document?: unknown };
  const hadDoc = Object.prototype.hasOwnProperty.call(g, 'document');
  const prevDoc = g.document;
  g.document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`Unexpected element: ${tag}`);
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 0,
          textAlign: '',
          textBaseline: '',
          font: '',
          fillRect: () => {},
          strokeRect: () => {},
          fillText: () => {},
        }),
      };
    },
  };

  try {
    const stubTextures = stubWorldTextures();
    let sharedDisposeCalls = 0;
    const origDispose = stubTextures.locoGreen.map.dispose.bind(stubTextures.locoGreen.map);
    stubTextures.locoGreen.map.dispose = () => {
      sharedDisposeCalls++;
      origDispose();
    };

    const loco = buildLocomotive(stubTextures);
    const vg = loco.group.getObjectByName('walschaerts_valve_gear');
    assert.ok(vg, 'Expected walschaerts_valve_gear group inside loco.group');
    assert.equal(vg.visible, true);

    let meshCount = 0;
    let rodMesh: THREE.Mesh | null = null;
    vg.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        meshCount++;
        if (!rodMesh) rodMesh = obj as THREE.Mesh;
      }
    });
    assert.equal(meshCount, 28, `Expected 28 valve-gear meshes, found ${meshCount}`);
    assert.ok(rodMesh, 'Expected at least one rod mesh');
    const trackedRod: THREE.Mesh = rodMesh;

    loco.update(0.4, 0.5);
    const poseAt04Pos = trackedRod.position.clone();
    const poseAt04Rot = trackedRod.rotation.clone();

    loco.setValveGearVisible(false);
    assert.equal(vg.visible, false);
    loco.update(2.2, -0.35);
    assert.deepEqual(trackedRod.position.toArray(), poseAt04Pos.toArray(), 'Hidden valve gear must not update position');
    assert.equal(trackedRod.rotation.x, poseAt04Rot.x, 'Hidden valve gear must not update rotation');
    assert.equal(trackedRod.rotation.y, poseAt04Rot.y);
    assert.equal(trackedRod.rotation.z, poseAt04Rot.z);

    loco.setValveGearVisible(true);
    assert.equal(vg.visible, true);
    const moved = trackedRod.position.distanceTo(poseAt04Pos) > 1e-4
      || Math.abs(trackedRod.rotation.x - poseAt04Rot.x) > 1e-4;
    assert.ok(moved, 'Showing valve gear must immediately resync rod pose to latest wheelAngle/cutoff');

    loco.dispose();
    assert.equal(loco.group.children.length, 0);
    assert.equal(sharedDisposeCalls, 0, 'loco.dispose() must not dispose shared WorldTextures');
    origDispose();
  } finally {
    if (hadDoc) g.document = prevDoc;
    else delete g.document;
  }
});

