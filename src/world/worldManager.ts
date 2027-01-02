import * as THREE from 'three';
import { QUALITY_PRESETS, type QualityPreset, type QualityTierId } from '../config/quality';
import type { Disposable } from '../core/lifecycle';
import type { CameraMode } from '../core/types';
import { buildRoute, createRouteSample, type BiomeId, type RouteData, type RouteSample } from './routeData';
import { snapShadowTargetToTexelGrid } from './shadowSnap';
import { disposeWorldTextures, loadWorldTextures, type WorldTextures } from './textures';
import { createTerrainSystem, type TerrainSystem } from './terrain';
import { buildTrackSystem, type TrackSystem } from './track';
import { buildStructures, type StructuresSystem } from './structures';
import { buildVegetationAndLineFurniture, type VegetationSystem } from './vegetation';
import { createAtmosphereSystem, type AtmosphereState, type AtmosphereSystem } from './atmosphere';
import { WeatherSystem, type WeatherState } from './weather';
import { expLerpFactor, wrapMod } from './noise';
import { PostProcessingPipeline } from './postProcessing';

export const BIOME_LABELS: Record<BiomeId, string> = {
  loch_shore: 'Loch Shore',
  pine_forest: 'Pine Forest',
  peat_moor: 'Peat Moor',
  spiral_tunnel: 'Spiral Rock Tunnel',
  snow_summit: 'Snowy Summit',
  harbour: 'Fishing Harbour',
};

export function createWorldRenderer(canvas: HTMLCanvasElement, qualityId: QualityTierId): THREE.WebGLRenderer {
  const q = QUALITY_PRESETS[qualityId];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: q.antialias, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = qualityId === 'high' || qualityId === 'medium';
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

export interface WorldUpdateContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderS: number;
  renderSp: RouteSample;
  speedMs: number;
  locoVelWorld: THREE.Vector3;
  cameraMode: CameraMode;
  isPaused: boolean;
  reducedMotion: boolean;
  auroraTarget: number;
}

export interface WorldUpdateResult {
  wx: WeatherState;
  atm: AtmosphereState;
}

/**
 * Owns the 20.44 km Highland world, PBR textures, lighting, sky/weather, spatial chunking,
 * texel-snapped directional shadows, and painterly HDR post-processing pipeline.
 */
export class WorldManager implements Disposable {
  public route!: RouteData;
  public textures: WorldTextures | null = null;
  public atmosphere!: AtmosphereSystem;
  public weather!: WeatherSystem;
  public terrain!: TerrainSystem;
  public track!: TrackSystem;
  public structures!: StructuresSystem;
  public vegetation!: VegetationSystem;

  public hemi!: THREE.HemisphereLight;
  public sun!: THREE.DirectionalLight;
  public fill!: THREE.DirectionalLight;
  public readonly fogColor = new THREE.Color(0xd6c4ba);
  public tunnelLightBlend = 0;

  private readonly post = new PostProcessingPipeline();
  private qualityId: QualityTierId = 'medium';
  private quality: QualityPreset = QUALITY_PRESETS.medium;
  private readonly tmpFogColor = new THREE.Color();
  private readonly snappedShadowTarget = new THREE.Vector3();
  private readonly scratchShadowSp = createRouteSample();

