import * as THREE from 'three';
import { clamp, expLerpFactor, lerp } from './noise';

export type TimeOfDayPreset = 'dawn' | 'golden' | 'dusk' | 'night';
export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export interface AtmosphereState {
  timeHours: number;
  timePreset: TimeOfDayPreset;
  season: SeasonId;
  autoCycle: boolean;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fillIntensity: number;
  fogColor: THREE.Color;
  fogDensityBase: number;
  heightFogBaseY: number;
  heightFogFalloff: number;
  heightFogDensity: number;
  heightFogColor: THREE.Color;
  waterDeep: THREE.Color;
  waterSky: THREE.Color;
  waterSun: THREE.Color;
  lampFactor: number;       // 0 (day) -> 1 (dusk/night)
  headlampFactor: number;   // 0 (day) -> 1 (dusk/night)
  exposure: number;
  seasonGrassTint: THREE.Color;
  seasonPeatTint: THREE.Color;
  seasonFoliageTint: THREE.Color;
  seasonSnowBias: number;   // 0..0.85 baseline snow in winter
  sunShaftOpacity: number;
  starOpacity: number;
  timeLabel: string;
}

interface LightingKeyframe {
  hour: number;
  top: number;
  mid: number;
  horizon: number;
  sun: number;
  sunInt: number;
  sunElev: number;
  sunAz: number;
  hemiSky: number;
  hemiGnd: number;
  hemiInt: number;
  fillInt: number;
  fog: number;
  fogMul: number;
  hFogBaseY: number;
  hFogFalloff: number;
  hFogDensity: number;
  hFogColor: number;
  waterDeep: number;
  waterSky: number;
  lamp: number;
  exposure: number;
  shafts: number;
  stars: number;
}

const KEYFRAMES: LightingKeyframe[] = [
  // Starry Night (midnight)
  {
    hour: 0.0, top: 0x050b18, mid: 0x0d1b30, horizon: 0x1a2840,
    sun: 0x8fb4e8, sunInt: 0.34, sunElev: 0.55, sunAz: -1.1,
    hemiSky: 0x223859, hemiGnd: 0x12151a, hemiInt: 0.42, fillInt: 0.22,
    fog: 0x121d2e, fogMul: 1.05,
    hFogBaseY: 14, hFogFalloff: 0.032, hFogDensity: 0.42, hFogColor: 0x1b283d,
    waterDeep: 0x06121d, waterSky: 0x1b2d47,
    lamp: 1.0, exposure: 1.02, shafts: 0.0, stars: 1.0,
  },
  // Dawn Mist (1936 default!)
  {
    hour: 6.45, top: 0x355c8b, mid: 0x989fb6, horizon: 0xe8c4aa,
    sun: 0xffd5a6, sunInt: 1.48, sunElev: 0.24, sunAz: -0.78,
    hemiSky: 0xbad0e8, hemiGnd: 0x7d7664, hemiInt: 1.32, fillInt: 0.72,
    fog: 0xd6c7be, fogMul: 1.28,
    hFogBaseY: 16, hFogFalloff: 0.028, hFogDensity: 0.78, hFogColor: 0xe6d6c8,
    waterDeep: 0x224659, waterSky: 0xdebda8,
    lamp: 0.48, exposure: 0.95, shafts: 0.36, stars: 0.06,
  },
  // Midday / Bright Highland morning
  {
    hour: 12.0, top: 0x2f6397, mid: 0x7ea7c9, horizon: 0xcad6df,
    sun: 0xfff0d6, sunInt: 1.68, sunElev: 0.72, sunAz: -0.45,
    hemiSky: 0xbddcf2, hemiGnd: 0x827864, hemiInt: 1.30, fillInt: 0.80,
    fog: 0xc9d4dc, fogMul: 0.90,
    hFogBaseY: 10, hFogFalloff: 0.040, hFogDensity: 0.22, hFogColor: 0xd0dce4,
    waterDeep: 0x1e4c61, waterSky: 0x99bdd6,
    lamp: 0.0, exposure: 0.96, shafts: 0.06, stars: 0.0,
  },
  // Golden Hour
  {
    hour: 17.6, top: 0x30527f, mid: 0xa48c7e, horizon: 0xf0bc86,
    sun: 0xffc988, sunInt: 1.65, sunElev: 0.22, sunAz: 0.72,
    hemiSky: 0xc9b4a4, hemiGnd: 0x7a6652, hemiInt: 1.24, fillInt: 0.68,
    fog: 0xdabca0, fogMul: 1.12,
    hFogBaseY: 12, hFogFalloff: 0.036, hFogDensity: 0.34, hFogColor: 0xe5c7a6,
    waterDeep: 0x234052, waterSky: 0xe3b58c,
    lamp: 0.28, exposure: 0.94, shafts: 0.38, stars: 0.0,
  },
  // Dusk (deep violet-amber twilight)
  {
    hour: 19.8, top: 0x192042, mid: 0x4b3b66, horizon: 0xc77b64,
    sun: 0xff9266, sunInt: 0.78, sunElev: 0.08, sunAz: 1.05,
    hemiSky: 0x565282, hemiGnd: 0x43353e, hemiInt: 0.82, fillInt: 0.42,
    fog: 0x433954, fogMul: 1.18,
    hFogBaseY: 18, hFogFalloff: 0.026, hFogDensity: 0.72, hFogColor: 0x5c5373,
    waterDeep: 0x122336, waterSky: 0x624869,
    lamp: 0.92, exposure: 0.98, shafts: 0.10, stars: 0.65,
  },
  // Wrap to Starry Night
  {
    hour: 24.0, top: 0x050b18, mid: 0x0d1b30, horizon: 0x1a2840,
    sun: 0x8fb4e8, sunInt: 0.34, sunElev: 0.55, sunAz: -1.1,
    hemiSky: 0x223859, hemiGnd: 0x12151a, hemiInt: 0.42, fillInt: 0.22,
    fog: 0x121d2e, fogMul: 1.05,
    hFogBaseY: 14, hFogFalloff: 0.032, hFogDensity: 0.42, hFogColor: 0x1b283d,
    waterDeep: 0x06121d, waterSky: 0x1b2d47,
    lamp: 1.0, exposure: 1.02, shafts: 0.0, stars: 1.0,
  },
];

