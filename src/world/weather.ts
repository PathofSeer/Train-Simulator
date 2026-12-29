import * as THREE from 'three';
import type { QualityTierId } from '../config/quality';
import type { SeasonId } from './atmosphere';
import { clamp, expLerpFactor, lerp } from './noise';
import { disposeObject3D } from './geometryMerge';

export type WeatherPreset = 'clear' | 'mist' | 'rain' | 'snow';

export interface WeatherState {
  preset: WeatherPreset;
  autoWeather: boolean;
  mistAmount: number;    // 0..1
  rainAmount: number;    // 0..1
  snowAmount: number;    // 0..1
  windStrength: number;  // 0.2..1.6
  railWetness: number;   // 0..1 (reduces rail adhesion in physics.ts!)
  snowCover: number;     // 0..1 (snow accumulation on sleepers, ballast & roofs)
  label: string;
}

const WEATHER_LABELS: Record<WeatherPreset, string> = {
  clear: 'Clear',
  mist: 'Highland Mist',
  rain: 'Driving Rain',
  snow: 'Winter Snow',
};

const WEATHER_PARTICLE_COUNTS: Record<QualityTierId, number> = {
  high: 1800,
  medium: 1100,
  low: 520,
  mobile: 320,
};

const BOX_SIZE_X = 68;
const BOX_SIZE_Y = 28;
const BOX_SIZE_Z = 68;

function wrapAxis(v: number, span: number): number {
  const m = v % span;
  return m < 0 ? m + span : m;
}

/**
 * Dynamic rolling Scottish Highland weather engine:
 *  - Smoothly transitions between Clear, Highland Mist, Driving Rain, and Winter Snow
 *  - Feeds live rail wetness & snow accumulation into physics.ts and terrain/track/roofs
 *  - Zero-allocation GPU-advected InstancedMesh precipitation (velocity-stretched rain streaks & drifting snow)
 *  - Quality-tier-scaled instance count, automatically hidden inside the spiral tunnel
 */
export class WeatherSystem {
  public readonly group: THREE.Group;
  public readonly state: WeatherState = {
    preset: 'mist',
    autoWeather: false,
    mistAmount: 0.48,
    rainAmount: 0,
    snowAmount: 0,
    windStrength: 0.45,
    railWetness: 0.14,
    snowCover: 0,
    label: WEATHER_LABELS.mist,
  };

  private rainMesh: THREE.InstancedMesh;
  private snowMesh: THREE.InstancedMesh;
  private rainMat: THREE.ShaderMaterial;
  private snowMat: THREE.ShaderMaterial;
  private activeCount: number;
  private rollTimer = 55;
  private timeAcc = 0;

  private readonly rainOffset = new THREE.Vector3();
  private readonly snowOffset = new THREE.Vector3();
  private readonly boxSize = new THREE.Vector3(BOX_SIZE_X, BOX_SIZE_Y, BOX_SIZE_Z);
  private readonly relVel = new THREE.Vector3();

  constructor(qualityId: QualityTierId, _softSprite?: THREE.CanvasTexture) {
    this.group = new THREE.Group();
    this.group.name = 'weather_particles';
    const maxCount = WEATHER_PARTICLE_COUNTS.high;
    this.activeCount = WEATHER_PARTICLE_COUNTS[qualityId];

    const seeds = new Float32Array(maxCount * 3);
    const phases = new Float32Array(maxCount);
    for (let i = 0; i < maxCount; i++) {
      seeds[i * 3] = Math.random() * BOX_SIZE_X;
      seeds[i * 3 + 1] = Math.random() * BOX_SIZE_Y;
      seeds[i * 3 + 2] = Math.random() * BOX_SIZE_Z;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const rGeo = new THREE.PlaneGeometry(1, 1);
    rGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    rGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));