  public async init(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    qualityId: QualityTierId,
    isMobile: boolean,
    onProgress: (text: string, pct: number) => void,
  ): Promise<void> {
    this.qualityId = qualityId;
    this.quality = QUALITY_PRESETS[qualityId];

    scene.fog = new THREE.FogExp2(this.fogColor, this.quality.fogDensity);
    scene.background = this.fogColor;
    scene.environmentIntensity = 0.72;
    this.post.setup(renderer, scene, camera, qualityId, this.quality);

    onProgress('Loading verified local PBR textures…', 16);
    const textures = await loadWorldTextures(renderer);
    this.textures = textures;

    onProgress('Computing 20.4 km spline, banking & spiral tunnel…', 30);
    this.route = buildRoute();

    this.atmosphere = createAtmosphereSystem(textures.softSprite, isMobile ? 8 : 14);
    this.weather = new WeatherSystem(qualityId, textures.softSprite);
    scene.add(this.atmosphere.skyDome, this.atmosphere.sunShafts, this.weather.group);

    this.hemi = new THREE.HemisphereLight(0xadc2dc, 0x5c4c42, 1.05);
    this.sun = new THREE.DirectionalLight(0xffd2a1, 1.55);
    this.sun.position.copy(this.atmosphere.state.sunDir).multiplyScalar(180);
    this.sun.castShadow = renderer.shadowMap.enabled;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.near = 40;
    this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    const shD = qualityId === 'high' ? 54 : 48;
    this.sun.shadow.camera.left = -shD;
    this.sun.shadow.camera.right = shD;
    this.sun.shadow.camera.top = shD;
    this.sun.shadow.camera.bottom = -shD;
    this.fill = new THREE.DirectionalLight(0x9ac0e0, 0.62);
    this.fill.position.set(-800, 460, 950);
    scene.add(this.hemi, this.sun, this.sun.target, this.fill);

    onProgress('Sculpting chunked Highland biome terrain…', 46);
    this.terrain = createTerrainSystem(this.route, textures, this.atmosphere.state.sunDir, this.quality);
    scene.add(this.terrain.group);

    onProgress('Laying 20.4 km banked rails, sleepers & sidings…', 60);
    this.track = buildTrackSystem(this.route, textures);
    scene.add(this.track.group);

    onProgress('Raising stone viaducts, spiral tunnel & fishing harbour…', 72);
    this.structures = buildStructures(this.route, textures);
    scene.add(this.structures.group);

    onProgress('Planting Scots pine forests & telegraph lines…', 88);
    this.vegetation = buildVegetationAndLineFurniture(this.route, this.quality);
    scene.add(this.vegetation.group);
  }

  public warmAround(pos: THREE.Vector3, inTunnel: boolean, isDrone: boolean): void {
    this.tunnelLightBlend = inTunnel && !isDrone ? 1 : 0;
    this.terrain.update(pos, 0, this.quality);
    this.track.update(pos);
    this.vegetation.update(pos);
    this.structures.update(pos);
  }

  public update(dt: number, ctx: WorldUpdateContext): WorldUpdateResult {
    const { renderer, scene, camera, renderS, renderSp, speedMs, locoVelWorld, cameraMode, isPaused, reducedMotion, auroraTarget } = ctx;
    this.atmosphere.setAuroraOpacity(auroraTarget);

    const wx = this.weather.update(
      isPaused ? dt * 0.25 : dt,
      camera.position,
      speedMs,
      this.atmosphere.state.season,
      this.atmosphere.state.seasonSnowBias,
      renderSp.inTunnel,
      locoVelWorld,
    );
    const atm = this.atmosphere.update(
      isPaused ? dt * 0.15 : dt,
      camera.position,
      wx.rainAmount,
      wx.mistAmount,
      this.quality.fogDensity,
      renderSp.inTunnel,
    );

    const inDarkTunnel = renderSp.inTunnel && cameraMode !== 'drone';
    this.tunnelLightBlend = THREE.MathUtils.lerp(
      this.tunnelLightBlend,
      inDarkTunnel ? 1 : 0,
      expLerpFactor(4.5, dt),
    );
    const rawShadowTarget = this.route.sampleAtSInto(
      wrapMod(renderS - 32, this.route.totalLength),
      this.scratchShadowSp,
    ).pos;
    const shHalf = this.qualityId === 'high' ? 54 : 48;
    const shadowTarget = snapShadowTargetToTexelGrid(
      rawShadowTarget,
      atm.sunDir,
      shHalf,
      this.sun.shadow.mapSize.x,
      this.snappedShadowTarget,
    );
    this.sun.color.copy(atm.sunColor);
    this.sun.intensity = atm.sunIntensity * (1 - this.tunnelLightBlend * 0.96);
    this.sun.position.copy(shadowTarget).addScaledVector(atm.sunDir, 180);
    this.sun.target.position.copy(shadowTarget);
    this.sun.updateMatrixWorld();
    this.sun.target.updateMatrixWorld();
    this.sun.shadow.updateMatrices(this.sun);
    const shadowTex = renderer.shadowMap.enabled && this.sun.shadow.map?.depthTexture
      ? this.sun.shadow.map.depthTexture
      : null;
    this.terrain.setShadow(
      shadowTex,
      this.sun.shadow.matrix,
      shadowTex !== null && this.tunnelLightBlend < 0.85,
      1 / this.sun.shadow.mapSize.x,
    );
    const envTex = this.atmosphere.bakeEnvironment(renderer);
    if (envTex && scene.environment !== envTex) {
      scene.environment = envTex;
    }
    scene.environmentIntensity = THREE.MathUtils.lerp(0.72, 0.06, this.tunnelLightBlend);
    this.hemi.color.copy(atm.hemiSky);
    this.hemi.groundColor.copy(atm.hemiGround);
    this.hemi.intensity = atm.hemiIntensity * (1 - this.tunnelLightBlend * 0.90);
    this.fill.intensity = atm.fillIntensity * (1 - this.tunnelLightBlend * 0.92);
    renderer.toneMappingExposure = atm.exposure;

    this.post.update(dt, isPaused, atm.lampFactor, this.tunnelLightBlend, reducedMotion);

    this.structures.setAtmosphere(atm.lampFactor, wx.snowCover);
    this.track.setSnowCover(wx.snowCover);
    this.track.setRailWetness(wx.railWetness);
    this.vegetation.setSeasonAndWeather(atm.seasonFoliageTint, wx.snowCover, wx.windStrength, dt);

    const fog = scene.fog as THREE.FogExp2;
    const weatherFogBoost = 1 + wx.mistAmount * 0.65 + wx.rainAmount * 0.55 + wx.snowAmount * 0.72;
    const targetDensity = inDarkTunnel ? 0.0085 : atm.fogDensityBase * weatherFogBoost;
    const fogK = expLerpFactor(3, dt);
    fog.density = THREE.MathUtils.lerp(fog.density, targetDensity, fogK);
    this.tmpFogColor.copy(inDarkTunnel ? this.tmpFogColor.setHex(0x141210) : atm.fogColor);
    this.fogColor.lerp(this.tmpFogColor, fogK);
    scene.background = this.fogColor;
    this.terrain.setFog(this.fogColor, fog.density);
    this.terrain.setHeightFog(
      atm.heightFogBaseY,
      atm.heightFogFalloff,
      inDarkTunnel ? 0 : atm.heightFogDensity,
      atm.heightFogColor,
    );
    this.terrain.setAtmosphere(
      atm.sunDir,
      atm.sunColor,
      atm.hemiSky,
      atm.hemiGround,
      atm.waterDeep,
      atm.waterSky,
      atm.waterSun,
      atm.seasonGrassTint,
      atm.seasonPeatTint,
      wx.snowCover,
      atm.sunIntensity,
      atm.hemiIntensity,
    );

    this.terrain.update(camera.position, dt, this.quality);
    this.track.update(camera.position);
    this.vegetation.update(camera.position);
    this.structures.update(camera.position);

    return { wx, atm };
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
  ): void {
    this.post.render(renderer, scene, camera);
  }