const PRESET_HOURS: Record<TimeOfDayPreset, number> = {
  dawn: 6.45,
  golden: 17.6,
  dusk: 19.8,
  night: 23.2,
};

const PRESET_LABELS: Record<TimeOfDayPreset, string> = {
  dawn: 'Dawn Mist',
  golden: 'Golden Hour',
  dusk: 'Dusk Twilight',
  night: 'Starry Night',
};

const SEASON_PALETTES: Record<SeasonId, { grass: number; peat: number; foliage: number; snowBias: number }> = {
  spring: { grass: 0xbfecad, peat: 0xccb8a8, foliage: 0xa8e09e, snowBias: 0.0 },
  summer: { grass: 0xffffff, peat: 0xffffff, foliage: 0xffffff, snowBias: 0.0 },
  autumn: { grass: 0xd9be8a, peat: 0xd49c74, foliage: 0xd8a86a, snowBias: 0.0 },
  winter: { grass: 0xc2ccd4, peat: 0xbac0c8, foliage: 0xc8d8df, snowBias: 0.78 },
};

export interface AtmosphereSystem {
  skyDome: THREE.Mesh;
  sunShafts: THREE.Group;
  state: AtmosphereState;
  setTimePreset(preset: TimeOfDayPreset): void;
  setSeason(season: SeasonId): void;
  setAutoCycle(on: boolean): void;
  setAuroraOpacity(opacity: number): void;
  bakeEnvironment(renderer: THREE.WebGLRenderer, force?: boolean): THREE.Texture | null;
  invalidateEnvironment(): void;
  update(dt: number, cameraPos: THREE.Vector3, rainAmount: number, mistAmount: number, baseFogDensity: number, inTunnel: boolean): AtmosphereState;
  dispose(): void;
}

