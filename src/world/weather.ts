import * as THREE from 'three';
import type { QualityTierId } from '../config/quality';
import type { SeasonId } from './atmosphere';
import { clamp, lerp } from './noise';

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

/**
 * Dynamic rolling Scottish Highland weather engine:
 *  - Smoothly transitions between Clear, Highland Mist, Driving Rain, and Winter Snow
 *  - Feeds live rail wetness & snow accumulation into physics.ts and terrain/track/roofs
 *  - Pooled GPU precipitation system (angled rain streaks / drifting snow flakes)
 *  - Quality-tier-scaled particle count, automatically hidden inside the spiral tunnel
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

  private rainPoints: THREE.Points;
  private snowPoints: THREE.Points;
  private rainMat: THREE.PointsMaterial;
  private snowMat: THREE.PointsMaterial;
  private rainPos: Float32Array;
  private snowPos: Float32Array;
  private activeCount: number;
  private rollTimer = 55;
  private boxHalf = 34;

  constructor(qualityId: QualityTierId, softSprite: THREE.CanvasTexture) {
    this.group = new THREE.Group();
    this.group.name = 'weather_particles';
    const maxCount = WEATHER_PARTICLE_COUNTS.high;
    this.activeCount = WEATHER_PARTICLE_COUNTS[qualityId];

    this.rainPos = new Float32Array(maxCount * 3);
    this.snowPos = new Float32Array(maxCount * 3);
    for (let i = 0; i < maxCount; i++) {
      this.rainPos[i * 3] = (Math.random() - 0.5) * this.boxHalf * 2;
      this.rainPos[i * 3 + 1] = Math.random() * 28;
      this.rainPos[i * 3 + 2] = (Math.random() - 0.5) * this.boxHalf * 2;

      this.snowPos[i * 3] = (Math.random() - 0.5) * this.boxHalf * 2;
      this.snowPos[i * 3 + 1] = Math.random() * 28;
      this.snowPos[i * 3 + 2] = (Math.random() - 0.5) * this.boxHalf * 2;
    }

    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    rGeo.setDrawRange(0, this.activeCount);
    this.rainMat = new THREE.PointsMaterial({
      color: 0xd6e6f5,
      size: 0.42,
      map: softSprite,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.rainPoints = new THREE.Points(rGeo, this.rainMat);
    this.rainPoints.frustumCulled = false;

    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    sGeo.setDrawRange(0, this.activeCount);
    this.snowMat = new THREE.PointsMaterial({
      color: 0xf4f8ff,
      size: 0.58,
      map: softSprite,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.snowPoints = new THREE.Points(sGeo, this.snowMat);
    this.snowPoints.frustumCulled = false;

    this.group.add(this.rainPoints, this.snowPoints);
  }

  public setQuality(qualityId: QualityTierId): void {
    this.activeCount = WEATHER_PARTICLE_COUNTS[qualityId];
    this.rainPoints.geometry.setDrawRange(0, this.activeCount);
    this.snowPoints.geometry.setDrawRange(0, this.activeCount);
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
    inTunnel: boolean
  ): WeatherState {
    const st = this.state;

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

    const k = Math.min(1, dt * 1.4);
    st.mistAmount = lerp(st.mistAmount, tMist, k);
    st.rainAmount = lerp(st.rainAmount, tRain, k);
    st.snowAmount = lerp(st.snowAmount, tSnow, k);
    st.windStrength = lerp(st.windStrength, tWind, k);

    // Rail wetness rises quickly in rain/snow, dries slowly in clear sun
    const targetWet = clamp(st.rainAmount * 0.95 + st.snowAmount * 0.72 + st.mistAmount * 0.24, 0, 1);
    const wetRate = targetWet > st.railWetness ? 0.45 : 0.14;
    st.railWetness = lerp(st.railWetness, targetWet, Math.min(1, dt * wetRate));

    // Snow cover accumulates steadily in Winter or during Snow weather!
    const targetSnow = clamp(Math.max(seasonSnowBias, st.snowAmount * 0.92), 0, 1);
    st.snowCover = lerp(st.snowCover, targetSnow, Math.min(1, dt * 1.8));

    // Update particle cloud anchored around active camera
    this.group.position.set(cameraPos.x, cameraPos.y - 10, cameraPos.z);
    const half = this.boxHalf;
    const span = half * 2;
    const windDriftX = st.windStrength * 3.8;
    const trainZ = clamp(trainSpeedMs * 0.55, -14, 14);

    this.rainMat.opacity = inTunnel ? 0 : st.rainAmount * 0.68;
    this.rainPoints.visible = this.rainMat.opacity > 0.02;
    if (this.rainPoints.visible) {
      const rArr = this.rainPos;
      for (let i = 0; i < this.activeCount; i++) {
        const ix = i * 3;
        rArr[ix] += windDriftX * dt;
        rArr[ix + 1] -= 22.0 * dt;
        rArr[ix + 2] += trainZ * dt;
        if (rArr[ix + 1] < 0) rArr[ix + 1] += 28;
        if (rArr[ix] > half) rArr[ix] -= span;
        else if (rArr[ix] < -half) rArr[ix] += span;
        if (rArr[ix + 2] > half) rArr[ix + 2] -= span;
        else if (rArr[ix + 2] < -half) rArr[ix + 2] += span;
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }

    this.snowMat.opacity = inTunnel ? 0 : st.snowAmount * 0.88;
    this.snowPoints.visible = this.snowMat.opacity > 0.02;
    if (this.snowPoints.visible) {
      const sArr = this.snowPos;
      for (let i = 0; i < this.activeCount; i++) {
        const ix = i * 3;
        sArr[ix] += (windDriftX * 0.45 + Math.sin(i + cameraPos.x * 0.05) * 0.8) * dt;
        sArr[ix + 1] -= 3.6 * dt;
        sArr[ix + 2] += trainZ * 0.4 * dt;
        if (sArr[ix + 1] < 0) sArr[ix + 1] += 28;
        if (sArr[ix] > half) sArr[ix] -= span;
        else if (sArr[ix] < -half) sArr[ix] += span;
        if (sArr[ix + 2] > half) sArr[ix + 2] -= span;
        else if (sArr[ix + 2] < -half) sArr[ix + 2] += span;
      }
      this.snowPoints.geometry.attributes.position.needsUpdate = true;
    }

    return st;
  }
}
