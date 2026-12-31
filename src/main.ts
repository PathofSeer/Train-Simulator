import './styles.css';
import * as THREE from 'three';
import {
  QUALITY_PRESETS,
  detectDefaultQuality,
  detectIsMobile,
  type QualityTierId,
} from './config/quality';
import { buildRoute, createRouteSample, type BiomeId, type RouteData } from './world/routeData';
import { snapShadowTargetToTexelGrid } from './world/shadowSnap';
import { disposeWorldTextures, loadWorldTextures, type WorldTextures } from './world/textures';
import { createTerrainSystem, type TerrainSystem } from './world/terrain';
import { buildTrackSystem, type TrackSystem } from './world/track';
import { buildStructures, type StructuresSystem } from './world/structures';
import { buildVegetationAndLineFurniture, type VegetationSystem } from './world/vegetation';
import { RailwayOperations } from './world/operations';
import { collectHorizonMarkers } from './world/operationsLogic';
import { buildLocomotive, type LocomotiveRig } from './train/locomotive';
import { buildInteractiveCab, type CabControlId, type InteractiveCab } from './train/cab';
import { buildArticulatedConsist, type ArticulatedConsist } from './train/consist';
import { SteamParticleSystem } from './train/steam';
import { SteamPhysics } from './train/physics';
import { TrainControls } from './train/controls';
import { SteamAudioEngine } from './audio/index';
import { DrivingHud, type CameraMode } from './ui/hud';
import { PhotoModeOverlay } from './ui/photoMode';
import { LogbookModal } from './ui/logbook';
import { DepotModal } from './ui/depot';
import { RouteMapModal } from './ui/routeMap';
import { AccessibilityModal } from './ui/accessibility';
import { ResultsModal } from './ui/resultsModal';
import { PauseMenu } from './ui/pauseMenu';
import { CallumFireman, shouldShowCutoffTip } from './career/fireman';
import { HighlandMoments, type MomentsCallbacks } from './career/moments';
import { getFullLevelById, getNextFullLevel } from './game/levels/index';
import type { LevelDef } from './game/levelTypes';
import type { CareerRunDef, LocoSpec, UpgradeLevels } from './career/runs';
import { createAtmosphereSystem, type AtmosphereSystem } from './world/atmosphere';
import { WeatherSystem } from './world/weather';
import { clamp, expLerpFactor, lerp, lerpWrapped, wrapMod } from './world/noise';
import { formatMMSS } from './core/time';
import type { GameLifecycle } from './core/lifecycle';
import { CAM_ORDER, CameraRig } from './app/cameraRig';
import { InputBinder } from './app/inputBinder';
import { GameSession } from './app/session';
import { DevTools } from './app/devTools';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const FilmGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.16 },
    uSplitTone: { value: 0.08 },
    uGrain: { value: 0.018 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uSplitTone;
    uniform float uGrain;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));

      // Subtle 1936 travel-poster split-toning (cool slate shadows + warm cream highlights)
      vec3 shadowTint = vec3(0.86, 0.90, 1.06);
      vec3 hiTint = vec3(1.05, 1.01, 0.92);
      float toneMix = smoothstep(0.2, 0.75, luma);
      col = mix(col, col * mix(shadowTint, hiTint, toneMix), uSplitTone);

      // Subtle warm dark espresso vignette
      vec2 d = (vUv - 0.5) * vec2(1.15, 1.0);
      float vig = smoothstep(0.32, 0.88, dot(d, d) * 1.85);
      col = mix(col, col * vec3(0.28, 0.19, 0.14), vig * uVignette);

      // Ultra-fine animated monochrome film grain (zeroed when reducedMotion is enabled)
      if (uGrain > 0.0001) {
        float grain = fract(sin(dot(vUv * vec2(1280.0, 720.0) + fract(uTime * 17.3) * 137.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        col += grain * uGrain;
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
    }
  `,
};

const FIXED_DT = 1 / 60;
const MAX_PHYSICS_SUBSTEPS = 6;

const BIOME_LABELS: Record<BiomeId, string> = {
  loch_shore: 'Loch Shore',
  pine_forest: 'Pine Forest',
  peat_moor: 'Peat Moor',
  spiral_tunnel: 'Spiral Rock Tunnel',
  snow_summit: 'Snowy Summit',
  harbour: 'Fishing Harbour',
};

function setLoading(text: string, pct: number): void {
  const s = document.getElementById('loading-status');
  const f = document.getElementById('loading-fill');
  if (s) s.textContent = text;
  if (f) f.style.width = `${pct}%`;
}

/**
 * Top-level game orchestrator with explicit init / update(dt) / render / reset / destroy lifecycle.
 */
class HighlandSteamApp implements GameLifecycle {
  private readonly canvas: HTMLCanvasElement;
  private readonly isMobile: boolean;
  private readonly devMode: boolean;

  private qualityId: QualityTierId;
  private quality: (typeof QUALITY_PRESETS)[QualityTierId];

  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private composerRT: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private filmGradePass: ShaderPass | null = null;
  private postTime = 0;
  private scene!: THREE.Scene;
  private fogColor = new THREE.Color(0xd6c4ba);
  private camera!: THREE.PerspectiveCamera;
  private hemi!: THREE.HemisphereLight;
  private sun!: THREE.DirectionalLight;
  private fill!: THREE.DirectionalLight;

  private route!: RouteData;
  private atmosphere!: AtmosphereSystem;
  private weather!: WeatherSystem;
  private terrain!: TerrainSystem;
  private track!: TrackSystem;
  private structures!: StructuresSystem;
  private operations!: RailwayOperations;
  private vegetation!: VegetationSystem;
  private loco!: LocomotiveRig;
  private cab!: InteractiveCab;
  private consist!: ArticulatedConsist;
  private steam!: SteamParticleSystem;

  private physics!: SteamPhysics;
  private controls!: TrainControls;
  private audio!: SteamAudioEngine;
  private callum!: CallumFireman;
  private moments!: HighlandMoments;
  private session!: GameSession;
  private cameraRig!: CameraRig;
  private inputBinder!: InputBinder;
  private devTools!: DevTools;

  private hud!: DrivingHud;
  private photoMode!: PhotoModeOverlay;
  private logbook!: LogbookModal;
  private depot!: DepotModal;
  private routeMap!: RouteMapModal;
  private accessibility!: AccessibilityModal;
  private resultsModal!: ResultsModal;
  private pauseMenu!: PauseMenu;
  private momentCallbacks!: MomentsCallbacks;
  private pendingNextLevel: LevelDef | null = null;

  private textures: WorldTextures | null = null;
  private contextLost = false;
  private cabWhistlePull = 0;
  private tunnelLightBlend = 0;
  private isPaused = false;
  private reducedMotion = false;
  private physicsAccum = 0;
  private prevPoseS = 0;
  private prevPoseWheelAngle = 0;
  private prevPoseWheelTravel = 0;
  private prevPoseCabSway = 0;
  private prevSlipActive = false;
  private prevSafetyValve = false;
  private prevFusibleBlown = false;
  private prevBrakePipePSI = 90;
  private readonly captionCooldowns = new Map<string, number>();
  private rafId: number | null = null;
  private destroyed = false;
  private loaderTimer: number | null = null;
  private titleCurtainOpen = false;
  private titleCurtainEl: HTMLElement | null = null;
  private titleCurtainTimer: number | null = null;
  private onTitleKeyDown: ((e: KeyboardEvent) => void) | null = null;

  private readonly clock = new THREE.Clock();
  private readonly basisMat = new THREE.Matrix4();
  private readonly tmpNegTan = new THREE.Vector3();
  private readonly tmpFogColor = new THREE.Color();
  private readonly tmpToCam = new THREE.Vector3();
  private readonly locoVelWorld = new THREE.Vector3();
  private readonly snappedShadowTarget = new THREE.Vector3();
  private readonly scratchSpPre = createRouteSample();
  private readonly scratchRenderSp = createRouteSample();
  private readonly scratchShadowSp = createRouteSample();

  private fpsFrames = 0;
  private lastFpsTime = performance.now();
  private currentFps = 60;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isMobile = detectIsMobile();
    this.devMode = new URLSearchParams(window.location.search).get('dev') === '1';
    this.qualityId = detectDefaultQuality();
    this.quality = QUALITY_PRESETS[this.qualityId];
  }

  public async init(): Promise<void> {
    const qParam = new URLSearchParams(window.location.search).get('quality') as QualityTierId | null;
    if (qParam && qParam in QUALITY_PRESETS) {
      this.qualityId = qParam;
      this.quality = QUALITY_PRESETS[qParam];
    }

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.quality.antialias,
      powerPreference: 'high-performance',
    });
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = this.qualityId === 'high' || this.qualityId === 'medium';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(this.fogColor, this.quality.fogDensity);
    this.scene.background = this.fogColor;
    this.scene.environmentIntensity = 0.72;

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.18, this.quality.cameraFar);
    this.setupComposer();

    setLoading('Loading verified local PBR textures…', 16);
    const textures = await loadWorldTextures(this.renderer);
    this.textures = textures;

    setLoading('Computing 20.4 km spline, banking & spiral tunnel…', 30);
    this.route = buildRoute();

    this.atmosphere = createAtmosphereSystem(textures.softSprite, this.isMobile ? 8 : 14);
    this.weather = new WeatherSystem(this.qualityId, textures.softSprite);
    this.scene.add(this.atmosphere.skyDome, this.atmosphere.sunShafts, this.weather.group);

    this.hemi = new THREE.HemisphereLight(0xadc2dc, 0x5c4c42, 1.05);
    this.sun = new THREE.DirectionalLight(0xffd2a1, 1.55);
    this.sun.position.copy(this.atmosphere.state.sunDir).multiplyScalar(180);
    this.sun.castShadow = this.renderer.shadowMap.enabled;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.near = 40;
    this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    const shD = this.qualityId === 'high' ? 54 : 48;
    this.sun.shadow.camera.left = -shD;
    this.sun.shadow.camera.right = shD;
    this.sun.shadow.camera.top = shD;
    this.sun.shadow.camera.bottom = -shD;
    this.fill = new THREE.DirectionalLight(0x9ac0e0, 0.62);
    this.fill.position.set(-800, 460, 950);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill);

    setLoading('Sculpting chunked Highland biome terrain…', 46);
    this.terrain = createTerrainSystem(this.route, textures, this.atmosphere.state.sunDir, this.quality);
    this.scene.add(this.terrain.group);

    setLoading('Laying 20.4 km banked rails, sleepers & sidings…', 60);
    this.track = buildTrackSystem(this.route, textures);
    this.scene.add(this.track.group);

    setLoading('Raising stone viaducts, spiral tunnel & fishing harbour…', 72);
    this.structures = buildStructures(this.route, textures);
    this.scene.add(this.structures.group);

    setLoading('Erecting semaphores, speed boards & stopping zones…', 82);
    this.session = new GameSession(this.route);
    this.operations = new RailwayOperations(this.route, {
      load: () => this.session.getOperationsSaveData(),
      save: (d) => this.session.syncOperationsSaveData(d),
    });
    this.scene.add(this.operations.group);

    setLoading('Planting Scots pine forests & telegraph lines…', 88);
    this.vegetation = buildVegetationAndLineFurniture(this.route, this.quality);
    this.scene.add(this.vegetation.group);

    setLoading('Assembling Highland No. 42, valve gear, cab & carriages…', 94);
    this.loco = buildLocomotive(textures);
    this.consist = buildArticulatedConsist(textures);
    this.steam = new SteamParticleSystem(textures.smokeSprite, this.qualityId);
    this.scene.add(this.loco.group, this.consist.group, this.steam.group);

    const startS = this.route.stations[0].s;
    this.physics = new SteamPhysics(startS);
    this.syncPrevRenderPose();
    this.audio = new SteamAudioEngine();
    this.callum = new CallumFireman();
    this.moments = new HighlandMoments(this.route);
    this.scene.add(this.moments.group);
    this.cameraRig = new CameraRig(this.route, startS);

    this.initControlsAndCab(textures);
    this.initUiModals();

    this.hud.setActiveCamera(this.cameraRig.mode);
    this.hud.setCabLeanOut(this.cameraRig.cabLeanOut);
    this.reducedMotion = this.accessibility.settings.reducedMotion;
    this.callum.mode = this.accessibility.settings.firemanMode;
    this.applyControlCoreMode(this.accessibility.settings.proSteam, true);
    this.hud.setColorblindSignals(this.accessibility.settings.colorblindSignals);
    this.hud.setVisualCaptions(this.accessibility.settings.visualCaptions);
    this.routeMap.setColorblind(this.accessibility.settings.colorblindSignals);
    this.applyLocoAndUpgrades();

    const initParams = new URLSearchParams(window.location.search);
    const initialLevelId = initParams.get('level');
    const forceFreeRoam = initParams.get('freeroam') === '1';
    const hasBypassParam = initParams.get('dev') === '1'
      || initParams.has('s')
      || initParams.has('cam')
      || initParams.has('level')
      || forceFreeRoam;
    const initialLevel = initialLevelId
      ? getFullLevelById(initialLevelId)
      : (!this.devMode && !forceFreeRoam ? getFullLevelById('glenmore_stopper') : undefined);
    if (initialLevel) {
      this.startLevel(initialLevel, { silent: !hasBypassParam });
      if (!hasBypassParam) {
        this.openTitleCurtain(initialLevel);
      }
    } else {
      this.moments.configureForNormalPlay(
        this.atmosphere.state.season,
        this.weather.state.preset,
        this.atmosphere.state.timePreset,
      );
    }

    this.inputBinder = new InputBinder({
      canvas: this.canvas,
      camera: this.camera,
      renderer: this.renderer,
      cameraRig: this.cameraRig,
      hitTestCab: (r) => this.cab.hitTest(r),
      applyCabDrag: (id, dx, dy, phys) => this.cab.applyDrag(id, dx, dy, phys),
      getPhysicsState: () => this.physics.state,
      onUnlockAudio: () => this.audio.unlock(),
      onSetCameraMode: (m) => this.setCameraMode(m),
      onTogglePhoto: () => {
        if (!this.photoMode.isOpen) this.closeAllModals('photo');
        this.photoMode.toggle();
      },
      onToggleLogbook: () => {
        if (!this.logbook.isOpen) {
          this.closeAllModals('logbook');
          this.logbook.setFreeRoamConditions({
            timePreset: this.atmosphere.state.timePreset,
            season: this.atmosphere.state.season,
            weather: this.weather.state.preset,
          });
        }
        this.logbook.toggle(this.session.careerSave, this.operations.pounds);
      },
      onToggleDepot: () => {
        if (!this.depot.isOpen) this.closeAllModals('depot');
        this.depot.toggle(this.session.careerSave, this.operations.pounds);
      },
      onToggleMap: () => {
        if (!this.routeMap.isOpen) this.closeAllModals('map');
        this.routeMap.toggle();
      },
      onCloseModals: () => {
        if (this.titleCurtainOpen) return;
        const subOpen = this.photoMode.isOpen
          || this.logbook.isOpen
          || this.depot.isOpen
          || this.routeMap.isOpen
          || this.accessibility.isOpen
          || this.resultsModal.isOpen;
        if (subOpen) this.closeAllModals();
        else this.togglePauseMenu();
      },
      onToggleMinimalHud: () => {
        const on = this.hud.toggleMinimalMode();
        this.operations.showToast(
          on ? 'Minimal Cinema HUD — press U to restore' : 'Full HUD restored',
          'info',
          2.2,
        );
      },
      onCabLeanToggle: (leaning) => {
        this.hud.setCabLeanOut(leaning);
        this.showCabLeanToast(leaning);
      },
      onCabQuickTap: (id) => this.handleCabQuickTap(id),
      onCabWhistleRelease: () => {
        this.cabWhistlePull = 0;
        this.controls.uiWhistleHeld = false;
        this.controls.setWhistle(false);
      },
      onHoverTip: (tip, x, y) => this.hud.setFloatingTip(tip, x, y),
      onHoverControl: (id) => this.cab.setHoveredControl(id),
      isPaused: () => this.isPaused,
      isLookAllowedWhenPaused: () => this.photoMode.isOpen,
      onResize: (w, h) => this.resizeComposer(w, h),
    });

    this.devTools = new DevTools({
      devMode: this.devMode,
      renderer: this.renderer,
      route: this.route,
      physics: this.physics,
      controls: this.controls,
      atmosphere: this.atmosphere,
      weather: this.weather,
      cameraRig: this.cameraRig,
      getFps: () => this.currentFps,
      onSetCameraMode: (m) => this.setCameraMode(m),
      onAfterJump: () => {
        this.physicsAccum = 0;
        this.syncPrevRenderPose();
      },
    });

    // Warm initial chunks around Braehead Halt before dismissing loader
    const startSmp = this.route.sampleAtS(startS);
    this.terrain.update(startSmp.pos, 0, this.quality);
    this.track.update(startSmp.pos);
    this.vegetation.update(startSmp.pos);
    this.structures.update(startSmp.pos);
    setLoading('Highland No. 42 steaming — all aboard!', 100);
    this.loaderTimer = window.setTimeout(() => {
      document.getElementById('loading-overlay')?.classList.add('hidden');
    }, 260);

    this.rafId = requestAnimationFrame(this.loop);
  }

  private initControlsAndCab(textures: Awaited<ReturnType<typeof loadWorldTextures>>): void {
    this.cab = buildInteractiveCab(textures, {
      onRegulator: (v) => {
        if (this.controls.mode === 'easy') this.controls.easyLever = v > 0.02 ? v : 0;
        else {
          if (v > 0) this.controls.emergencyBrake = false;
          this.controls.regulator = v;
        }
      },
      onReverser: (v) => {
        if (!this.accessibility.settings.proSteam) {
          this.accessibility.setProSteam(true);
          this.operations.showToast('Pro Steam enabled — manual Reverser & Damper active.', 'info', 3.0);
        }
        this.controls.reverser = v;
      },
      onBrake: (v) => {
        if (this.controls.mode === 'easy') this.controls.easyLever = -v;
        else {
          if (v < 0.95) this.controls.emergencyBrake = false;
          this.controls.brakeCmd = v;
        }
      },
      onDamper: (v) => {
        if (!this.accessibility.settings.proSteam) {
          this.accessibility.setProSteam(true);
          this.operations.showToast('Pro Steam enabled — manual Reverser & Damper active.', 'info', 3.0);
        }
        this.controls.damper = v;
      },
      onSanderToggle: () => {
        this.controls.uiSandersOn = !this.controls.uiSandersOn;
        this.controls.sanders = this.controls.uiSandersOn;
        this.audio.playLeverClank(1.18);
      },
      onInjectorToggle: () => {
        this.controls.injector = !this.controls.injector;
        this.audio.playLeverClank(0.92);
      },
      onWhistle: (pullDepth) => {
        this.audio.unlock();
        this.cabWhistlePull = pullDepth;
        this.controls.uiWhistleHeld = pullDepth > 0.04;
        this.controls.setWhistle(pullDepth > 0.04);
      },
      onLeverClank: (pitch) => {
        this.audio.unlock();
        this.audio.playLeverClank(pitch);
      },
      onFireboxShovel: () => this.controls.triggerShovelCoal(),
      onHoverTip: (tip, x, y) => this.hud.setFloatingTip(tip, x, y),
    });
    this.loco.group.add(this.cab.group);

    this.controls = new TrainControls({
      onShovelCoal: () => {
        this.audio.unlock();
        this.audio.playShovelCoal();
        const prevPrime = this.physics.state.primeFireCount;
        const overfired = this.physics.shovelCoal(18);
        this.cab.triggerShovelAnimation();
        this.steam.triggerCoalSoot();
        if (overfired) {
          this.operations.showToast('Overfired! Green coal cools the bright fire — wait a few seconds.', 'warn', 3.4);
          this.sayCallum('Easy on the shovel! Wait till the bed drops below 82% so you don’t smother the bright fire.');
        } else if (this.physics.state.primeFireCount > prevPrime) {
          this.operations.showToast('PRIME FIRE! +Steam surge for 8 s', 'good', 2.8);
        } else {
          this.operations.showToast('Coal shovelled into firebox!', 'info', 2.2);
        }
      },
      onModeChange: (mode) => {
        this.hud.setModeVisual(mode, this.callum.mode);
        if (mode === 'driver' && this.controls.modernCore) {
          this.operations.showToast('Modern Core — 5 controls active (auto cutoff & damper, real slip).', 'info', 3.0);
        } else if (mode === 'easy') {
          this.operations.showToast('Easy Mode — single lever & auto-fireman active.', 'info', 3.0);
        } else {
          const desc = this.callum.mode === 'assisting'
            ? 'Pro Steam + Callum — full levers while Callum tends fire & water.'
            : this.callum.mode === 'off'
              ? 'Pro Steam (No AI) — full manual controls, Callum silent.'
              : 'Pro Steam Manual — manual Reverser, Damper, Coal & Injector.';
          this.operations.showToast(desc, 'info', 3.2);
        }
      },
      onModeCycle: () => this.cycleDrivingMode(),
      onWhistleStart: () => this.audio.unlock(),
    });
  }

  private applyControlCoreMode(proSteam: boolean, silent = false): void {
    const prevCore = this.controls.modernCore;
    this.controls.modernCore = !proSteam;
    if (this.controls.mode !== 'driver') {
      const prevCb = silent;
      this.controls.mode = 'driver';
      if (this.controls.easyLever > 0.04) {
        this.controls.regulator = clamp((this.controls.easyLever - 0.04) / 0.96, 0, 1);
        this.controls.brakeCmd = 0;
      } else if (this.controls.easyLever < -0.04) {
        this.controls.regulator = 0;
        this.controls.brakeCmd = clamp((-this.controls.easyLever - 0.04) / 0.96, 0, 1);
      }
      if (!prevCb) this.hud.setModeVisual('driver', this.callum.mode);
    }
    this.hud.setModeVisual(this.controls.mode, this.callum.mode);
    if (!silent && prevCore === proSteam) {
      this.operations.showToast(
        proSteam
          ? 'Pro Steam enabled — manual Reverser & Damper unlocked.'
          : 'Modern Core active — auto cutoff & damper, real slip & resources.',
        'info',
        3.0,
      );
    }
  }

  private cycleDrivingMode(): void {
    if (!this.accessibility.settings.proSteam) {
      this.accessibility.setFiremanMode('assisting');
      this.accessibility.setProSteam(true);
      this.operations.showToast('Pro Steam + Callum — manual levers with fireman assist.', 'info', 3.2);
    } else if (this.callum.mode === 'assisting') {
      this.accessibility.setFiremanMode('advisory');
      this.hud.setModeVisual('driver', 'advisory');
      this.operations.showToast('Pro Steam Manual — Callum advisory only; full Mastery bonus active.', 'info', 3.2);
    } else {
      this.accessibility.setProSteam(false);
      this.operations.showToast('Modern Core — 5-control driving (auto cutoff & damper).', 'info', 3.0);
    }
  }

  private closeAllModals(except?: 'photo' | 'logbook' | 'depot' | 'map' | 'access' | 'results' | 'pause'): void {
    if (except !== 'photo' && this.photoMode.isOpen) this.photoMode.setOpen(false);
    if (except !== 'logbook' && this.logbook.isOpen) this.logbook.setOpen(false);
    if (except !== 'depot' && this.depot.isOpen) this.depot.setOpen(false);
    if (except !== 'map' && this.routeMap.isOpen) this.routeMap.setOpen(false);
    if (except !== 'access' && this.accessibility.isOpen) this.accessibility.setOpen(false);
    if (except !== 'results' && this.resultsModal.isOpen) this.resultsModal.setOpen(false);
    if (except !== 'pause' && this.pauseMenu.isOpen) this.pauseMenu.setOpen(false);
  }

  private togglePauseMenu(): void {
    if (this.titleCurtainOpen) return;
    if (!this.pauseMenu.isOpen) {
      this.closeAllModals('pause');
      this.pauseMenu.setContext({
        legTitle: this.session.activeLevelDef?.title ?? null,
        pounds: this.operations.pounds,
        proSteam: this.accessibility.settings.proSteam,
      });
    }
    this.pauseMenu.toggle();
  }

  private syncPausedState(): void {
    this.isPaused = this.contextLost
      || this.titleCurtainOpen
      || this.photoMode.isOpen
      || this.logbook.isOpen
      || this.depot.isOpen
      || this.resultsModal.isOpen
      || this.routeMap.isOpen
      || this.accessibility.isOpen
      || this.pauseMenu.isOpen;
    this.controls?.setPaused(this.isPaused);
    this.audio?.setPaused(this.isPaused);
  }

  private openTitleCurtain(level: LevelDef): void {
    this.titleCurtainOpen = true;
    document.body.classList.add('title-curtain-active');
    this.cameraRig.startTitleOrbit();
    this.syncPausedState();

    const el = document.createElement('div');
    el.id = 'title-curtain';
    el.innerHTML = `
      <div class="tc-lockup">
        <div class="tc-eyebrow">1936 • Caledonian Highland Division</div>
        <h1 class="tc-title">HIGHLAND STEAM <span>1936</span></h1>
        <p class="tc-tagline">Read the line. Nurse the engine. Land the stop.</p>
        <div class="tc-actions">
          <button id="btn-title-start" class="brass-btn tc-primary" type="button">All Aboard — ${level.title}</button>
          <button id="btn-title-freeroam" class="tc-secondary" type="button">Free Roam</button>
        </div>
      </div>
    `;
    document.body.appendChild(el);
    this.titleCurtainEl = el;

    el.querySelector('#btn-title-start')?.addEventListener('click', () => {
      this.dismissTitleCurtain('start', level);
    });
    el.querySelector('#btn-title-freeroam')?.addEventListener('click', () => {
      this.dismissTitleCurtain('freeroam', level);
    });

    const onKey = (e: KeyboardEvent) => {
      if (!this.titleCurtainOpen || e.repeat) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.dismissTitleCurtain('start', level);
      }
    };
    this.onTitleKeyDown = onKey;
    window.addEventListener('keydown', onKey);
  }

  private dismissTitleCurtain(action: 'start' | 'freeroam', level: LevelDef): void {
    if (!this.titleCurtainOpen) return;
    this.titleCurtainOpen = false;
    document.body.classList.remove('title-curtain-active');
    if (this.onTitleKeyDown) {
      window.removeEventListener('keydown', this.onTitleKeyDown);
      this.onTitleKeyDown = null;
    }
    const el = this.titleCurtainEl;
    if (el) {
      el.classList.add('dismissed');
      this.titleCurtainTimer = window.setTimeout(() => {
        el.remove();
        if (this.titleCurtainEl === el) this.titleCurtainEl = null;
        this.titleCurtainTimer = null;
      }, this.reducedMotion ? 10 : 520);
    }

    // Unpause BEFORE unlocking Web Audio so AudioContext resumes immediately on this user gesture
    this.syncPausedState();
    this.audio.unlock();
    this.cameraRig.dismissTitleOrbit(this.reducedMotion);

    if (action === 'start') {
      this.operations.showToast(`${level.title} — Booked ${formatMMSS(level.bookedTimeSec)}`, 'good', 4.0);
      this.sayCallum(level.briefCallout ?? `Morning, driver! ${level.title} — ${level.subtitle}. Mind the speed boards and land a smooth stop!`);
    } else {
      this.exitLevelToFreeRoam();
      this.operations.showToast('Free Roam — 20.4 km Highland loop open.', 'info', 3.0);
    }
  }

  private initUiModals(): void {
    const syncPause = () => this.syncPausedState();

    this.momentCallbacks = {
      onSpeak: (line) => this.sayCallum(line),
      onDiscover: (id, entry) => {
        this.session.recordMomentDiscovery(id, entry);
        if (id === 'ghost') this.session.activeLevelRunner?.recordGhostDiscovered();
      },
      onPenalty: (id, repLoss, msg) => {
        this.session.applyReputationPenalty(repLoss, msg);
        this.operations.showToast(msg, 'bad', 5.5);
        if (id === 'deer_hit') this.session.activeLevelRunner?.recordDeerHit();
      },
      onDeerCleared: () => this.session.activeLevelRunner?.recordDeerCleared(),
      onTriggerBagpipes: () => this.audio.playBagpipes(),
      onCaption: (txt) => this.hud.showSoundCaption(txt),
    };

    this.photoMode = new PhotoModeOverlay(document.body, {
      onTogglePause: (paused) => {
        this.syncPausedState();
        if (paused) {
          const spNow = this.route.sampleAtS(this.physics.state.s);
          let landmark = BIOME_LABELS[spNow.biome];
          for (const st of this.route.stations) {
            if (Math.abs(st.s - this.physics.state.s) < 160) landmark = st.name;
          }
          if (spNow.onBridge) {
            landmark = this.physics.state.s < 8000 ? 'Glenmore Stone Viaduct' : 'Kestrel Gorge Viaduct';
          }
          this.photoMode.updateCaption({
            landmark,
            timeLabel: this.atmosphere.state.timeLabel,
            season: this.atmosphere.state.season,
            weatherLabel: this.weather.state.label,
          });
        }
      },
      onCameraChange: (m) => {
        if (m === 'cab' && this.cameraRig.mode === 'cab') {
          this.toggleCabLeanOut();
        } else {
          this.setCameraMode(m);
        }
      },
      renderFrame: () => {
        this.render();
        return this.canvas;
      },
    });

    this.resultsModal = new ResultsModal(document.body, {
      onRetry: () => this.reset(),
      onNextLeg: () => {
        if (this.pendingNextLevel) this.startLevel(this.pendingNextLevel);
      },
      onLogbook: () => {
        this.logbook.setFreeRoamConditions({
          timePreset: this.atmosphere.state.timePreset,
          season: this.atmosphere.state.season,
          weather: this.weather.state.preset,
        });
        this.logbook.setOpen(true, this.session.careerSave, this.operations.pounds);
      },
      onFreeRoam: () => this.exitLevelToFreeRoam(),
      onMenu: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.logbook = new LogbookModal(document.body, {
      onStartRun: (run) => this.startCareerRun(run),
      onStartLevel: (lvl) => this.startLevel(lvl),
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.depot = new DepotModal(document.body, {
      onBuyUpgrade: (id: keyof UpgradeLevels) => {
        const msg = this.session.buyUpgrade(id, (cost) => this.operations.spendPounds(cost));
        if (!msg) return;
        this.applyLocoAndUpgrades();
        this.depot.render(this.session.careerSave, this.operations.pounds);
        this.operations.showToast(msg, 'good', 3.0);
      },
      onBuyOrSelectLoco: (locoSpec: LocoSpec) => {
        const res = this.session.buyOrSelectLoco(locoSpec, (cost) => this.operations.spendPounds(cost));
        if (!res.ok) return;
        this.applyLocoAndUpgrades();
        this.depot.render(this.session.careerSave, this.operations.pounds);
        this.operations.showToast(res.msg, res.kind, res.kind === 'good' ? 3.5 : 2.8);
      },
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onTogglePause: syncPause,
    });

    this.routeMap = new RouteMapModal(
      document.body,
      this.route,
      syncPause,
      () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
    );

    this.accessibility = new AccessibilityModal(document.body, {
      initialQuality: this.qualityId,
      initialMixer: this.audio.mixer,
      onChange: (s) => {
        this.reducedMotion = s.reducedMotion;
        this.callum.mode = s.firemanMode;
        this.applyControlCoreMode(s.proSteam, false);
        this.hud.setColorblindSignals(s.colorblindSignals);
        this.hud.setVisualCaptions(s.visualCaptions);
        this.routeMap.setColorblind(s.colorblindSignals);
      },
      onQualityChange: (id) => this.applyQuality(id),
      onAudioMixer: (patch) => {
        this.audio.unlock();
        this.audio.setMixer(patch);
      },
      onFreeRoamConditions: (patch) => {
        if (this.session.activeLevelDef) return;
        if (patch.timePreset) this.atmosphere.setTimePreset(patch.timePreset);
        if (patch.season) this.atmosphere.setSeason(patch.season);
        if (patch.weather) this.weather.setPreset(patch.weather);
        this.moments.configureForNormalPlay(
          this.atmosphere.state.season,
          this.weather.state.preset,
          this.atmosphere.state.timePreset,
        );
        this.operations.showToast(
          `Free Roam: ${this.atmosphere.state.timeLabel} • ${this.atmosphere.state.season} • ${this.weather.state.label}`,
          'info',
          2.6,
        );
      },
      onMinimalHudChange: (on) => this.hud.setMinimalMode(on),
      onBackToHub: () => { if (!this.pauseMenu.isOpen) this.togglePauseMenu(); },
      onBeforeOpen: () => this.accessibility.syncControls(
        this.audio.mixer,
        this.qualityId,
        {
          timePreset: this.atmosphere.state.timePreset,
          season: this.atmosphere.state.season,
          weather: this.weather.state.preset,
          inScriptedLevel: Boolean(this.session.activeLevelDef),
        },
        this.hud.isMinimalMode,
      ),
      onTogglePause: syncPause,
      onResetCareer: () => {
        this.session.resetCareer();
        this.operations.syncFromSave(this.session.getOperationsSaveData());
        this.operations.showToast('Career save reset (£100 starting balance).', 'info');
        this.applyLocoAndUpgrades();
      },
    });

    this.pauseMenu = new PauseMenu(document.body, {
      onResume: () => {},
      onRestart: () => this.reset(),
      onOpenLogbook: () => {
        this.closeAllModals('logbook');
        this.logbook.setFreeRoamConditions({
          timePreset: this.atmosphere.state.timePreset,
          season: this.atmosphere.state.season,
          weather: this.weather.state.preset,
        });
        this.logbook.setOpen(true, this.session.careerSave, this.operations.pounds);
      },
      onOpenDepot: () => {
        this.closeAllModals('depot');
        this.depot.setOpen(true, this.session.careerSave, this.operations.pounds);
      },
      onOpenMap: () => {
        this.closeAllModals('map');
        this.routeMap.setOpen(true);
      },
      onOpenPhoto: () => {
        this.closeAllModals('photo');
        this.photoMode.setOpen(true);
      },
      onOpenSettings: () => {
        this.closeAllModals('access');
        this.accessibility.setOpen(true);
      },
      onTogglePause: syncPause,
    });

    this.hud = new DrivingHud(
      document.getElementById('hud-root')!,
      this.route.totalLength,
      this.route.bookmarks,
      this.qualityId,
      this.controls.mode,
      this.isMobile,
      this.devMode,
      {
        onCameraChange: (m) => this.setCameraMode(m),
        onCameraCycle: () => {
          const next = CAM_ORDER[(CAM_ORDER.indexOf(this.cameraRig.mode) + 1) % CAM_ORDER.length];
          this.setCameraMode(next);
        },
        onCabLeanToggle: () => this.toggleCabLeanOut(),
        onPauseMenuToggle: () => this.togglePauseMenu(),
        onTriggerMoment: (id) => this.moments.triggerMoment(
          id,
          (s) => this.jumpToS(s),
          (ti, se, wx) => {
            this.atmosphere.setTimePreset(ti);
            this.atmosphere.setSeason(se);
            this.weather.setPreset(wx);
          },
          this.momentCallbacks,
        ),
        onTimePreset: (p) => this.atmosphere.setTimePreset(p),
        onSeasonChange: (s) => this.atmosphere.setSeason(s),
        onWeatherPreset: (w) => this.weather.setPreset(w),
        onAutoCycleToggle: (on) => this.atmosphere.setAutoCycle(on),
        onAutoWeatherToggle: (on) => this.weather.setAutoWeather(on),
        onJumpToS: (s, cam) => this.jumpToS(s, cam),
        onScrubS: (s) => this.jumpToS(s),
        onQualityChange: (id) => this.applyQuality(id),
        onEasyLever: (v) => {
          if (v > 0) this.controls.emergencyBrake = false;
          this.controls.easyLever = v;
        },
        onThrottle: (v) => {
          if (v > 0) this.controls.emergencyBrake = false;
          this.controls.regulator = clamp(v, 0, 1);
          this.controls.uiOverdrive = v > 1.02;
        },
        onSetBackToggle: () => {
          this.controls.easySetBack = !this.controls.easySetBack;
          if (this.controls.easySetBack) {
            this.controls.emergencyBrake = false;
            this.controls.uiOverdrive = false;
            this.controls.easyLever = 0;
            this.controls.regulator = 0;
            this.operations.showToast('Set Back engaged (reverse capped at 10 MPH). Push Throttle to back up.', 'info', 3.5);
          }
        },
        onShedRepair: () => {
          this.physics.repairFusiblePlug();
          this.audio?.reset(this.physics.state);
          this.controls.easyLever = 0;
          this.controls.regulator = 0;
          this.controls.brakeCmd = 0;
          this.controls.emergencyBrake = false;
          this.controls.easySetBack = false;
          this.controls.uiOverdrive = false;
          this.controls.overdrive = false;
          this.operations.showToast('Shed fitters replaced the fusible plug — boiler re-lit and ready!', 'good', 4.2);
        },
        onRegulator: (v) => {
          if (v > 0) this.controls.emergencyBrake = false;
          if (v < 0.98) this.controls.uiOverdrive = false;
          this.controls.regulator = v;
        },
        onReverser: (v) => { this.controls.reverser = v; },
        onBrake: (v) => {
          if (v < 0.95) this.controls.emergencyBrake = false;
          if (v > 0.05) this.controls.uiOverdrive = false;
          this.controls.brakeCmd = v;
        },
        onDamper: (v) => { this.controls.damper = v; },
        onSandersToggle: (on) => {
          this.controls.uiSandersOn = on;
          this.controls.sanders = on;
        },
        onInjectorToggle: () => { this.controls.injector = !this.controls.injector; },
        onCoal: () => this.controls.triggerShovelCoal(),
        onWhistle: (down) => {
          this.controls.uiWhistleHeld = down;
          this.controls.setWhistle(down);
          if (down) this.hud.showSoundCaption('[Valley Whistle Echo]');
        },
        onEmergency: () => {
          this.controls.triggerEmergencyBrake(!this.controls.emergencyBrake);
          if (this.controls.emergencyBrake) {
            this.triggerSoundCaption('brake_hiss', '[Heavy Air Brake Exhaust — E-Stop]', 4);
          }
          this.operations.showToast(
            this.controls.emergencyBrake ? 'EMERGENCY BRAKE APPLIED!' : 'Emergency brake released.',
            this.controls.emergencyBrake ? 'bad' : 'info',
            3.0,
          );
        },
        onForceSignal: (aspect) => {
          this.operations.setUpcomingSignalAspect(aspect, this.physics.state.s);
          this.operations.showToast(`Dev: Next signal set to ${aspect.toUpperCase()}`, 'info', 2.5);
        },
        onResetSave: () => this.operations.resetSave(),
        onAudioMixer: (patch) => {
          this.audio.unlock();
          this.audio.setMixer(patch);
        },
      },
    );
  }

  private handleCabQuickTap(id: CabControlId): void {
    if (id === 'sander') {
      this.controls.uiSandersOn = !this.controls.uiSandersOn;
      this.controls.sanders = this.controls.uiSandersOn;
    } else if (id === 'injector') {
      this.controls.injector = !this.controls.injector;
    } else if (id === 'whistle') {
      this.audio.unlock();
      this.cabWhistlePull = 0.65;
      this.controls.uiWhistleHeld = true;
      this.controls.setWhistle(true);
    } else if (id === 'firebox') {
      if (this.cab.isFireboxOpen()) {
        this.controls.triggerShovelCoal();
      } else {
        this.cab.setFireboxOpen(true);
        this.operations.showToast('Firebox doors open — tap again to shovel coal!', 'info', 2.4);
      }
    }
  }

  private triggerSoundCaption(key: string, text: string, cooldownSec: number): void {
    const now = performance.now();
    const last = this.captionCooldowns.get(key) ?? -Infinity;
    if (now - last < cooldownSec * 1000) return;
    this.captionCooldowns.set(key, now);
    this.hud.showSoundCaption(text);
  }

  private sayCallum(line: string): void {
    this.callum.sayImmediate(line, {
      onSpeak: (t) => this.hud.showFiremanLine(t),
      onShovel: () => this.controls.triggerShovelCoal(),
    });
  }

  private applyLocoAndUpgrades(): void {
    const spec = this.session.applyPhysicsModifiers(this.physics);
    this.operations.setSpeedBonusMPH(spec.speedBonusMPH);
    this.session.activeLevelRunner?.setSpeedBonusMPH(spec.speedBonusMPH);
    this.loco.setLivery(spec.boilerHex);
    this.loco.setHeadboard(spec.plateTitle, spec.plateSub);
    this.consist.setLivery(spec.boilerHex);
    this.cab.setWoodAndNameplate(spec.cabWoodHex, spec.plateTitle, spec.plateSub);
  }

  private setCameraMode(mode: CameraMode): void {
    this.cameraRig.setMode(mode, this.physics.state.s);
    this.hud.setActiveCamera(mode);
    this.controls.setDroneInputLocked(mode === 'drone');
    if (mode !== 'cab') this.cab.setHoveredControl(null);
  }

  private showCabLeanToast(leaning: boolean): void {
    const hint = this.isMobile
      ? (leaning ? 'tap Inside Cab for interior' : 'tap Lean Out to look ahead')
      : (leaning ? 'press 1 or tap Inside Cab for interior' : 'press 1 or tap Lean Out to look ahead');
    this.operations.showToast(
      leaning ? `Cab View: Leaning Out (${hint})` : `Cab View: Inside Footplate (${hint})`,
      'info',
      2.4,
    );
  }

  private toggleCabLeanOut(): void {
    const leaning = this.cameraRig.toggleCabLeanOut();
    this.hud.setCabLeanOut(leaning);
    this.showCabLeanToast(leaning);
  }

  private disposeComposer(): void {
    this.bloomPass?.dispose();
    this.filmGradePass?.dispose();
    this.composer?.dispose();
    this.composerRT?.dispose();
    this.bloomPass = null;
    this.filmGradePass = null;
    this.composer = null;
    this.composerRT = null;
  }

  private setupComposer(): void {
    this.disposeComposer();
    if (this.qualityId !== 'high' && this.qualityId !== 'medium') return;
    if (!this.renderer || !this.scene || !this.camera) return;

    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const pr = this.renderer.getPixelRatio();
    const rw = Math.max(1, Math.floor(w * pr));
    const rh = Math.max(1, Math.floor(h * pr));
    const wantSamples = this.quality.antialias && this.renderer.capabilities.isWebGL2 ? 4 : 0;

    let rt: THREE.WebGLRenderTarget;
    try {
      rt = new THREE.WebGLRenderTarget(rw, rh, {
        type: THREE.HalfFloatType,
        samples: wantSamples,
      });
    } catch {
      rt = new THREE.WebGLRenderTarget(rw, rh, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
    }

    const composer = new EffectComposer(this.renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(this.scene, this.camera));

    const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.42, 0.86);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const filmGradePass = new ShaderPass(FilmGradeShader);
    composer.addPass(filmGradePass);

    this.composerRT = rt;
    this.composer = composer;
    this.bloomPass = bloomPass;
    this.filmGradePass = filmGradePass;
  }

  private resizeComposer(width: number, height: number): void {
    if (!this.composer) return;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloomPass?.setSize(w, h);
  }

  private applyQuality(id: QualityTierId): void {
    this.qualityId = id;
    this.quality = QUALITY_PRESETS[id];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    const useShadows = id === 'high' || id === 'medium';
    this.renderer.shadowMap.enabled = useShadows;
    this.sun.castShadow = useShadows;
    const shD = id === 'high' ? 54 : 48;
    this.sun.shadow.camera.left = -shD;
    this.sun.shadow.camera.right = shD;
    this.sun.shadow.camera.top = shD;
    this.sun.shadow.camera.bottom = -shD;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.camera.far = this.quality.cameraFar;
    this.camera.updateProjectionMatrix();
    const fog = this.scene.fog as THREE.FogExp2;
    fog.density = this.quality.fogDensity;
    this.terrain.setFog(this.fogColor, this.quality.fogDensity);
    this.steam.setQuality(id);
    this.weather.setQuality(id);
    this.setupComposer();
  }

  private syncPrevRenderPose(): void {
    const st = this.physics.state;
    this.prevPoseS = st.s;
    this.prevPoseWheelAngle = st.wheelAngleRad;
    this.prevPoseWheelTravel = st.wheelTravelM;
    this.prevPoseCabSway = st.cabSwayPhase;
  }

  private stepActiveLevelRunner(dt: number): void {
    if (!this.session.activeLevelRunner) return;
    this.session.lastLevelSnap = this.session.activeLevelRunner.step(dt, this.physics.state, {
      onCallumSay: (line) => this.sayCallum(line),
      onPromptSeen: this.session.persistPromptSeen,
      onSignalAspect: (sigId, aspect) => this.operations.setSignalAspect(sigId, aspect),
      onWhistleSalute: (landmark) => {
        this.operations.showToast(`+5 Rep • Highland Salute (${landmark})!`, 'good', 2.8);
        this.sayCallum(`Grand whistle salute for ${landmark}, driver!`);
      },
      onMailCatch: (catcher, withWhistleFlair) => {
        this.operations.markMailCatcherCaught(catcher.id);
        this.audio.playMailCatch();
        this.operations.showToast(
          withWhistleFlair ? 'ROYAL MAIL CAUGHT! +£25 (Whistle Flair!)' : 'ROYAL MAIL CAUGHT! +£25',
          'good',
          3.4,
        );
        this.sayCallum(`Clean snag at ${catcher.label}! Royal Mail pouch aboard!`);
      },
      onFinish: (res) => {
        const { isNewPb, hadPriorBest } = this.session.persistLevelResult(
          res,
          (amt) => this.operations.addPounds(amt),
          () => { this.physics.state.waterLevel = Math.max(this.physics.state.waterLevel, 96); },
        );
        if (!res.failed) {
          this.audio.playStationArrivalFanfare(Math.abs(res.stopOffsetM) <= 2.0);
          this.steam.triggerArrivalSteamBurst(1.2);
        }
        this.pendingNextLevel = !res.failed && !this.session.activeLevelDef?.careerRunId
          ? getNextFullLevel(res.levelId)
          : null;
        const saveKey = this.session.getSaveKeyForLevel();
        const best = this.session.careerSave.bestScores[saveKey] ?? res.total;
        this.closeAllModals('results');
        this.resultsModal.show(
          this.session.activeLevelDef?.title ?? res.levelId,
          res,
          best,
          this.pendingNextLevel?.title ?? null,
          { isNewPb, hadPriorBest },
        );
      },
    }, {
      controlMode: this.accessibility.settings.proSteam ? 'driver' : 'easy',
      firemanMode: this.callum.mode,
      whistleHeld: this.controls.whistle,
    });
  }

  private jumpToS(s: number, suggestedCam?: CameraMode, opts?: { isLegStart?: boolean }): void {
    const wrapped = wrapMod(s, this.route.totalLength);
    this.physics.jumpToS(wrapped, true);
    this.audio?.reset(this.physics.state);
    this.physicsAccum = 0;
    this.syncPrevRenderPose();
    this.cameraRig.resetKinesthetics(this.physics.state.wheelTravelM);
    this.controls.easyLever = 0;
    this.controls.easySetBack = false;
    this.controls.regulator = 0;
    this.controls.brakeCmd = 0;
    this.controls.emergencyBrake = false;
    this.controls.uiOverdrive = false;
    this.controls.overdrive = false;
    if (suggestedCam) this.setCameraMode(suggestedCam);
    else {
      this.cameraRig.resetChaseSmoothing();
      if (this.cameraRig.mode === 'trackside') this.cameraRig.tracksideAnchorS = wrapMod(wrapped + 95, this.route.totalLength);
      else if (this.cameraRig.mode === 'drone') this.cameraRig.snapDroneAbove(wrapped);
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    this.route.stations.forEach((st, idx) => {
      const d = wrapMod(st.s - wrapped, this.route.totalLength);
      if (d > 40 && d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    this.operations.setTargetStationByIndex(bestIdx, wrapped, !opts?.isLegStart);

    const sp = this.route.sampleAtS(wrapped);
    this.tunnelLightBlend = sp.inTunnel && this.cameraRig.mode !== 'drone' ? 1 : 0;
    const focus = this.cameraRig.mode === 'drone' ? this.cameraRig.dronePos : sp.pos;
    this.terrain.update(focus, 0, this.quality);
    this.track.update(focus);
    this.vegetation.update(focus);
    this.structures.update(focus);
  }

  private startLevel(level: LevelDef, opts?: { silent?: boolean }): void {
    this.pendingNextLevel = null;
    const runner = this.session.beginLevel(level);
    this.resultsModal.setOpen(false);
    this.atmosphere.setTimePreset(level.timePreset);
    this.atmosphere.setSeason(level.season);
    this.weather.setPreset(level.weather);
    this.applyLocoAndUpgrades();

    const endIdx = Math.max(0, this.route.stations.findIndex((x) => x.id === level.endStationId));
    this.physics.resetForLevelStart(runner.startS);
    this.audio?.reset(this.physics.state);
    this.physicsAccum = 0;
    this.syncPrevRenderPose();
    this.cameraRig.resetKinesthetics(this.physics.state.wheelTravelM);
    this.controls.easyLever = 0;
    this.controls.easySetBack = false;
    this.controls.regulator = 0;
    this.controls.reverser = 0.6;
    this.controls.brakeCmd = 0;
    this.controls.damper = 0.55;
    this.controls.injector = false;
    this.controls.emergencyBrake = false;
    this.controls.uiOverdrive = false;
    this.controls.overdrive = false;
    this.controls.uiSandersOn = false;
    this.controls.sanders = false;

    this.operations.setScriptedLevel(
      runner.signals.map((sg) => ({ id: sg.id, aspect: sg.aspect })),
      runner.speedZones,
      runner.endS,
      level.brakingBoardOffsetsM,
      endIdx,
      runner.startS,
      level.defaultLimitMPH,
    );
    this.operations.buildMailCatchers(level.mailCatchers ?? []);
    this.moments.configureForLevel(level.events.map((e) => ({ id: e.id, s: e.s })));
    this.setCameraMode('cab');
    const sp = this.route.sampleAtS(runner.startS);
    this.tunnelLightBlend = sp.inTunnel ? 1 : 0;
    this.terrain.update(sp.pos, 0, this.quality);
    this.track.update(sp.pos);
    this.vegetation.update(sp.pos);
    this.structures.update(sp.pos);
    if (!opts?.silent) {
      this.operations.showToast(`${level.title} — Booked ${formatMMSS(level.bookedTimeSec)}`, 'good', 4.0);
      this.sayCallum(level.briefCallout ?? `Morning, driver! ${level.title} — ${level.subtitle}. Mind the speed boards and land a smooth stop!`);
    }
    this.stepActiveLevelRunner(0);
    this.syncPausedState();
  }

  private exitLevelToFreeRoam(): void {
    this.pendingNextLevel = null;
    this.session.clearLevel();
    this.resultsModal.setOpen(false);
    this.operations.clearScriptedLevel();
    this.moments.configureForNormalPlay(
      this.atmosphere.state.season,
      this.weather.state.preset,
      this.atmosphere.state.timePreset,
    );
    this.syncPausedState();
  }

  private startCareerRun(run: CareerRunDef): void {
    if (run.id !== 'free' && run.levelId) {
      const base = getFullLevelById(run.levelId);
      if (base) {
        this.startLevel({
          ...base,
          id: run.levelId,
          careerRunId: run.id,
          title: run.title,
          subtitle: run.subtitle,
          briefing: run.briefing,
          timePreset: run.timePreset,
          season: run.season,
          weather: run.weather,
          massTons: run.massTons,
          rewardBonus: run.rewardBonus,
          smoothWeight: run.smoothWeight,
          punctualityWeight: run.punctualityWeight,
          bookedTimeSec: run.bookedTimeSec ?? base.bookedTimeSec,
        });
        return;
      }
    }
    this.exitLevelToFreeRoam();
    this.session.activeRunMassTons = run.massTons;
    this.atmosphere.setTimePreset(run.timePreset);
    this.atmosphere.setSeason(run.season);
    this.weather.setPreset(run.weather);
    this.applyLocoAndUpgrades();
    const st = this.route.stations.find((x) => x.id === run.startStationId) ?? this.route.stations[0];
    this.jumpToS(st.s, 'cab', { isLegStart: true });
    this.operations.showToast(`${run.title} — ${run.subtitle}`, 'good', 4.0);
    this.sayCallum(`All aboard for ${run.title}, driver! Mind the ${run.weather} rail.`);
  }

  private readonly loop = (): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.update(dt);
    this.render();
  };

  public update(dt: number): void {
    this.fpsFrames++;
    const now = performance.now();
    if (now - this.lastFpsTime >= 450) {
      this.currentFps = Math.round((this.fpsFrames * 1000) / (now - this.lastFpsTime));
      this.fpsFrames = 0;
      this.lastFpsTime = now;
    }

    const ctrl = this.controls.update(dt, this.physics.state.absSpeedMPH);
    if (!this.isPaused) {
      this.physicsAccum = Math.min(this.physicsAccum + dt, FIXED_DT * MAX_PHYSICS_SUBSTEPS);
      let substeps = 0;
      while (this.physicsAccum >= FIXED_DT && substeps < MAX_PHYSICS_SUBSTEPS && !this.isPaused) {
        this.syncPrevRenderPose();
        const spPre = this.route.sampleAtSInto(this.physics.state.s, this.scratchSpPre);
        this.physics.step(FIXED_DT, ctrl, spPre, this.route.totalLength, this.weather.state.railWetness, this.weather.state.snowCover);
        this.operations.stepComfort(FIXED_DT, this.physics.state.accelMs2, this.physics.state.absSpeedMPH);
        this.stepActiveLevelRunner(FIXED_DT);
        this.physicsAccum -= FIXED_DT;
        substeps++;
      }
    }
    const sp = this.route.sampleAtSInto(this.physics.state.s, this.scratchSpPre);
    const renderAlpha = clamp(this.physicsAccum / FIXED_DT, 0, 1);
    const renderS = lerpWrapped(this.prevPoseS, this.physics.state.s, renderAlpha, this.route.totalLength);
    const renderWheelAngle = lerp(this.prevPoseWheelAngle, this.physics.state.wheelAngleRad, renderAlpha);
    const renderWheelTravel = lerp(this.prevPoseWheelTravel, this.physics.state.wheelTravelM, renderAlpha);
    const renderCabSway = lerp(this.prevPoseCabSway, this.physics.state.cabSwayPhase, renderAlpha);
    const renderSp = this.route.sampleAtSInto(renderS, this.scratchRenderSp);

    const opsTel = this.operations.update(
      this.isPaused ? 0 : dt,
      this.physics,
      (sigId) => {
        this.controls.triggerEmergencyBrake(true);
        this.session.activeLevelRunner?.recordSpad(sigId);
        this.triggerSoundCaption('spad', '[SPAD ALARM — Emergency Brake!]', 2);
      },
      () => { this.controls.easyLever = 0; this.controls.regulator = 0; this.controls.easySetBack = false; },
      () => { this.controls.easySetBack = false; },
      true,
    );
    if (this.controls.easySetBack && opsTel.signedDistanceToStationM >= 0) {
      this.controls.easySetBack = false;
      this.controls.easyLever = 0;
      this.operations.showToast('Back at stop mark — Set Back disengaged.', 'info', 2.6);
    }

    if (!this.isPaused) {
      const pst = this.physics.state;
      if (pst.slipActive && !this.prevSlipActive) {
        this.triggerSoundCaption('slip', '[Wheelslip — Driving Wheels Spinning]', 4);
      }
      if (pst.safetyValveActive && !this.prevSafetyValve) {
        this.triggerSoundCaption('safety', '[Safety Valve Blowing Off]', 5);
      }
      if (pst.fusiblePlugBlown && !this.prevFusibleBlown) {
        this.triggerSoundCaption('fusible', '[FUSIBLE PLUG BLOWN — Crown Sheet Dry!]', 6);
      }
      const pipeDropRate = dt > 0 ? (this.prevBrakePipePSI - pst.brakePipePSI) / dt : 0;
      if (pipeDropRate > 12) {
        this.triggerSoundCaption('brake_hiss', '[Heavy Air Brake Exhaust]', 4);
      }
      this.prevSlipActive = pst.slipActive;
      this.prevSafetyValve = pst.safetyValveActive;
      this.prevFusibleBlown = pst.fusiblePlugBlown;
      this.prevBrakePipePSI = pst.brakePipePSI;

      // One-time contextual driving tips (persisted in v2 seenPrompts)
      if (this.controls.mode === 'driver' && !this.session.lastLevelSnap?.activePrompt) {
        const tipOnce = (id: string, msg: string) => {
          if (this.session.seenPrompts.has(id)) return false;
          this.session.persistPromptSeen(id);
          this.operations.showToast(msg, 'info', 5.5);
          return true;
        };
        if (shouldShowCutoffTip({
          proSteam: this.accessibility.settings.proSteam,
          absSpeedMPH: pst.absSpeedMPH,
          effReverser: pst.effReverser,
          alreadySeen: this.session.seenPrompts.has('drv_cutoff'),
        })) {
          tipOnce('drv_cutoff', 'Pro Steam Tip: Notch reverser back (T) near 25–35% to save steam at cruise.');
        } else if (pst.coalBed < 52 && this.callum.mode !== 'assisting') {
          tipOnce('drv_fire', 'Fire Tip: Tap Coal [F] when coal dips near 50% — avoid overfiring above 85%.');
        } else if (pst.waterGlassPct < 38 && this.callum.mode !== 'assisting') {
          tipOnce('drv_injector', 'Water Tip: Open Injector [I] before sight glass drops below 25% to protect the crown sheet.');
        } else if (pst.mainReservoirPSI < 92 || pst.brakePipePSI < 48) {
          tipOnce('drv_air', 'Brake Tip: Release brakes early so the air compressor can recharge the reservoir.');
        }
      }

      this.callum.update(
        dt,
        this.physics,
        this.controls,
        sp.grade * 100,
        opsTel.upcomingSignal?.aspect ?? null,
        opsTel.upcomingSignal?.distanceM ?? 9999,
        {
          onSpeak: (t) => this.hud.showFiremanLine(t),
          onShovel: () => this.controls.triggerShovelCoal(),
        },
        this.accessibility.settings.proSteam,
      );
    }

    const mState = this.moments.update(
      this.isPaused ? 0 : dt,
      this.physics.state,
      ctrl.whistle,
      this.atmosphere.state.timePreset,
      this.weather.state.mistAmount,
      this.momentCallbacks,
      this.atmosphere.state.season,
      this.weather.state.snowAmount,
    );
    this.physics.mods.snowdriftDragN = mState.snowdriftDragN;
    this.atmosphere.setAuroraOpacity(mState.auroraTarget);
    this.routeMap.update(this.physics.state.s, opsTel.upcomingSignal?.aspect);

    const hideValveGear = this.cameraRig.mode === 'cab'
      && !this.cameraRig.cabLeanOut
      && this.cameraRig.cabLeanBlendValue < 0.05;
    this.loco.setValveGearVisible(!hideValveGear);
    this.loco.group.position.copy(renderSp.pos);
    this.tmpNegTan.copy(renderSp.tan).negate();
    this.basisMat.makeBasis(renderSp.right, renderSp.up, this.tmpNegTan);
    this.loco.group.quaternion.setFromRotationMatrix(this.basisMat);
    this.loco.update(renderWheelAngle, this.physics.state.effReverser);
    const tenderCoalPct = Math.max(22, 100 - this.physics.state.shovelCount * 1.8);
    this.consist.update(renderS, renderWheelTravel, tenderCoalPct, this.route);

    this.locoVelWorld.copy(renderSp.tan).multiplyScalar(this.physics.state.speedMs);
    const wx = this.weather.update(
      this.isPaused ? dt * 0.25 : dt,
      this.camera.position,
      this.physics.state.speedMs,
      this.atmosphere.state.season,
      this.atmosphere.state.seasonSnowBias,
      renderSp.inTunnel,
      this.locoVelWorld,
    );
    const atm = this.atmosphere.update(
      this.isPaused ? dt * 0.15 : dt,
      this.camera.position,
      wx.rainAmount,
      wx.mistAmount,
      this.quality.fogDensity,
      renderSp.inTunnel,
    );

    const inDarkTunnel = renderSp.inTunnel && this.cameraRig.mode !== 'drone';
    this.tunnelLightBlend = THREE.MathUtils.lerp(
      this.tunnelLightBlend,
      inDarkTunnel ? 1 : 0,
      expLerpFactor(4.5, dt),
    );
    const rawShadowTarget = this.route.sampleAtSInto(wrapMod(renderS - 32, this.route.totalLength), this.scratchShadowSp).pos;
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
    const shadowTex = this.renderer.shadowMap.enabled && this.sun.shadow.map?.depthTexture
      ? this.sun.shadow.map.depthTexture
      : null;
    this.terrain.setShadow(
      shadowTex,
      this.sun.shadow.matrix,
      shadowTex !== null && this.tunnelLightBlend < 0.85,
      1 / this.sun.shadow.mapSize.x,
    );
    const envTex = this.atmosphere.bakeEnvironment(this.renderer);
    if (envTex && this.scene.environment !== envTex) {
      this.scene.environment = envTex;
    }
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.72, 0.06, this.tunnelLightBlend);
    this.hemi.color.copy(atm.hemiSky);
    this.hemi.groundColor.copy(atm.hemiGround);
    this.hemi.intensity = atm.hemiIntensity * (1 - this.tunnelLightBlend * 0.90);
    this.fill.intensity = atm.fillIntensity * (1 - this.tunnelLightBlend * 0.92);
    this.renderer.toneMappingExposure = atm.exposure;

    this.postTime += this.isPaused ? 0 : dt;
    if (this.bloomPass) {
      const targetBloom = 0.34 + 0.10 * Math.max(atm.lampFactor, this.tunnelLightBlend);
      this.bloomPass.strength = THREE.MathUtils.lerp(this.bloomPass.strength, targetBloom, expLerpFactor(3.5, dt));
    }
    if (this.filmGradePass) {
      this.filmGradePass.uniforms.uTime.value = this.postTime;
      this.filmGradePass.uniforms.uGrain.value = this.reducedMotion ? 0.0 : 0.018;
    }

    this.loco.setHeadlamp(atm.headlampFactor);
    this.consist.setNightAndSnow(atm.lampFactor, wx.snowCover);
    this.structures.setAtmosphere(atm.lampFactor, wx.snowCover);
    this.track.setSnowCover(wx.snowCover);
    this.track.setRailWetness(wx.railWetness);
    this.vegetation.setSeasonAndWeather(atm.seasonFoliageTint, wx.snowCover, wx.windStrength, dt);

    this.cab.update(
      this.isPaused ? 0 : dt,
      this.physics.state,
      ctrl.sanders,
      ctrl.injector,
      ctrl.whistle,
      renderSp.inTunnel,
      wx.rainAmount,
      this.cameraRig.mode === 'cab',
    );
    const visualDt = (this.titleCurtainOpen && !this.contextLost) ? dt : (this.isPaused ? 0 : dt);
    this.steam.update(visualDt, this.loco, this.physics.state, ctrl.whistle, renderSp.inTunnel, renderSp.pos.y, this.locoVelWorld);

    this.cameraRig.update(
      visualDt,
      this.camera,
      renderSp,
      this.basisMat,
      this.physics.state,
      this.consist.getPassengerWindowObject(),
      this.reducedMotion,
      renderCabSway,
    );

    if (!this.isPaused) {
      const whistlePull = this.cabWhistlePull > 0.04 ? this.cabWhistlePull : (ctrl.whistle ? 1.0 : 0);
      let dopplerRatio = 1.0;
      if (this.cameraRig.mode === 'trackside' && this.physics.state.absSpeedMPH > 0.5) {
        this.tmpToCam.subVectors(this.camera.position, renderSp.pos);
        const dist = this.tmpToCam.length();
        if (dist > 1) {
          this.tmpToCam.multiplyScalar(1 / dist);
          const radialVel = this.locoVelWorld.dot(this.tmpToCam);
          dopplerRatio = clamp(343 / Math.max(250, 343 - radialVel), 0.86, 1.16);
        }
      }
      this.audio.update({
        dt,
        phys: this.physics.state,
        whistlePull,
        inTunnel: renderSp.inTunnel,
        onBridge: renderSp.onBridge,
        isCabCam: this.cameraRig.mode === 'cab',
        isTracksideCam: this.cameraRig.mode === 'trackside',
        curvature: renderSp.curvature,
        elevM: renderSp.pos.y,
        fireboxOpen: this.cab.isFireboxOpen(),
        sandersOn: ctrl.sanders,
        dopplerRatio,
        rainAmount: wx.rainAmount,
        windStrength: wx.windStrength,
      });
    }

    const fog = this.scene.fog as THREE.FogExp2;
    const weatherFogBoost = 1 + wx.mistAmount * 0.65 + wx.rainAmount * 0.55 + wx.snowAmount * 0.72;
    const targetDensity = renderSp.inTunnel && this.cameraRig.mode !== 'drone'
      ? 0.0085
      : atm.fogDensityBase * weatherFogBoost;
    const fogK = expLerpFactor(3, dt);
    fog.density = THREE.MathUtils.lerp(fog.density, targetDensity, fogK);
    this.tmpFogColor.copy(renderSp.inTunnel && this.cameraRig.mode !== 'drone' ? this.tmpFogColor.setHex(0x141210) : atm.fogColor);
    this.fogColor.lerp(this.tmpFogColor, fogK);
    this.scene.background = this.fogColor;
    this.terrain.setFog(this.fogColor, fog.density);
    this.terrain.setHeightFog(
      atm.heightFogBaseY,
      atm.heightFogFalloff,
      renderSp.inTunnel && this.cameraRig.mode !== 'drone' ? 0 : atm.heightFogDensity,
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

    this.terrain.update(this.camera.position, dt, this.quality);
    this.track.update(this.camera.position);
    this.vegetation.update(this.camera.position);
    this.structures.update(this.camera.position);

    const horizonMarkers = collectHorizonMarkers({
      s: this.physics.state.s,
      totalLength: this.route.totalLength,
      speedZones: this.operations.speedZones,
      defaultLimitMPH: this.session.activeLevelDef?.defaultLimitMPH ?? 55,
      speedBonusMPH: this.physics.mods.locoSpeedBonusMPH ?? 0,
      viaducts: this.route.viaducts,
      tunnelStartS: this.route.tunnel.sStart,
      mailCatchers: this.session.activeLevelDef?.mailCatchers,
      upcomingSignal: opsTel.upcomingSignal,
      signedDistToStationM: opsTel.signedDistanceToStationM,
    });

    this.hud.update({
      physics: this.physics.state,
      ops: opsTel,
      audio: this.audio.getTelemetry(),
      audioMixer: this.audio.mixer,
      mode: ctrl.mode,
      proSteam: this.accessibility.settings.proSteam,
      overdrive: Boolean(ctrl.overdrive),
      easyLever: ctrl.easyLever,
      easySetBack: Boolean(ctrl.easySetBack),
      regulator: ctrl.regulator,
      reverser: ctrl.reverser,
      brakeCmd: ctrl.brakeCmd,
      damper: ctrl.damper,
      sanders: ctrl.sanders,
      injector: ctrl.injector,
      emergencyBrake: ctrl.emergencyBrake,
      onboardingComplete: ctrl.onboardingComplete,
      gamepadConnected: ctrl.gamepadConnected,
      elevM: sp.pos.y,
      gradePct: sp.grade * 100,
      bankDeg: THREE.MathUtils.radToDeg(sp.bankAngle),
      biomeLabel: BIOME_LABELS[sp.biome],
      totalLength: this.route.totalLength,
      fps: this.currentFps,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      cameraMode: this.cameraRig.mode,
      level: this.session.lastLevelSnap,
      gradientAhead: this.session.getGradientAhead(this.physics.state.s, opsTel.nextStation.s),
      horizonMarkers,
      isPaused: this.isPaused,
    });
  }

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.syncPausedState();
    this.operations?.showToast('Graphics context lost — attempting automatic recovery…', 'warn', 6.0);
  };

  private readonly onContextRestored = (): void => {
    if (this.destroyed) return;
    this.contextLost = false;
    this.atmosphere?.invalidateEnvironment();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.applyQuality(this.qualityId);
    const envTex = this.atmosphere?.bakeEnvironment(this.renderer, true);
    if (envTex) this.scene.environment = envTex;
    this.syncPausedState();
    this.operations?.showToast('Graphics context restored.', 'good', 3.0);
    this.clock.getDelta();
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  public render(): void {
    if (this.contextLost) return;
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public reset(): void {
    if (this.session.activeLevelDef) {
      this.startLevel(this.session.activeLevelDef);
    } else {
      this.jumpToS(this.route.stations[0].s, 'cab', { isLegStart: true });
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.loaderTimer !== null) {
      window.clearTimeout(this.loaderTimer);
      this.loaderTimer = null;
    }
    if (this.titleCurtainTimer !== null) {
      window.clearTimeout(this.titleCurtainTimer);
      this.titleCurtainTimer = null;
    }
    if (this.onTitleKeyDown) {
      window.removeEventListener('keydown', this.onTitleKeyDown);
      this.onTitleKeyDown = null;
    }
    this.titleCurtainEl?.remove();
    this.titleCurtainEl = null;
    document.body.classList.remove('title-curtain-active');
    document.body.classList.remove('hud-minimal');
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.devTools?.dispose();
    this.inputBinder?.dispose();
    this.hud?.dispose();
    this.photoMode?.dispose();
    this.logbook?.dispose();
    this.depot?.dispose();
    this.routeMap?.dispose();
    this.accessibility?.dispose();
    this.resultsModal?.dispose();
    this.pauseMenu?.dispose();
    this.controls?.dispose();
    this.audio?.dispose();
    this.cab?.dispose();
    this.loco?.dispose();
    this.consist?.dispose();
    this.steam?.dispose();
    this.terrain?.dispose();
    this.track?.dispose();
    this.structures?.dispose();
    this.operations?.dispose();
    this.vegetation?.dispose();
    this.weather?.dispose();
    this.moments?.dispose();
    this.atmosphere?.dispose();
    this.disposeComposer();
    if (this.textures) {
      disposeWorldTextures(this.textures);
      this.textures = null;
    }
    this.renderer?.dispose();
  }
}

const canvas = document.getElementById('app-canvas') as HTMLCanvasElement;
const app = new HighlandSteamApp(canvas);
app.init().catch((err) => {
  console.error(err);
  setLoading(`Failed to initialize: ${err instanceof Error ? err.message : String(err)}`, 100);
});