export function createAtmosphereSystem(
  _softSprite?: THREE.CanvasTexture,
  _cloudCount = 12
): AtmosphereSystem {
  const skyGeo = new THREE.SphereGeometry(1850, 32, 22);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.55, 0.24, -0.78).normalize() },
      uTopColor: { value: new THREE.Color(0x2d4e78) },
      uMidColor: { value: new THREE.Color(0x8c8fa8) },
      uHorizonColor: { value: new THREE.Color(0xe6baa0) },
      uSunColor: { value: new THREE.Color(0xffd2a1) },
      uStarOpacity: { value: 0.08 },
      uAuroraOpacity: { value: 0.0 },
      uCloudCover: { value: 0.42 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform float uStarOpacity;
      uniform float uAuroraOpacity;
      uniform float uCloudCover;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        vec3 sunDir = normalize(uSunDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.26, h));
        col = mix(col, uTopColor, smoothstep(0.22, 0.86, h));

        // Soft low-sun atmospheric glow & controlled crisp disc (avoids white clipping)
        float sunAmt = max(dot(d, sunDir), 0.0);
        col += uSunColor * pow(sunAmt, 7.0) * 0.16;
        col += uSunColor * pow(sunAmt, 24.0) * 0.12;
        float sunDisc = smoothstep(0.9965, 0.9996, sunAmt);
        col += mix(uSunColor, vec3(1.0, 0.97, 0.90), 0.45) * sunDisc * 0.56;

        // Crisp procedural starfield at dusk & starry night
        if (uStarOpacity > 0.01 && d.y > 0.05) {
          vec2 starUV = vec2(atan(d.x, d.z) * 42.0, d.y * 82.0);
          vec2 cell = floor(starUV);
          vec2 f = fract(starUV) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 0.968) {
            float tw = 0.72 + 0.28 * sin(uTime * 2.2 + rnd * 90.0);
            float dist = length(f);
            float star = smoothstep(0.20, 0.02, dist) * tw * uStarOpacity * smoothstep(0.05, 0.28, d.y);
            col += mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.93, 0.80), fract(rnd * 17.3)) * star * 1.35;
          }
        }

        // Shimmering green-and-violet Aurora Borealis ribbons arching over the Snowy Summit Pass!
        if (uAuroraOpacity > 0.01 && d.y > 0.08) {
          float w1 = sin(d.x * 6.5 + d.z * 2.2 + uTime * 0.42) * 0.14;
          float w2 = cos(d.x * 11.0 - d.z * 3.5 + uTime * 0.65) * 0.06;
          float bandY = abs(d.y - (0.38 + w1 + w2));
          float ribbon = exp(-bandY * bandY * 42.0);
          float shimmer = 0.65 + 0.35 * sin(d.x * 24.0 + uTime * 1.15);
          float curtain = smoothstep(0.08, 0.24, d.y) * smoothstep(0.92, 0.48, d.y);
          vec3 aurCol = mix(vec3(0.04, 0.78, 0.36), vec3(0.24, 0.06, 0.72), smoothstep(0.26, 0.56, d.y));
          col += aurCol * ribbon * shimmer * curtain * uAuroraOpacity * 1.05;
        }

        // Phase 10: 2-octave wind-drifted procedural fBM clouds (0 extra draw calls)
        if (d.y > 0.04) {
          vec2 cUV = d.xz / (d.y + 0.18) * 1.35 + vec2(uTime * 0.0085, uTime * 0.0032);
          float fbm = vnoise(cUV) * 0.66 + vnoise(cUV * 2.15 + vec2(3.7, -2.1)) * 0.34;
          float thresh = mix(0.66, 0.32, clamp(uCloudCover, 0.0, 1.0));
          float density = smoothstep(thresh, thresh + 0.26, fbm);
          float horizonFade = smoothstep(0.04, 0.22, d.y);
          float nightFade = 1.0 - smoothstep(0.25, 0.85, uStarOpacity) * 0.82;
          float silver = pow(sunAmt, 4.0) * 0.55;
          vec3 cBase = mix(uHorizonColor * 1.04, vec3(0.84, 0.82, 0.76), 0.42);
          vec3 cLit = cBase + uSunColor * silver;
          col = mix(col, cLit, density * horizonFade * nightFade * (0.36 + uCloudCover * 0.42));
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;

  // Lightweight crepuscular god-ray sun shafts with soft edge & vertical fade
  const sunShafts = new THREE.Group();
  sunShafts.frustumCulled = false;
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffdeb3) },
      uOpacity: { value: 0.16 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        float rim = abs(dot(normalize(vNormalV), normalize(vViewPos)));
        float softEdge = pow(rim, 2.2);
        float vertFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float alpha = softEdge * vertFade * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const shaftGeo = new THREE.ConeGeometry(130, 720, 20, 1, true);
  shaftGeo.translate(0, -360, 0);
  for (let i = 0; i < 3; i++) {
    const cone = new THREE.Mesh(shaftGeo, shaftMat);
    cone.rotation.z = -0.32 + i * 0.26;
    cone.rotation.x = 0.14 + (i - 1) * 0.10;
    cone.position.set((i - 1) * 115, 165 + i * 20, 0);
    sunShafts.add(cone);
  }

  const state: AtmosphereState = {
    timeHours: PRESET_HOURS.dawn,
    timePreset: 'dawn',
    season: 'summer',
    autoCycle: false,
    sunDir: new THREE.Vector3(0.55, 0.24, -0.78).normalize(),
    sunColor: new THREE.Color(0xffd5a6),
    sunIntensity: 1.48,
    hemiSky: new THREE.Color(0xbad0e8),
    hemiGround: new THREE.Color(0x7d7664),
    hemiIntensity: 1.32,
    fillIntensity: 0.72,
    fogColor: new THREE.Color(0xd6c7be),
    fogDensityBase: 0.00052,
    heightFogBaseY: 16,
    heightFogFalloff: 0.028,
    heightFogDensity: 0.78,
    heightFogColor: new THREE.Color(0xe6d6c8),
    waterDeep: new THREE.Color(0x224659),
    waterSky: new THREE.Color(0xdebda8),
    waterSun: new THREE.Color(0xffd5a6),
    lampFactor: 0.48,
    headlampFactor: 0.48,
    exposure: 0.95,
    seasonGrassTint: new THREE.Color(0xffffff),
    seasonPeatTint: new THREE.Color(0xffffff),
    seasonFoliageTint: new THREE.Color(0xffffff),
    seasonSnowBias: 0,
    sunShaftOpacity: 0.55,
    starOpacity: 0.08,
    timeLabel: PRESET_LABELS.dawn,
  };

  const cA = new THREE.Color();
  const cB = new THREE.Color();
  const targetGrass = new THREE.Color(0xffffff);
  const targetPeat = new THREE.Color(0xffffff);
  const targetFoliage = new THREE.Color(0xffffff);
  let skyTime = 0;

  function presetFromHour(h: number): TimeOfDayPreset {
    if (h >= 5.0 && h < 10.5) return 'dawn';
    if (h >= 15.0 && h < 18.8) return 'golden';
    if (h >= 18.8 && h < 21.3) return 'dusk';
    if (h >= 21.3 || h < 5.0) return 'night';
    return 'golden';
  }

  function setTimePreset(preset: TimeOfDayPreset): void {
    state.timePreset = preset;
    state.timeHours = PRESET_HOURS[preset];
    state.timeLabel = PRESET_LABELS[preset];
  }

  function setSeason(season: SeasonId): void {
    state.season = season;
    const p = SEASON_PALETTES[season];
    targetGrass.setHex(p.grass);
    targetPeat.setHex(p.peat);
    targetFoliage.setHex(p.foliage);
  }

  // Lazy offscreen sky-only sphere (radius 10, well inside PMREMGenerator far=100) for cached IBL
  let pmrem: THREE.PMREMGenerator | null = null;
  let envRT: THREE.WebGLRenderTarget | null = null;
  let envFailed = false;
  let lastBakePreset = '';
  let lastBakeOvercast = -1;
  let lastBakeTime = -99;
  let currentOvercast = 0.16;

  const iblScene = new THREE.Scene();
  const iblGeo = new THREE.SphereGeometry(10, 16, 12);
  const iblMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(0x355c8b) },
      uMidColor: { value: new THREE.Color(0x989fb6) },
      uHorizonColor: { value: new THREE.Color(0xe8c4aa) },
      uGroundColor: { value: new THREE.Color(0x5c5246) },
      uSunDir: { value: new THREE.Vector3(0.55, 0.24, -0.78).normalize() },
      uSunColor: { value: new THREE.Color(0xffd5a6) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col;
        if (d.y >= 0.0) {
          col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, d.y));
          col = mix(col, uTopColor, smoothstep(0.24, 0.85, d.y));
          float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunAmt, 10.0) * 0.35;
        } else {
          // Darken lower hemisphere to hemiGround so boiler/wheel undersides don't glow from below
          col = mix(uHorizonColor * 0.45, uGroundColor, smoothstep(0.0, -0.25, d.y));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const iblSphere = new THREE.Mesh(iblGeo, iblMat);
  iblScene.add(iblSphere);

  function bakeEnvironment(renderer: THREE.WebGLRenderer, force = false): THREE.Texture | null {
    if (envFailed) return null;
    const overcastBucket = Math.round(currentOvercast * 4);
    const presetChanged = state.timePreset !== lastBakePreset;
    const overcastChanged = overcastBucket !== lastBakeOvercast;
    const autoReady = state.autoCycle && skyTime - lastBakeTime >= 2.0;
    if (!force && envRT && !presetChanged && !overcastChanged && !autoReady) {
      return envRT.texture;
    }
    try {
      if (!pmrem) {
        pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
      }
      iblMat.uniforms.uTopColor.value.copy(skyMat.uniforms.uTopColor.value);
      iblMat.uniforms.uMidColor.value.copy(skyMat.uniforms.uMidColor.value);
      iblMat.uniforms.uHorizonColor.value.copy(skyMat.uniforms.uHorizonColor.value);
      iblMat.uniforms.uGroundColor.value.copy(state.hemiGround).multiplyScalar(0.65);
      iblMat.uniforms.uSunDir.value.copy(state.sunDir);
      iblMat.uniforms.uSunColor.value.copy(state.sunColor);

      const nextRT = pmrem.fromScene(iblScene, 0.03);
      if (envRT) envRT.dispose();
      envRT = nextRT;
      lastBakePreset = state.timePreset;
      lastBakeOvercast = overcastBucket;
      lastBakeTime = skyTime;
      return envRT.texture;
    } catch {
      envFailed = true;
      return null;
    }
  }

  function update(
    dt: number,
    cameraPos: THREE.Vector3,
    rainAmount: number,
    mistAmount: number,
    baseFogDensity: number,
    inTunnel: boolean
  ): AtmosphereState {
    skyTime += dt;
    if (state.autoCycle) {
      state.timeHours = (state.timeHours + dt * 0.085) % 24;
      state.timePreset = presetFromHour(state.timeHours);
      state.timeLabel = PRESET_LABELS[state.timePreset];
    }

    const h = state.timeHours;
    let k0 = KEYFRAMES[0];
    let k1 = KEYFRAMES[1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (h >= KEYFRAMES[i].hour && h <= KEYFRAMES[i + 1].hour) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.001, k1.hour - k0.hour);
    const t = clamp((h - k0.hour) / span, 0, 1);

    const elev = lerp(k0.sunElev, k1.sunElev, t);
    const az = lerp(k0.sunAz, k1.sunAz, t);
    state.sunDir.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev)).normalize();

    const overcast = clamp(rainAmount * 0.65 + mistAmount * 0.35, 0, 0.85);
    currentOvercast = overcast;
    skyMat.uniforms.uSunDir.value.copy(state.sunDir);
    skyMat.uniforms.uTopColor.value.copy(cA.setHex(k0.top)).lerp(cB.setHex(k1.top), t).lerp(cB.setHex(0x525c66), overcast * 0.55);
    skyMat.uniforms.uMidColor.value.copy(cA.setHex(k0.mid)).lerp(cB.setHex(k1.mid), t).lerp(cB.setHex(0x7c8691), overcast * 0.6);
    skyMat.uniforms.uHorizonColor.value.copy(cA.setHex(k0.horizon)).lerp(cB.setHex(k1.horizon), t).lerp(cB.setHex(0x9ca4ac), overcast * 0.55);
    skyMat.uniforms.uSunColor.value.copy(cA.setHex(k0.sun)).lerp(cB.setHex(k1.sun), t);
    skyMat.uniforms.uStarOpacity.value = lerp(k0.stars, k1.stars, t) * (1 - overcast * 0.85);
    skyMat.uniforms.uTime.value = skyTime;

    state.sunColor.copy(skyMat.uniforms.uSunColor.value);
    state.sunIntensity = lerp(k0.sunInt, k1.sunInt, t) * (1 - overcast * 0.52);
    state.hemiSky.copy(cA.setHex(k0.hemiSky)).lerp(cB.setHex(k1.hemiSky), t);
    state.hemiGround.copy(cA.setHex(k0.hemiGnd)).lerp(cB.setHex(k1.hemiGnd), t);
    state.hemiIntensity = lerp(k0.hemiInt, k1.hemiInt, t) * (1 - rainAmount * 0.16);
    state.fillIntensity = lerp(k0.fillInt, k1.fillInt, t);
    state.fogColor.copy(cA.setHex(k0.fog)).lerp(cB.setHex(k1.fog), t).lerp(cB.setHex(0x8c96a0), rainAmount * 0.52);
    state.fogDensityBase = baseFogDensity * lerp(k0.fogMul, k1.fogMul, t);
    state.heightFogBaseY = lerp(k0.hFogBaseY, k1.hFogBaseY, t);
    state.heightFogFalloff = lerp(k0.hFogFalloff, k1.hFogFalloff, t);
    state.heightFogDensity = lerp(k0.hFogDensity, k1.hFogDensity, t) * (0.72 + mistAmount * 0.75) * (inTunnel ? 0 : 1);
    state.heightFogColor.copy(cA.setHex(k0.hFogColor)).lerp(cB.setHex(k1.hFogColor), t).lerp(cB.setHex(0xb8c0c8), rainAmount * 0.35);
    state.waterDeep.copy(cA.setHex(k0.waterDeep)).lerp(cB.setHex(k1.waterDeep), t);
    state.waterSky.copy(cA.setHex(k0.waterSky)).lerp(cB.setHex(k1.waterSky), t);
    state.waterSun.copy(state.sunColor);
    state.lampFactor = clamp(lerp(k0.lamp, k1.lamp, t) + rainAmount * 0.25, 0, 1);
    state.headlampFactor = clamp(lerp(k0.lamp, k1.lamp, t) + (inTunnel ? 1.0 : 0) + rainAmount * 0.35, 0, 1);
    state.exposure = lerp(k0.exposure, k1.exposure, t);
    state.starOpacity = skyMat.uniforms.uStarOpacity.value;

    // Smoothly transition seasonal tints
    const sLerp = expLerpFactor(3.5, dt);
    const sp = SEASON_PALETTES[state.season];
    state.seasonGrassTint.lerp(targetGrass, sLerp);
    state.seasonPeatTint.lerp(targetPeat, sLerp);
    state.seasonFoliageTint.lerp(targetFoliage, sLerp);
    state.seasonSnowBias = lerp(state.seasonSnowBias, sp.snowBias, expLerpFactor(2.2, dt));

    // Update procedural sky-dome cloud coverage
    skyMat.uniforms.uCloudCover.value = clamp(0.28 + overcast * 0.72, 0.25, 1.0);

    // Position sky dome & dawn/golden crepuscular sun shafts
    skyDome.position.copy(cameraPos);
    const shaftVis = lerp(k0.shafts, k1.shafts, t) * (1 - rainAmount * 0.85) * (inTunnel ? 0 : 1);
    state.sunShaftOpacity = shaftVis;
    sunShafts.visible = shaftVis > 0.04;
    if (sunShafts.visible) {
      sunShafts.position.copy(cameraPos).addScaledVector(state.sunDir, 680);
      sunShafts.lookAt(cameraPos);
      shaftMat.uniforms.uColor.value.copy(state.sunColor);
      shaftMat.uniforms.uOpacity.value = shaftVis * 0.10;
    }

    return state;
  }

  function invalidateEnvironment(): void {
    envRT?.dispose();
    envRT = null;
    pmrem?.dispose();
    pmrem = null;
    envFailed = false;
    lastBakePreset = '';
    lastBakeOvercast = -1;
  }

  return {
    skyDome,
    sunShafts,
    state,
    setTimePreset,
    setSeason,
    setAutoCycle: (on) => { state.autoCycle = on; },
    setAuroraOpacity: (opacity: number) => {
      skyMat.uniforms.uAuroraOpacity.value = Math.max(0, Math.min(1, opacity));
    },
    bakeEnvironment,
    invalidateEnvironment,
    update,
    dispose() {
      invalidateEnvironment();
      iblGeo.dispose();
      iblMat.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      shaftGeo.dispose();
      shaftMat.dispose();
      sunShafts.clear();
    },
  };
}