    this.rainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uCameraPos: { value: new THREE.Vector3() },
        uOffset: { value: new THREE.Vector3() },
        uBoxSize: { value: this.boxSize.clone() },
        uRelVel: { value: new THREE.Vector3(2.0, -22.0, 0.0) },
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        attribute float aPhase;
        uniform vec3 uCameraPos;
        uniform vec3 uOffset;
        uniform vec3 uBoxSize;
        uniform vec3 uRelVel;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 rel = mod(aSeed + uOffset - uCameraPos, uBoxSize) - uBoxSize * 0.5;
          vec3 center = uCameraPos + rel;
          vec3 upDir = normalize(uRelVel);
          vec3 toCam = normalize(uCameraPos - center);
          vec3 rightDir = cross(toCam, upDir);
          float rLen = length(rightDir);
          rightDir = rLen > 0.001 ? rightDir / rLen : vec3(1.0, 0.0, 0.0);
          float speed = length(uRelVel);
          float streakLen = clamp(speed * 0.042, 0.55, 1.85);
          float width = 0.032 + fract(aPhase * 1.7) * 0.014;
          vec3 worldPos = center + rightDir * (position.x * width) + upDir * (position.y * streakLen);
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
          float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
          float a = along * clamp(across, 0.0, 1.0) * uOpacity;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.68, 0.78, 0.92, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.rainMesh = new THREE.InstancedMesh(rGeo, this.rainMat, maxCount);
    this.rainMesh.count = this.activeCount;
    this.rainMesh.frustumCulled = false;