  public applyQuality(
    id: QualityTierId,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
  ): void {
    this.qualityId = id;
    this.quality = QUALITY_PRESETS[id];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    const useShadows = id === 'high' || id === 'medium';
    renderer.shadowMap.enabled = useShadows;
    this.sun.castShadow = useShadows;
    const shD = id === 'high' ? 54 : 48;
    this.sun.shadow.camera.left = -shD;
    this.sun.shadow.camera.right = shD;
    this.sun.shadow.camera.top = shD;
    this.sun.shadow.camera.bottom = -shD;
    this.sun.shadow.camera.updateProjectionMatrix();
    camera.far = this.quality.cameraFar;
    camera.updateProjectionMatrix();
    const fog = scene.fog as THREE.FogExp2;
    fog.density = this.quality.fogDensity;
    this.terrain.setFog(this.fogColor, this.quality.fogDensity);
    this.weather.setQuality(id);
    this.post.setup(renderer, scene, camera, id, this.quality);
  }

  public handleResize(width: number, height: number, renderer: THREE.WebGLRenderer): void {
    this.post.resize(width, height, renderer.getPixelRatio());
  }

  public onContextRestored(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
  ): void {
    this.atmosphere?.invalidateEnvironment();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.applyQuality(this.qualityId, renderer, scene, camera);
    const envTex = this.atmosphere?.bakeEnvironment(renderer, true);
    if (envTex) scene.environment = envTex;
  }

  public getLandmarkAt(s: number): string {
    const spNow = this.route.sampleAtS(s);
    let landmark = BIOME_LABELS[spNow.biome];
    for (const st of this.route.stations) {
      if (Math.abs(st.s - s) < 160) landmark = st.name;
    }
    if (spNow.onBridge) {
      landmark = s < 8000 ? 'Glenmore Stone Viaduct' : 'Kestrel Gorge Viaduct';
    }
    return landmark;
  }

  public dispose(): void {
    this.terrain?.dispose();
    this.track?.dispose();
    this.structures?.dispose();
    this.vegetation?.dispose();
    this.weather?.dispose();
    this.atmosphere?.dispose();
    this.post.dispose();
    if (this.textures) {
      disposeWorldTextures(this.textures);
      this.textures = null;
    }
  }
}
