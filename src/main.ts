import './styles.css';
import * as THREE from 'three';
import {
  QUALITY_PRESETS,
  detectDefaultQuality,
  detectIsMobile,
  type QualityTierId,
} from './config/quality';
import { buildRoute, type BiomeId } from './world/routeData';
import { loadWorldTextures } from './world/textures';
import { createTerrainSystem } from './world/terrain';
import { buildTrackSystem } from './world/track';
import { buildStructures } from './world/structures';
import { buildVegetationAndLineFurniture } from './world/vegetation';
import { RailwayOperations } from './world/operations';
import { buildLocomotive } from './train/locomotive';
import { buildInteractiveCab, type CabControlId } from './train/cab';
import { buildArticulatedConsist } from './train/consist';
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
import { CallumFireman } from './career/fireman';
import { HighlandMoments, type MomentId } from './career/moments';
import { LevelRunner } from './game/runner';
import { sampleGradientAhead } from './game/scoring';
import { getFullLevelById } from './game/levels/index';
import type { LevelDef, LevelScoreBreakdown } from './game/levelTypes';
import {
  UPGRADE_CATALOG,
  defaultCareerSave,
  getActiveLoco,
  loadCareerSave,
  saveCareer,
  type CareerRunDef,
  type LocoSpec,
  type MedalId,
  type UpgradeLevels,
} from './career/runs';
import { createAtmosphereSystem } from './world/atmosphere';
import { WeatherSystem } from './world/weather';
import { clamp, wrapMod } from './world/noise';
import { sampleTerrainHeight } from './world/terrainMath';