    const sGeo = new THREE.PlaneGeometry(1, 1);
    sGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    sGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));

    this.snowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uCameraPos: { value: new THREE.Vector3() },
        uOffset: { value: new THREE.Vector3() },
        uBoxSize: { value: this.boxSize.clone() },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        attribute float aPhase;
        uniform vec3 uCameraPos;
        uniform vec3 uOffset;
        uniform vec3 uBoxSize;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 flutter = vec3(
            sin(uTime * 0.9 + aPhase * 3.1) * 0.65,
            0.0,
            cos(uTime * 0.7 + aPhase * 2.3) * 0.65
          );
          vec3 rel = mod(aSeed + uOffset + flutter - uCameraPos, uBoxSize) - uBoxSize * 0.5;
          vec3 center = uCameraPos + rel;
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float size = 0.14 + fract(aPhase * 2.7) * 0.12;
          vec3 worldPos = center + camRight * (position.x * size) + camUp * (position.y * size);
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.18, d) * uOpacity;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.86, 0.90, 0.96, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.snowMesh = new THREE.InstancedMesh(sGeo, this.snowMat, maxCount);
    this.snowMesh.count = this.activeCount;
    this.snowMesh.frustumCulled = false;

    this.group.add(this.rainMesh, this.snowMesh);
  }

  public setQuality(qualityId: QualityTierId): void {
    this.activeCount = WEATHER_PARTICLE_COUNTS[qualityId];
    this.rainMesh.count = this.activeCount;
    this.snowMesh.count = this.activeCount;
  }

  public setPreset(preset: WeatherPreset): void {
    this.state.preset = preset;
    this.state.label = WEATHER_LABELS[preset];
  }

  public setAutoWeather(on: boolean): void {
    this.state.autoWeather = on;
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    trainSpeedMs: number,
    season: SeasonId,
    seasonSnowBias: number,
    inTunnel: boolean,
    locoVelWorld?: THREE.Vector3
  ): WeatherState {
    const st = this.state;
    this.timeAcc += dt;

    // Optional rolling Highland weather shifts
    if (st.autoWeather) {
      this.rollTimer -= dt;
      if (this.rollTimer <= 0) {
        this.rollTimer = 42 + Math.random() * 38;
        const pool: WeatherPreset[] = season === 'winter'
          ? ['snow', 'mist', 'clear', 'snow']
          : ['clear', 'mist', 'rain', 'mist'];
        this.setPreset(pool[Math.floor(Math.random() * pool.length)]);
      }
    }

    const tMist = st.preset === 'mist' ? 0.85 : st.preset === 'rain' ? 0.48 : st.preset === 'snow' ? 0.38 : 0.08;
    const tRain = st.preset === 'rain' ? 1.0 : 0.0;
    const tSnow = st.preset === 'snow' ? 1.0 : 0.0;
    const tWind = st.preset === 'rain' ? 1.38 : st.preset === 'snow' ? 0.95 : st.preset === 'mist' ? 0.48 : 0.30;

    const k = expLerpFactor(1.4, dt);
    st.mistAmount = lerp(st.mistAmount, tMist, k);
    st.rainAmount = lerp(st.rainAmount, tRain, k);
    st.snowAmount = lerp(st.snowAmount, tSnow, k);
    st.windStrength = lerp(st.windStrength, tWind, k);

    // Rail wetness rises quickly in rain/snow, dries slowly in clear sun
    const targetWet = clamp(st.rainAmount * 0.95 + st.snowAmount * 0.72 + st.mistAmount * 0.24, 0, 1);
    const wetRate = targetWet > st.railWetness ? 0.45 : 0.14;
    st.railWetness = lerp(st.railWetness, targetWet, expLerpFactor(wetRate, dt));

    // Snow cover accumulates steadily in Winter or during Snow weather!
    const targetSnow = clamp(Math.max(seasonSnowBias, st.snowAmount * 0.92), 0, 1);
    st.snowCover = lerp(st.snowCover, targetSnow, expLerpFactor(1.8, dt));

    // Accumulate wrapped world-space drift offset on CPU (zero teleport when speed/wind changes)
    const windX = st.windStrength * 3.8;
    const windZ = st.windStrength * 1.1;

    this.rainOffset.x = wrapAxis(this.rainOffset.x + windX * dt, BOX_SIZE_X);
    this.rainOffset.y = wrapAxis(this.rainOffset.y - 22.0 * dt, BOX_SIZE_Y);
    this.rainOffset.z = wrapAxis(this.rainOffset.z + windZ * dt, BOX_SIZE_Z);

    this.snowOffset.x = wrapAxis(this.snowOffset.x + windX * 0.45 * dt, BOX_SIZE_X);
    this.snowOffset.y = wrapAxis(this.snowOffset.y - 3.6 * dt, BOX_SIZE_Y);
    this.snowOffset.z = wrapAxis(this.snowOffset.z + windZ * 0.45 * dt, BOX_SIZE_Z);

    if (locoVelWorld) {
      this.relVel.set(windX - locoVelWorld.x, -22.0 - locoVelWorld.y, windZ - locoVelWorld.z);
    } else {
      this.relVel.set(windX, -22.0, windZ - clamp(trainSpeedMs * 0.55, -14, 14));
    }

    const rainOp = inTunnel ? 0 : st.rainAmount * 0.62;
    this.rainMesh.visible = rainOp > 0.02;
    if (this.rainMesh.visible) {
      this.rainMat.uniforms.uCameraPos.value.copy(cameraPos);
      this.rainMat.uniforms.uOffset.value.copy(this.rainOffset);
      this.rainMat.uniforms.uRelVel.value.copy(this.relVel);
      this.rainMat.uniforms.uOpacity.value = rainOp;
    }

    const snowOp = inTunnel ? 0 : st.snowAmount * 0.88;
    this.snowMesh.visible = snowOp > 0.02;
    if (this.snowMesh.visible) {
      this.snowMat.uniforms.uCameraPos.value.copy(cameraPos);
      this.snowMat.uniforms.uOffset.value.copy(this.snowOffset);
      this.snowMat.uniforms.uTime.value = this.timeAcc;
      this.snowMat.uniforms.uOpacity.value = snowOp;
    }

    return st;
  }

  public dispose(): void {
    disposeObject3D(this.group);
  }
}