const BIOME_LABELS: Record<BiomeId, string> = {
  loch_shore: 'Loch Shore',
  pine_forest: 'Pine Forest',
  peat_moor: 'Peat Moor',
  spiral_tunnel: 'Spiral Rock Tunnel',
  snow_summit: 'Snowy Summit',
  harbour: 'Fishing Harbour',
};

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function setLoading(text: string, pct: number): void {
  const s = document.getElementById('loading-status');
  const f = document.getElementById('loading-fill');
  if (s) s.textContent = text;
  if (f) f.style.width = `${pct}%`;
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('app-canvas') as HTMLCanvasElement;
  const isMobile = detectIsMobile();
  let qualityId: QualityTierId = detectDefaultQuality();
  let quality = QUALITY_PRESETS[qualityId];

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: quality.antialias,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = qualityId === 'high' || qualityId === 'medium';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const fogColor = new THREE.Color(0xd6c4ba);
  scene.fog = new THREE.FogExp2(fogColor, quality.fogDensity);
  scene.background = fogColor;

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.18, quality.cameraFar);

  setLoading('Loading verified local PBR textures…', 16);
  const textures = await loadWorldTextures(renderer);

  setLoading('Computing 20.4 km spline, banking & spiral tunnel…', 30);
  const route = buildRoute();

  // Milestone 5: Time of Day (Dawn Mist default), Four Seasons, Stars & God Rays
  const atmosphere = createAtmosphereSystem(textures.softSprite, isMobile ? 8 : 14);
  const weather = new WeatherSystem(qualityId, textures.softSprite);
  scene.add(atmosphere.skyDome, atmosphere.clouds, atmosphere.sunShafts, weather.group);

  const hemi = new THREE.HemisphereLight(0xadc2dc, 0x5c4c42, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd2a1, 1.55);
  sun.position.copy(atmosphere.state.sunDir).multiplyScalar(1200);
  sun.castShadow = renderer.shadowMap.enabled;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 200;
  sun.shadow.camera.far = 2200;
  const shD = 120;
  sun.shadow.camera.left = -shD;
  sun.shadow.camera.right = shD;
  sun.shadow.camera.top = shD;
  sun.shadow.camera.bottom = -shD;
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0x9ac0e0, 0.62);
  fill.position.set(-800, 460, 950);
  scene.add(fill);

  setLoading('Sculpting chunked Highland biome terrain…', 46);
  const terrain = createTerrainSystem(route, textures, atmosphere.state.sunDir, quality);
  scene.add(terrain.group);

  setLoading('Laying 20.4 km banked rails, sleepers & sidings…', 60);
  const track = buildTrackSystem(route, textures);
  scene.add(track.group);

  setLoading('Raising stone viaducts, spiral tunnel & fishing harbour…', 72);
  const structures = buildStructures(route, textures);
  scene.add(structures.group);

  setLoading('Erecting semaphores, speed boards & stopping zones…', 82);
  const operations = new RailwayOperations(route);
  scene.add(operations.group);

  setLoading('Planting Scots pine forests & telegraph lines…', 88);
  const vegetation = buildVegetationAndLineFurniture(route, quality);
  scene.add(vegetation.group);

  setLoading('Assembling Highland No. 42, valve gear, cab & carriages…', 94);
  const loco = buildLocomotive(textures);
  scene.add(loco.group);

  const consist = buildArticulatedConsist(textures);
  scene.add(consist.group);

  const steam = new SteamParticleSystem(textures.smokeSprite, qualityId);
  scene.add(steam.group);

  // Physics, Controls & Audio
  const startS = route.stations[0].s;
  const physics = new SteamPhysics(startS);
  const audio = new SteamAudioEngine();
  let cabWhistlePull = 0;
  let isPaused = false;
  let reducedMotion = false;

  // Milestone 6: 1936 Career Save, Opinionated AI Fireman & 5 Scripted Highland Moments
  let careerSave = loadCareerSave();
  const callum = new CallumFireman();
  const moments = new HighlandMoments(route);
  scene.add(moments.group);

  let activeRunMassTons = 300;
  function applyLocoAndUpgrades(): void {
    const spec = getActiveLoco(careerSave);
    physics.mods.massTons = activeRunMassTons;
    physics.mods.boilerLvl = careerSave.upgrades.boiler;
    physics.mods.brakesLvl = careerSave.upgrades.brakes;
    physics.mods.fireboxLvl = careerSave.upgrades.firebox;
    physics.mods.superheaterLvl = careerSave.upgrades.superheater;
    physics.mods.locoTractiveMul = spec.tractiveMul;
    physics.mods.locoGradeResistMul = spec.gradeResistMul;
    physics.mods.locoBrakeMul = spec.brakeMul;
    physics.mods.locoEffMul = spec.efficiencyMul;
    physics.mods.locoSpeedBonusMPH = spec.speedBonusMPH;
    operations.setSpeedBonusMPH(spec.speedBonusMPH);
    loco.setLivery(spec.boilerHex);
    cab.setWoodAndNameplate(spec.cabWoodHex, spec.plateTitle, spec.plateSub);
  }

  const unlockAudioOnce = () => {
    audio.unlock();
    window.removeEventListener('pointerdown', unlockAudioOnce);
    window.removeEventListener('keydown', unlockAudioOnce);
  };
  window.addEventListener('pointerdown', unlockAudioOnce, { passive: true });
  window.addEventListener('keydown', unlockAudioOnce, { passive: true });

  // Interactive 3D Cab mounted inside loco shell (full 2-way sync with TrainControls!)
  const cab = buildInteractiveCab(textures, {
    onRegulator: (v) => {
      if (controls.mode === 'easy') {
        controls.easyLever = v > 0.02 ? v : 0;
      } else {
        if (v > 0) controls.emergencyBrake = false;
        controls.regulator = v;
      }
    },
    onReverser: (v) => {
      if (controls.mode === 'easy') controls.setMode('driver');
      controls.reverser = v;
    },
    onBrake: (v) => {
      if (controls.mode === 'easy') {
        controls.easyLever = -v;
      } else {
        if (v < 0.95) controls.emergencyBrake = false;
        controls.brakeCmd = v;
      }
    },
    onDamper: (v) => {
      if (controls.mode === 'easy') controls.setMode('driver');
      controls.damper = v;
    },
    onSanderToggle: () => {
      controls.uiSandersOn = !controls.uiSandersOn;
      controls.sanders = controls.uiSandersOn;
      audio.playLeverClank(1.18);
    },
    onInjectorToggle: () => {
      controls.injector = !controls.injector;
      audio.playLeverClank(0.92);
    },
    onWhistle: (pullDepth) => {
      audio.unlock();
      cabWhistlePull = pullDepth;
      controls.uiWhistleHeld = pullDepth > 0.04;
      controls.setWhistle(pullDepth > 0.04);
    },
    onLeverClank: (pitch) => {
      audio.unlock();
      audio.playLeverClank(pitch);
    },
    onFireboxShovel: () => {
      controls.triggerShovelCoal();
    },
    onHoverTip: (tip, x, y) => hud.setFloatingTip(tip, x, y),
  });
  loco.group.add(cab.group);

  const controls = new TrainControls({
    onShovelCoal: () => {
      audio.unlock();
      audio.playShovelCoal();
      const overfired = physics.shovelCoal(18);
      cab.triggerShovelAnimation();
      steam.triggerCoalSoot();
      if (overfired) {
        operations.showToast('Overfired! Green coal cools the bright fire — wait a few seconds.', 'warn', 3.4);
        callum.sayImmediate('Easy on the shovel! Wait till the bed drops below 82% so you don’t smother the bright fire.', {
          onSpeak: (t) => hud.showFiremanLine(t),
          onShovel: () => {},
        });
      } else {
        operations.showToast('Coal shovelled into firebox!', 'info', 2.2);
      }
    },
    onModeChange: (mode) => {
      hud.setModeVisual(mode);
      operations.showToast(
        mode === 'easy'
          ? 'Easy Mode — single lever & auto-fireman active.'
          : 'Driver Mode — full regulator, cutoff, brake, coal & injector controls.',
        'info',
        3.2
      );
    },
    onWhistleStart: () => {
      audio.unlock();
    },
  });

  // Camera & Drone free-fly state
  let cameraMode: CameraMode = 'cab';
  let tracksideAnchorS = wrapMod(startS + 90, route.totalLength);
  let lookYaw = 0;
  let lookPitch = 0;

  const dronePos = new THREE.Vector3();
  let droneYaw = 0;
  let dronePitch = -0.25;
  const heldDroneKeys = new Set<string>();

  function snapDroneAbove(s: number): void {
    const sp = route.sampleAtS(s);
    const distHarbour = Math.abs(s - route.harbourCenterS);
    if (distHarbour < 160) {
      dronePos.set(1975, 86, 2740);
      const lookTarget = new THREE.Vector3(1795, 6, 3005);
      const dir = lookTarget.sub(dronePos).normalize();
      droneYaw = Math.atan2(-dir.x, -dir.z);
      dronePitch = Math.asin(clamp(dir.y, -0.92, 0.92));
      return;
    }
    dronePos.copy(sp.pos)
      .addScaledVector(sp.flatRight, 72)
      .addScaledVector(sp.tan, -95)
      .addScaledVector(WORLD_UP, 62);
    const groundY = sampleTerrainHeight(route, dronePos.x, dronePos.z);
    if (dronePos.y < groundY + 28) dronePos.y = groundY + 28;
    const lookTarget = sp.pos.clone().addScaledVector(sp.tan, 48).addScaledVector(WORLD_UP, 6);
    const dir = lookTarget.sub(dronePos).normalize();
    droneYaw = Math.atan2(-dir.x, -dir.z);
    dronePitch = Math.asin(clamp(dir.y, -0.92, 0.92));
  }

  function setCameraMode(mode: CameraMode): void {
    cameraMode = mode;
    hud.setActiveCamera(mode);
    controls.setDroneInputLocked(mode === 'drone');
    if (mode === 'trackside') {
      tracksideAnchorS = wrapMod(physics.state.s + 95, route.totalLength);
    } else if (mode === 'drone') {
      snapDroneAbove(physics.state.s);
    }
    lookYaw = 0;
    lookPitch = 0;
  }

  const FIXED_DT = 1 / 60;
  const MAX_PHYSICS_SUBSTEPS = 6;
  let physicsAccum = 0;

  function jumpToS(s: number, suggestedCam?: CameraMode, opts?: { isLegStart?: boolean }): void {
    const wrapped = wrapMod(s, route.totalLength);
    physics.jumpToS(wrapped, true);
    physicsAccum = 0;
    controls.easyLever = 0;
    controls.easySetBack = false;
    controls.regulator = 0;
    controls.brakeCmd = 0;
    controls.emergencyBrake = false;
    if (suggestedCam) setCameraMode(suggestedCam);
    else if (cameraMode === 'trackside') tracksideAnchorS = wrapMod(wrapped + 95, route.totalLength);
    else if (cameraMode === 'drone') snapDroneAbove(wrapped);

    let bestIdx = 0;
    let bestDist = Infinity;
    route.stations.forEach((st, idx) => {
      const d = wrapMod(st.s - wrapped, route.totalLength);
      if (d > 40 && d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    operations.setTargetStationByIndex(bestIdx, wrapped, !opts?.isLegStart);

    const sp = route.sampleAtS(wrapped);
    const focus = cameraMode === 'drone' ? dronePos : sp.pos;
    terrain.update(focus, 0, quality);
    track.update(focus);
    vegetation.update(focus);
  }

  function applyQuality(id: QualityTierId): void {
    qualityId = id;
    quality = QUALITY_PRESETS[id];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio));
    const useShadows = id === 'high' || id === 'medium';
    renderer.shadowMap.enabled = useShadows;
    sun.castShadow = useShadows;
    camera.far = quality.cameraFar;
    camera.updateProjectionMatrix();
    const fog = scene.fog as THREE.FogExp2;
    fog.density = quality.fogDensity;
    terrain.setFog(fogColor, quality.fogDensity);
    steam.setQuality(id);
    weather.setQuality(id);
  }

  const CAM_ORDER: CameraMode[] = ['cab', 'chase', 'trackside', 'drone', 'passenger'];
  function cycleCamera(): void {
    const idx = CAM_ORDER.indexOf(cameraMode);
    setCameraMode(CAM_ORDER[(idx + 1) % CAM_ORDER.length]);
  }

  const photoMode = new PhotoModeOverlay(document.body, {
    onTogglePause: (paused) => {
      isPaused = paused;
      if (paused) {
        const spNow = route.sampleAtS(physics.state.s);
        let landmark = BIOME_LABELS[spNow.biome];
        for (const st of route.stations) {
          if (Math.abs(st.s - physics.state.s) < 160) landmark = st.name;
        }
        if (spNow.onBridge) {
          landmark = physics.state.s < 8000 ? 'Glenmore Stone Viaduct' : 'Kestrel Gorge Viaduct';
        }
        photoMode.updateCaption({
          landmark,
          timeLabel: atmosphere.state.timeLabel,
          season: atmosphere.state.season,
          weatherLabel: weather.state.label,
        });
      }
    },
    onCameraChange: setCameraMode,
    renderFrame: () => {
      renderer.render(scene, camera);
      return canvas;
    },
  });

  const PROMPTS_KEY = 'highland_steam_1936_prompts_v1';
  const loadSeenPrompts = (): string[] => {
    try {
      const raw = localStorage.getItem(PROMPTS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  };
  const seenPrompts = new Set<string>(loadSeenPrompts());
  const persistPromptSeen = (id: string) => {
    seenPrompts.add(id);
    try { localStorage.setItem(PROMPTS_KEY, JSON.stringify([...seenPrompts])); } catch { /* ignore */ }
  };

  let activeLevelDef: LevelDef | null = null;
  let activeLevelRunner: LevelRunner | null = null;
  let lastLevelSnap: ReturnType<LevelRunner['step']> | null = null;

  const MEDAL_RANK: Record<MedalId, number> = { none: 0, bronze: 1, silver: 2, gold: 3 };
  function persistLevelResult(res: LevelScoreBreakdown): void {
    const saveKeys = [res.levelId];
    if (activeLevelDef?.careerRunId && activeLevelDef.careerRunId !== res.levelId) {
      saveKeys.push(activeLevelDef.careerRunId);
    }
    const prevMedal = careerSave.medals[res.levelId] ?? 'none';
    for (const key of saveKeys) {
      const prevBest = careerSave.bestScores[key] ?? -1;
      if (!res.failed && res.total > prevBest) {
        careerSave.bestScores[key] = res.total;
      }
      const pm = careerSave.medals[key] ?? 'none';
      if (!res.failed && MEDAL_RANK[res.medal] > MEDAL_RANK[pm]) {
        careerSave.medals[key] = res.medal;
      }
    }
    if (typeof res.repDelta === 'number' && res.repDelta !== 0) {
      careerSave.reputation = clamp(careerSave.reputation + res.repDelta, 0, 1000);
    }
    if (typeof res.poundsAwarded === 'number' && res.poundsAwarded > 0) {
      operations.addPounds(res.poundsAwarded);
    }
    if (!res.failed && activeLevelDef?.waterRefillAtFinish) {
      physics.state.waterLevel = Math.max(physics.state.waterLevel, 96);
    }
    if (!res.failed) {
      const repStr = (res.repDelta ?? 0) >= 0 ? `+${res.repDelta ?? 0}` : `${res.repDelta}`;
      const payStr = (res.poundsAwarded ?? 0) > 0 ? `, +£${res.poundsAwarded}` : '';
      careerSave.logEntries.push(
        `${activeLevelDef?.title ?? res.levelId}: ${res.total}/100 (${res.medal.toUpperCase()}, ${repStr} Rep${payStr})`,
      );
    } else if (MEDAL_RANK[prevMedal] >= 0) {
      careerSave.logEntries.push(
        `${activeLevelDef?.title ?? res.levelId}: FAILED (${res.repDelta ?? 0} Rep)`,
      );
    }
    saveCareer(careerSave);
  }

  const resultsModal = new ResultsModal(document.body, {
    onRetry: () => { retryLevel(); },
    onLogbook: () => { logbook.setOpen(true, careerSave, operations.pounds); },
    onFreeRoam: () => { exitLevelToFreeRoam(); },
    onTogglePause: (p) => setAnyPause(p),
  });

  const setAnyPause = (paused: boolean) => {
    isPaused = paused || photoMode.isOpen || logbook.isOpen || depot.isOpen || resultsModal.isOpen;
  };

  function recordMomentDiscovery(id: MomentId, logEntry: string): void {
    if (!careerSave.discoveredMoments.includes(id)) {
      careerSave.discoveredMoments.push(id);
      careerSave.logEntries.push(logEntry);
      careerSave.reputation = Math.min(1000, careerSave.reputation + 20);
      saveCareer(careerSave);
    }
  }

  const momentCallbacks = {
    onSpeak: (line: string) => callum.sayImmediate(line, { onSpeak: (t) => hud.showFiremanLine(t), onShovel: () => controls.triggerShovelCoal() }),
    onDiscover: recordMomentDiscovery,
    onPenalty: (id: string, repLoss: number, message: string) => {
      careerSave.reputation = Math.max(0, careerSave.reputation - repLoss);
      careerSave.logEntries.push(message);
      saveCareer(careerSave);
      operations.showToast(message, 'bad', 5.5);
      if (id === 'deer_hit') activeLevelRunner?.recordDeerHit();
    },
    onDeerCleared: () => {
      activeLevelRunner?.recordDeerCleared();
    },
    onTriggerBagpipes: () => audio.playBagpipes(),
    onCaption: (txt: string) => hud.showSoundCaption(txt),
  };

  function startLevel(level: LevelDef): void {
    activeLevelDef = level;
    activeLevelRunner = new LevelRunner(level, route, seenPrompts);
    lastLevelSnap = null;
    resultsModal.setOpen(false);
    activeRunMassTons = level.massTons;
    atmosphere.setTimePreset(level.timePreset);
    atmosphere.setSeason(level.season);
    weather.setPreset(level.weather);
    applyLocoAndUpgrades();

    const endIdx = Math.max(0, route.stations.findIndex((x) => x.id === level.endStationId));
    physics.resetForLevelStart(activeLevelRunner.startS);
    physicsAccum = 0;
    controls.easyLever = 0;
    controls.easySetBack = false;
    controls.regulator = 0;
    controls.reverser = 0.6;
    controls.brakeCmd = 0;
    controls.damper = 0.55;
    controls.injector = false;
    controls.emergencyBrake = false;
    controls.uiSandersOn = false;
    controls.sanders = false;

    operations.setScriptedLevel(
      activeLevelRunner.signals.map((sg) => ({ id: sg.id, aspect: sg.aspect })),
      activeLevelRunner.speedZones,
      activeLevelRunner.endS,
      level.brakingBoardOffsetsM,
      endIdx,
      activeLevelRunner.startS,
    );
    moments.configureForLevel(level.events.map((e) => ({ id: e.id, s: e.s })));
    setCameraMode('cab');
    const sp = route.sampleAtS(activeLevelRunner.startS);
    terrain.update(sp.pos, 0, quality);
    track.update(sp.pos);
    vegetation.update(sp.pos);
    const bm = Math.floor(level.bookedTimeSec / 60);
    const bs = String(level.bookedTimeSec % 60).padStart(2, '0');
    operations.showToast(`${level.title} — Booked ${bm}:${bs}`, 'good', 4.0);
    const briefLine = level.briefCallout ?? `Morning, driver! ${level.title} — ${level.subtitle}. Mind the speed boards and land a smooth stop!`;
    callum.sayImmediate(briefLine, {
      onSpeak: (t) => hud.showFiremanLine(t),
      onShovel: () => controls.triggerShovelCoal(),
    });
    setAnyPause(false);
  }

  function retryLevel(): void {
    if (activeLevelDef) startLevel(activeLevelDef);
  }

  function exitLevelToFreeRoam(): void {
    activeLevelDef = null;
    activeLevelRunner = null;
    lastLevelSnap = null;
    resultsModal.setOpen(false);
    operations.clearScriptedLevel();
    moments.configureForNormalPlay(atmosphere.state.season, weather.state.preset, atmosphere.state.timePreset);
    setAnyPause(false);
  }

  function startCareerRun(run: CareerRunDef): void {
    if (run.id !== 'free' && run.levelId) {
      const base = getFullLevelById(run.levelId);
      if (base) {
        startLevel({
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
        });
        return;
      }
    }
    exitLevelToFreeRoam();
    activeRunMassTons = run.massTons;
    atmosphere.setTimePreset(run.timePreset);
    atmosphere.setSeason(run.season);
    weather.setPreset(run.weather);
    applyLocoAndUpgrades();
    const st = route.stations.find((x) => x.id === run.startStationId) ?? route.stations[0];
    jumpToS(st.s, 'cab', { isLegStart: true });
    operations.showToast(`${run.title} — ${run.subtitle}`, 'good', 4.0);
    callum.sayImmediate(`All aboard for ${run.title}, driver! Mind the ${run.weather} rail.`, {
      onSpeak: (t) => hud.showFiremanLine(t),
      onShovel: () => controls.triggerShovelCoal(),
    });
  }

  const logbook = new LogbookModal(document.body, {
    onStartRun: startCareerRun,
    onStartLevel: startLevel,
    onTogglePause: setAnyPause,
  });

  const depot = new DepotModal(document.body, {
    onBuyUpgrade: (id: keyof UpgradeLevels) => {
      const spec = UPGRADE_CATALOG.find((u) => u.id === id);
      if (!spec) return;
      const lvl = careerSave.upgrades[id] ?? 0;
      if (lvl >= 3) return;
      const cost = spec.costs[lvl];
      if (!operations.spendPounds(cost)) return;
      careerSave.upgrades[id] = lvl + 1;
      saveCareer(careerSave);
      applyLocoAndUpgrades();
      depot.render(careerSave, operations.pounds);
      operations.showToast(`Installed ${spec.name} Lv ${lvl + 1}!`, 'good', 3.0);
    },
    onBuyOrSelectLoco: (locoSpec: LocoSpec) => {
      const owned = careerSave.ownedLocos.includes(locoSpec.id);
      if (!owned) {
        if (!operations.spendPounds(locoSpec.cost)) return;
        careerSave.ownedLocos.push(locoSpec.id);
        operations.showToast(`Purchased ${locoSpec.name}!`, 'good', 3.5);
      } else {
        operations.showToast(`Switched to ${locoSpec.name}`, 'info', 2.8);
      }
      careerSave.activeLocoId = locoSpec.id;
      saveCareer(careerSave);
      applyLocoAndUpgrades();
      depot.render(careerSave, operations.pounds);
    },
    onTogglePause: setAnyPause,
  });

  const routeMap = new RouteMapModal(document.body, route);

  const devMode = new URLSearchParams(window.location.search).get('dev') === '1';

  const accessibility = new AccessibilityModal(document.body, {
    initialQuality: qualityId,
    initialMixer: audio.mixer,
    onChange: (s) => {
      reducedMotion = s.reducedMotion;
      callum.mode = s.firemanMode;
      hud.setColorblindSignals(s.colorblindSignals);
      hud.setVisualCaptions(s.visualCaptions);
      routeMap.setColorblind(s.colorblindSignals);
    },
    onQualityChange: applyQuality,
    onAudioMixer: (patch) => {
      audio.unlock();
      audio.setMixer(patch);
    },
    onBeforeOpen: () => {
      accessibility.syncControls(audio.mixer, qualityId);
    },
    onResetCareer: () => {
      careerSave = defaultCareerSave();
      saveCareer(careerSave);
      operations.resetSave();
      applyLocoAndUpgrades();
    },
  });

  const hud = new DrivingHud(
    document.getElementById('hud-root')!,
    route.totalLength,
    route.bookmarks,
    qualityId,
    controls.mode,
    isMobile,
    devMode,
    {
      onCameraChange: setCameraMode,
      onCameraCycle: cycleCamera,
      onPhotoModeToggle: () => photoMode.toggle(),
      onLogbookToggle: () => logbook.toggle(careerSave, operations.pounds),
      onDepotToggle: () => depot.toggle(careerSave, operations.pounds),
      onMapToggle: () => routeMap.toggle(),
      onAccessToggle: () => accessibility.toggle(),
      onTriggerMoment: (id) => {
        moments.triggerMoment(
          id,
          (s) => jumpToS(s),
          (ti, se, wx) => {
            atmosphere.setTimePreset(ti);
            atmosphere.setSeason(se);
            weather.setPreset(wx);
          },
          momentCallbacks
        );
      },
      onTimePreset: (p) => atmosphere.setTimePreset(p),
      onSeasonChange: (s) => atmosphere.setSeason(s),
      onWeatherPreset: (w) => weather.setPreset(w),
      onAutoCycleToggle: (on) => atmosphere.setAutoCycle(on),
      onAutoWeatherToggle: (on) => weather.setAutoWeather(on),
      onJumpToS: jumpToS,
      onScrubS: (s) => jumpToS(s),
      onQualityChange: applyQuality,
      onModeToggle: () => controls.toggleMode(),
      onEasyLever: (v) => {
        if (v > 0) controls.emergencyBrake = false;
        controls.easyLever = v;
      },
      onSetBackToggle: () => {
        controls.easySetBack = !controls.easySetBack;
        if (controls.easySetBack) {
          controls.emergencyBrake = false;
          controls.easyLever = 0;
          operations.showToast('Set Back engaged (reverse capped at 10 MPH). Push Power to back up.', 'info', 3.5);
        }
      },
      onLevelRetry: () => { retryLevel(); },
      onRegulator: (v) => {
        if (v > 0) controls.emergencyBrake = false;
        controls.regulator = v;
      },
      onReverser: (v) => { controls.reverser = v; },
      onBrake: (v) => {
        if (v < 0.95) controls.emergencyBrake = false;
        controls.brakeCmd = v;
      },
      onDamper: (v) => { controls.damper = v; },
      onSandersToggle: (on) => {
        controls.uiSandersOn = on;
        controls.sanders = on;
      },
      onInjectorToggle: () => { controls.injector = !controls.injector; },
      onCoal: () => controls.triggerShovelCoal(),
      onWhistle: (down) => {
        controls.uiWhistleHeld = down;
        controls.setWhistle(down);
        if (down) hud.showSoundCaption('[Valley Whistle Echo]');
      },
      onEmergency: () => {
        controls.triggerEmergencyBrake(!controls.emergencyBrake);
        operations.showToast(
          controls.emergencyBrake ? 'EMERGENCY BRAKE APPLIED!' : 'Emergency brake released.',
          controls.emergencyBrake ? 'bad' : 'info',
          3.0
        );
      },
      onForceSignal: (aspect) => {
        operations.setUpcomingSignalAspect(aspect, physics.state.s);
        operations.showToast(`Dev: Next signal set to ${aspect.toUpperCase()}`, 'info', 2.5);
      },
      onResetSave: () => operations.resetSave(),
      onAudioMixer: (patch) => {
        audio.unlock();
        audio.setMixer(patch);
      },
    }
  );
  hud.setActiveCamera(cameraMode);
  // Apply persisted accessibility & locomotive/upgrades on startup
  reducedMotion = accessibility.settings.reducedMotion;
  callum.mode = accessibility.settings.firemanMode;
  hud.setColorblindSignals(accessibility.settings.colorblindSignals);
  hud.setVisualCaptions(accessibility.settings.visualCaptions);
  routeMap.setColorblind(accessibility.settings.colorblindSignals);
  applyLocoAndUpgrades();
  const initialLevelId = new URLSearchParams(window.location.search).get('level');
  if (initialLevelId) {
    const lvl = getFullLevelById(initialLevelId);
    if (lvl) startLevel(lvl);
    else moments.configureForNormalPlay(atmosphere.state.season, weather.state.preset, atmosphere.state.timePreset);
  } else {
    moments.configureForNormalPlay(atmosphere.state.season, weather.state.preset, atmosphere.state.timePreset);
  }

  // Camera, Photo Mode, Logbook, Depot, Route Map & Drone keys
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    heldDroneKeys.add(e.code);
    if (e.code === 'Digit1') setCameraMode('cab');
    else if (e.code === 'Digit2') setCameraMode('chase');
    else if (e.code === 'Digit3') setCameraMode('trackside');
    else if (e.code === 'Digit4') setCameraMode('drone');
    else if (e.code === 'Digit5') setCameraMode('passenger');
    else if (e.code === 'KeyP') photoMode.toggle();
    else if (e.code === 'KeyL') logbook.toggle(careerSave, operations.pounds);
    else if (e.code === 'KeyD' && cameraMode !== 'drone') depot.toggle(careerSave, operations.pounds);
    else if (e.code === 'KeyM') routeMap.toggle();
    else if (e.code === 'Escape') {
      if (photoMode.isOpen) photoMode.setOpen(false);
      if (logbook.isOpen) logbook.setOpen(false);
      if (depot.isOpen) depot.setOpen(false);
      if (routeMap.isOpen) routeMap.setOpen(false);
      if (accessibility.isOpen) accessibility.setOpen(false);
    }
  });
  window.addEventListener('keyup', (e) => heldDroneKeys.delete(e.code));

  // Multi-touch safe Raycast 3D Cab Control Drag + Canvas Drag-Look
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let activeLookPtrId: number | null = null;
  let activeCabPtrId: number | null = null;
  let activeCabCtrl: { id: CabControlId; tip: string } | null = null;
  let ptrX = 0;
  let ptrY = 0;
  let cabPtrX = 0;
  let cabPtrY = 0;

  function raycastCab(clientX: number, clientY: number): { id: CabControlId; tip: string } | null {
    if (cameraMode !== 'cab') return null;
    ndc.x = (clientX / window.innerWidth) * 2 - 1;
    ndc.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    return cab.hitTest(raycaster);
  }

  canvas.addEventListener('pointerdown', (e) => {
    const hit = raycastCab(e.clientX, e.clientY);
    if (hit && activeCabPtrId === null) {
      activeCabPtrId = e.pointerId;
      activeCabCtrl = hit;
      cabPtrX = e.clientX;
      cabPtrY = e.clientY;
      hud.setFloatingTip(hit.tip, e.clientX, e.clientY);

      if (hit.id === 'sander') {
        controls.uiSandersOn = !controls.uiSandersOn;
        controls.sanders = controls.uiSandersOn;
      } else if (hit.id === 'injector') {
        controls.injector = !controls.injector;
      } else if (hit.id === 'whistle') {
        audio.unlock();
        cabWhistlePull = 0.65;
        controls.uiWhistleHeld = true;
        controls.setWhistle(true);
      } else if (hit.id === 'firebox') {
        if (cab.isFireboxOpen()) {
          controls.triggerShovelCoal();
        } else {
          cab.setFireboxOpen(true);
          operations.showToast('Firebox doors open — tap again to shovel coal!', 'info', 2.4);
        }
      }
      return;
    }

    if (activeLookPtrId !== null) return;
    activeLookPtrId = e.pointerId;
    ptrX = e.clientX;
    ptrY = e.clientY;
  });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerId === activeCabPtrId && activeCabCtrl) {
      const dx = e.clientX - cabPtrX;
      const dy = e.clientY - cabPtrY;
      cabPtrX = e.clientX;
      cabPtrY = e.clientY;
      cab.applyDrag(activeCabCtrl.id, dx, dy, physics.state);
      hud.setFloatingTip(activeCabCtrl.tip, e.clientX, e.clientY);
      return;
    }

    if (e.pointerId === activeLookPtrId) {
      const dx = e.clientX - ptrX;
      const dy = e.clientY - ptrY;
      ptrX = e.clientX;
      ptrY = e.clientY;
      if (cameraMode === 'drone') {
        droneYaw -= dx * 0.0045;
        dronePitch = clamp(dronePitch - dy * 0.004, -1.35, 1.35);
      } else {
        lookYaw = clamp(lookYaw - dx * 0.0045, -1.35, 1.35);
        lookPitch = clamp(lookPitch - dy * 0.0038, -0.75, 0.65);
      }
      return;
    }

    // Hover tooltip on 3D cab controls (mouse)
    if (e.pointerType === 'mouse' && cameraMode === 'cab') {
      const hit = raycastCab(e.clientX, e.clientY);
      if (hit) {
        canvas.style.cursor = 'pointer';
        hud.setFloatingTip(hit.tip, e.clientX, e.clientY);
      } else {
        canvas.style.cursor = 'grab';
        hud.setFloatingTip(null, 0, 0);
      }
    }
  });

  const endPtr = (e: PointerEvent) => {
    if (e.pointerId === activeCabPtrId) {
      if (activeCabCtrl?.id === 'whistle') {
        cabWhistlePull = 0;
        controls.uiWhistleHeld = false;
        controls.setWhistle(false);
      }
      activeCabPtrId = null;
      activeCabCtrl = null;
      hud.setFloatingTip(null, 0, 0);
    }
    if (e.pointerId === activeLookPtrId) {
      activeLookPtrId = null;
    }
  };
  window.addEventListener('pointerup', endPtr);
  window.addEventListener('pointercancel', endPtr);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Warm initial chunks around Braehead Halt before dismissing loader
  const startSmp = route.sampleAtS(startS);
  terrain.update(startSmp.pos, 0, quality);
  track.update(startSmp.pos);
  vegetation.update(startSmp.pos);
  setLoading('Highland No. 42 steaming — all aboard!', 100);
  setTimeout(() => document.getElementById('loading-overlay')?.classList.add('hidden'), 260);

  // Main animation loop
  const clock = new THREE.Clock();
  const basisMat = new THREE.Matrix4();
  const fwd = new THREE.Vector3();
  const rightV = new THREE.Vector3();
  const tmpFogColor = new THREE.Color();
  const tmpNegTan = new THREE.Vector3();
  const locoVelWorld = new THREE.Vector3();
  let fpsFrames = 0;
  let lastFpsTime = performance.now();
  let currentFps = 60;

  function animate(): void {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    fpsFrames++;
    const now = performance.now();
    if (now - lastFpsTime >= 450) {
      currentFps = Math.round((fpsFrames * 1000) / (now - lastFpsTime));
      fpsFrames = 0;
      lastFpsTime = now;
    }

    const ctrl = controls.update(dt, physics.state.absSpeedMPH);
    if (!isPaused) {
      physicsAccum = Math.min(physicsAccum + dt, FIXED_DT * MAX_PHYSICS_SUBSTEPS);
      let substeps = 0;
      while (physicsAccum >= FIXED_DT && substeps < MAX_PHYSICS_SUBSTEPS) {
        const spPre = route.sampleAtS(physics.state.s);
        physics.step(FIXED_DT, ctrl, spPre, route.totalLength, weather.state.railWetness, weather.state.snowCover);
        physicsAccum -= FIXED_DT;
        substeps++;
      }
    } else {
      physicsAccum = 0;
    }
    const sp = route.sampleAtS(physics.state.s);

    const opsTel = operations.update(
      isPaused ? 0 : dt,
      physics,
      () => {
        controls.triggerEmergencyBrake(true);
        activeLevelRunner?.recordSpad();
      },
      () => { controls.easyLever = 0; controls.regulator = 0; controls.easySetBack = false; },
      () => { controls.easySetBack = false; }
    );
    if (controls.easySetBack && opsTel.signedDistanceToStationM >= 0) {
      controls.easySetBack = false;
      controls.easyLever = 0;
      operations.showToast('Back at stop mark — Set Back disengaged.', 'info', 2.6);
    }

    if (activeLevelRunner && !isPaused) {
      lastLevelSnap = activeLevelRunner.step(dt, physics.state, {
        onCallumSay: (line) => callum.sayImmediate(line, {
          onSpeak: (t) => hud.showFiremanLine(t),
          onShovel: () => controls.triggerShovelCoal(),
        }),
        onPromptSeen: persistPromptSeen,
        onFinish: (res) => {
          persistLevelResult(res);
          const best = careerSave.bestScores[res.levelId] ?? res.total;
          resultsModal.show(activeLevelDef?.title ?? res.levelId, res, best);
        },
      });
    }

    if (!isPaused) {
      callum.update(
        dt,
        physics,
        controls,
        sp.grade * 100,
        opsTel.upcomingSignal?.aspect ?? null,
        opsTel.upcomingSignal?.distanceM ?? 9999,
        {
          onSpeak: (t) => hud.showFiremanLine(t),
          onShovel: () => controls.triggerShovelCoal(),
        }
      );
    }
    const mState = moments.update(
      isPaused ? 0 : dt,
      physics.state,
      ctrl.whistle,
      atmosphere.state.timePreset,
      weather.state.mistAmount,
      momentCallbacks,
      atmosphere.state.season,
      weather.state.snowAmount,
    );
    physics.mods.snowdriftDragN = mState.snowdriftDragN;
    atmosphere.setAuroraOpacity(mState.auroraTarget);
    routeMap.update(physics.state.s, opsTel.upcomingSignal?.aspect);

    // Position locomotive & animate wheels + Walschaerts valve gear
    loco.group.position.copy(sp.pos);
    tmpNegTan.copy(sp.tan).negate();
    basisMat.makeBasis(sp.right, sp.up, tmpNegTan);
    loco.group.quaternion.setFromRotationMatrix(basisMat);
    loco.update(physics.state.wheelAngleRad, physics.state.effReverser);

    // Articulate tender (dynamic coal height), 3 coaches & brake van along spline
    consist.update(physics.state.s, physics.state.wheelTravelM, physics.state.coalBed, route);

    // Update Milestone 5 atmosphere & dynamic rolling weather
    const wx = weather.update(
      isPaused ? dt * 0.25 : dt,
      camera.position,
      physics.state.speedMs,
      atmosphere.state.season,
      atmosphere.state.seasonSnowBias,
      sp.inTunnel
    );
    const atm = atmosphere.update(
      isPaused ? dt * 0.15 : dt,
      camera.position,
      wx.rainAmount,
      wx.mistAmount,
      quality.fogDensity,
      sp.inTunnel
    );

    // Sync lights, shadows, headlamp, warm night lamps, snow cover & wind sway
    sun.color.copy(atm.sunColor);
    sun.intensity = atm.sunIntensity;
    sun.position.copy(sp.pos).addScaledVector(atm.sunDir, 900);
    sun.target.position.copy(sp.pos);
    hemi.color.copy(atm.hemiSky);
    hemi.groundColor.copy(atm.hemiGround);
    hemi.intensity = atm.hemiIntensity;
    fill.intensity = atm.fillIntensity;
    renderer.toneMappingExposure = atm.exposure;

    loco.setHeadlamp(atm.headlampFactor);
    consist.setNightAndSnow(atm.lampFactor, wx.snowCover);
    structures.setAtmosphere(atm.lampFactor, wx.snowCover);
    track.setSnowCover(wx.snowCover);
    vegetation.setSeasonAndWeather(atm.seasonFoliageTint, wx.snowCover, wx.windStrength, dt);

    // Animate interactive 3D cab controls, gauges, rain-on-glass & flickering firebox light
    cab.update(dt, physics.state, ctrl.sanders, ctrl.injector, ctrl.whistle, sp.inTunnel, wx.rainAmount);

    // Update billowing steam, wheel-locked chuffs, whistle/safety/cylinder jets & tunnel steam
    locoVelWorld.copy(sp.tan).multiplyScalar(physics.state.speedMs);
    steam.update(isPaused ? 0 : dt, loco, physics.state, ctrl.whistle, sp.inTunnel, sp.pos.y, locoVelWorld);

    // Camera modes (+ speed-scaled cab sway & wheelslip shudder!)
    if (cameraMode === 'cab') {
      const motionScale = reducedMotion ? 0.12 : 1.0;
      const swayAmt = Math.min(0.05, physics.state.absSpeedMPH * 0.001) * motionScale;
      const slipShake = physics.state.slipActive ? (Math.random() - 0.5) * 0.045 * physics.state.wheelSlip * motionScale : 0;
      const swayX = Math.sin(physics.state.cabSwayPhase * 0.7) * swayAmt + slipShake;
      const swayY = Math.abs(Math.sin(physics.state.cabSwayPhase * 1.4)) * swayAmt * 0.6;

      // Driver leaning slightly out the right cab window for a crisp unobstructed view of the line ahead
      const isNarrowPortrait = camera.aspect < 0.85;
      const eyeRight = isNarrowPortrait ? 1.44 : 1.50;
      const eyeTan = isNarrowPortrait ? -1.66 : -1.48;
      const yawBase = isNarrowPortrait ? 0.02 : 0.03;
      const eye = sp.pos.clone()
        .addScaledVector(sp.right, eyeRight + swayX)
        .addScaledVector(sp.up, 2.86 + swayY)
        .addScaledVector(sp.tan, eyeTan);
      camera.position.copy(eye);
      const qBase = new THREE.Quaternion().setFromRotationMatrix(basisMat);
      const qLook = new THREE.Quaternion().setFromEuler(new THREE.Euler(lookPitch - 0.045, lookYaw + yawBase, 0, 'YXZ'));
      camera.quaternion.copy(qBase).multiply(qLook);
    } else if (cameraMode === 'chase') {
      if (sp.inTunnel) {
        const camPos = sp.pos.clone()
          .addScaledVector(sp.tan, 15.5)
          .addScaledVector(sp.flatRight, 0.85)
          .addScaledVector(WORLD_UP, 3.6);
        camera.position.copy(camPos);
        camera.lookAt(sp.pos.x, sp.pos.y + 2.4, sp.pos.z);
      } else {
        // Three-quarter rear-right framing showing the whole locomotive, valve gear, tender & track ahead;
        // slightly higher and tucked at stations to clear the stone goods shed roof cleanly.
        const yaw = lookYaw + (sp.isStation ? 0.44 : 0.72);
        const orbitDist = sp.isStation ? 20.5 : 18.5;
        const upOff = (sp.isStation ? 7.8 : 5.4) - lookPitch * 12;
        const targetPos = sp.pos.clone()
          .addScaledVector(sp.tan, 2.2)
          .addScaledVector(WORLD_UP, 2.4);
        const camPos = targetPos.clone()
          .addScaledVector(sp.tan, -Math.cos(yaw) * orbitDist)
          .addScaledVector(sp.flatRight, Math.sin(yaw) * orbitDist)
          .addScaledVector(WORLD_UP, upOff - 2.4);
        camera.position.copy(camPos);
        camera.lookAt(targetPos);
      }
    } else if (cameraMode === 'trackside') {
      const anchor = route.sampleAtS(tracksideAnchorS);
      if (anchor.pos.distanceTo(sp.pos) > 220) {
        tracksideAnchorS = wrapMod(physics.state.s + 95, route.totalLength);
      }
      const ts = route.sampleAtS(tracksideAnchorS);
      const side = ts.inTunnel ? 0 : 12;
      const upOff = ts.inTunnel ? 3.2 : 5.2;
      camera.position.copy(ts.pos).addScaledVector(ts.flatRight, side).addScaledVector(WORLD_UP, upOff);
      camera.lookAt(sp.pos.x, sp.pos.y + 2.2, sp.pos.z);
    } else if (cameraMode === 'passenger') {
      // 5 · Passenger Window: leaning slightly out the right window of Coach 1 (No. 4201 First Class) looking ahead
      const coachObj = consist.getPassengerWindowObject();
      const swayP = Math.sin(physics.state.cabSwayPhase * 0.55) * Math.min(0.035, physics.state.absSpeedMPH * 0.0007);
      const winPos = new THREE.Vector3(1.92, 2.98 + swayP, -0.5);
      coachObj.localToWorld(winPos);
      camera.position.copy(winPos);
      const lookFwd = new THREE.Vector3(1.8, 2.55, -26.0);
      coachObj.localToWorld(lookFwd);
      camera.lookAt(lookFwd);
      if (Math.abs(lookYaw) > 0.001 || Math.abs(lookPitch) > 0.001) {
        const qAdd = new THREE.Quaternion().setFromEuler(new THREE.Euler(lookPitch * 0.7, lookYaw * 0.9, 0, 'YXZ'));
        camera.quaternion.multiply(qAdd);
      }
    } else {
      const moveSpeed = (heldDroneKeys.has('ShiftLeft') || heldDroneKeys.has('ShiftRight') ? 280 : 95) * dt;
      fwd.set(-Math.sin(droneYaw) * Math.cos(dronePitch), Math.sin(dronePitch), -Math.cos(droneYaw) * Math.cos(dronePitch)).normalize();
      rightV.crossVectors(fwd, WORLD_UP).normalize();
      if (heldDroneKeys.has('KeyW')) dronePos.addScaledVector(fwd, moveSpeed);
      if (heldDroneKeys.has('KeyS')) dronePos.addScaledVector(fwd, -moveSpeed);
      if (heldDroneKeys.has('KeyD')) dronePos.addScaledVector(rightV, moveSpeed);
      if (heldDroneKeys.has('KeyA')) dronePos.addScaledVector(rightV, -moveSpeed);
      if (heldDroneKeys.has('KeyE') || heldDroneKeys.has('Space')) dronePos.y += moveSpeed;
      if (heldDroneKeys.has('KeyQ')) dronePos.y -= moveSpeed;
      camera.position.copy(dronePos);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(dronePitch, droneYaw, 0);
    }

    // Update layered steam soundscape, whistle echo & real-time acoustic zone (after camera position is updated for Trackside Doppler)
    const whistlePull = cabWhistlePull > 0.04 ? cabWhistlePull : (ctrl.whistle ? 1.0 : 0);
    let dopplerRatio = 1.0;
    if (cameraMode === 'trackside' && physics.state.absSpeedMPH > 0.5) {
      const toCam = rightV.subVectors(camera.position, sp.pos);
      const dist = toCam.length();
      if (dist > 1) {
        toCam.multiplyScalar(1 / dist);
        const radialVel = locoVelWorld.dot(toCam); // positive approaching camera
        dopplerRatio = clamp(343 / Math.max(250, 343 - radialVel), 0.86, 1.16);
      }
    }
    audio.update({
      dt,
      phys: physics.state,
      whistlePull,
      inTunnel: sp.inTunnel,
      onBridge: sp.onBridge,
      isCabCam: cameraMode === 'cab',
      isTracksideCam: cameraMode === 'trackside',
      curvature: sp.curvature,
      elevM: sp.pos.y,
      fireboxOpen: cab.isFireboxOpen(),
      sandersOn: ctrl.sanders,
      dopplerRatio,
      rainAmount: wx.rainAmount,
      windStrength: wx.windStrength,
    });

    // Volumetric-feel fog transition reacting to dawn mist, elevation, weather & spiral tunnel
    const fog = scene.fog as THREE.FogExp2;
    const weatherFogBoost = 1 + wx.mistAmount * 0.65 + wx.rainAmount * 0.55 + wx.snowAmount * 0.72;
    const targetDensity = sp.inTunnel && cameraMode !== 'drone'
      ? 0.0085
      : atm.fogDensityBase * weatherFogBoost;
    fog.density = THREE.MathUtils.lerp(fog.density, targetDensity, Math.min(1, dt * 3));
    tmpFogColor.copy(sp.inTunnel && cameraMode !== 'drone' ? tmpFogColor.setHex(0x141210) : atm.fogColor);
    fogColor.lerp(tmpFogColor, Math.min(1, dt * 3));
    scene.background = fogColor;
    terrain.setFog(fogColor, fog.density);
    terrain.setAtmosphere(
      atm.sunDir,
      atm.sunColor,
      atm.hemiSky,
      atm.hemiGround,
      atm.waterDeep,
      atm.waterSky,
      atm.waterSun,
      atm.seasonGrassTint,
      atm.seasonPeatTint,
      wx.snowCover
    );

    // Stream world chunks/sectors
    terrain.update(camera.position, dt, quality);
    track.update(camera.position);
    vegetation.update(camera.position);

    hud.update({
      physics: physics.state,
      ops: opsTel,
      audio: audio.getTelemetry(),
      audioMixer: audio.mixer,
      mode: ctrl.mode,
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
      totalLength: route.totalLength,
      fps: currentFps,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      cameraMode,
      level: lastLevelSnap,
      gradientAhead: activeLevelRunner
        ? sampleGradientAhead(route, physics.state.s, activeLevelRunner.endS, 1500, 15)
        : [],
    });

    renderer.render(scene, camera);
  }

  // Lightweight inspection helper for deterministic before/after verification & draw-call reporting
  const statsEl = document.createElement('div');
  statsEl.id = 'debug-stats';
  statsEl.style.display = 'none';
  if (devMode) document.body.appendChild(statsEl);

  const readDebugStats = () => ({
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    s: Math.round(physics.state.s * 10) / 10,
    cameraMode,
    fps: currentFps,
    timePreset: atmosphere.state.timePreset,
    exposure: Math.round(renderer.toneMappingExposure * 1000) / 1000,
  });

  if (devMode) {
    const params = new URLSearchParams(window.location.search);
    const qS = params.get('s');
    const qCam = params.get('cam') as CameraMode | null;
    const qYaw = params.get('yaw');
    const qPitch = params.get('pitch');
    const qTime = params.get('time') as 'dawn' | 'golden' | 'dusk' | 'night' | null;
    const qWx = params.get('wx') as 'clear' | 'mist' | 'rain' | 'snow' | null;
    if (qTime) atmosphere.setTimePreset(qTime);
    if (qWx) weather.setPreset(qWx);
    if (qS !== null && !Number.isNaN(Number(qS))) physics.jumpToS(wrapMod(Number(qS), route.totalLength), true);
    if (qCam && ['cab', 'chase', 'trackside', 'drone', 'passenger'].includes(qCam)) setCameraMode(qCam);
    if (qYaw !== null && !Number.isNaN(Number(qYaw))) lookYaw = Number(qYaw);
    if (qPitch !== null && !Number.isNaN(Number(qPitch))) lookPitch = Number(qPitch);
    window.setInterval(() => {
      const json = JSON.stringify(readDebugStats());
      statsEl.setAttribute('data-stats', json);
      statsEl.textContent = json;
    }, 300);
  }

  (window as unknown as Record<string, unknown>).__steamDebug = {
    getStats: readDebugStats,
    setView: (sPos: number, mode?: CameraMode, yaw = 0, pitch = 0) => {
      physics.jumpToS(wrapMod(sPos, route.totalLength), true);
      if (mode) setCameraMode(mode);
      lookYaw = yaw;
      lookPitch = pitch;
    },
    setTime: (preset: 'dawn' | 'golden' | 'dusk' | 'night') => {
      atmosphere.setTimePreset(preset);
    },
    setWeather: (w: 'clear' | 'mist' | 'rain' | 'snow') => {
      weather.setPreset(w);
    },
    setMode: (mode: 'easy' | 'driver') => {
      controls.setMode(mode);
    },
    getStations: () => route.stations.map((st) => ({ id: st.id, s: st.s })),
  };

  animate();
}

bootstrap().catch((err) => {
  console.error(err);
  setLoading(`Failed to initialize: ${err instanceof Error ? err.message : String(err)}`, 100);
});
