import type * as THREE from 'three';
import type { RouteData } from '../world/routeData';
import type { SteamPhysics } from '../train/physics';
import type { TrainControls } from '../train/controls';
import type { AtmosphereSystem, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset, WeatherSystem } from '../world/weather';
import type { CameraMode } from '../core/types';
import type { CameraRig } from './cameraRig';
import { wrapMod } from '../world/noise';
import type { Disposable } from '../core/lifecycle';

export interface DevToolsDeps {
  devMode: boolean;
  renderer: THREE.WebGLRenderer;
  route: RouteData;
  physics: SteamPhysics;
  controls: TrainControls;
  atmosphere: AtmosphereSystem;
  weather: WeatherSystem;
  cameraRig: CameraRig;
  getFps(): number;
  onSetCameraMode(mode: CameraMode): void;
  onAfterJump?(): void;
}

/**
 * Isolated `?dev=1` inspection hook (`#debug-stats` DOM readout, URL view overrides, `window.__steamDebug`).
 * Zero DOM element or interval is allocated when devMode is false.
 */
export class DevTools implements Disposable {
  private statsEl: HTMLElement | null = null;
  private intervalId: number | null = null;

  constructor(deps: DevToolsDeps) {
    const readStats = () => ({
      calls: deps.renderer.info.render.calls,
      triangles: deps.renderer.info.render.triangles,
      geometries: deps.renderer.info.memory.geometries,
      textures: deps.renderer.info.memory.textures,
      s: Math.round(deps.physics.state.s * 10) / 10,
      cameraMode: deps.cameraRig.mode,
      fps: deps.getFps(),
      timePreset: deps.atmosphere.state.timePreset,
      exposure: Math.round(deps.renderer.toneMappingExposure * 1000) / 1000,
    });

    if (deps.devMode) {
      const el = document.createElement('div');
      el.id = 'debug-stats';
      el.style.display = 'none';
      document.body.appendChild(el);
      this.statsEl = el;

      const params = new URLSearchParams(window.location.search);
      const qS = params.get('s');
      const qCam = params.get('cam') as CameraMode | null;
      const qYaw = params.get('yaw');
      const qPitch = params.get('pitch');
      const qTime = params.get('time') as TimeOfDayPreset | null;
      const qWx = params.get('wx') as WeatherPreset | null;
      if (qTime) deps.atmosphere.setTimePreset(qTime);
      if (qWx) deps.weather.setPreset(qWx);
      if (qS !== null && !Number.isNaN(Number(qS))) {
        deps.physics.jumpToS(wrapMod(Number(qS), deps.route.totalLength), true);
        deps.onAfterJump?.();
      }
      if (qCam && ['cab', 'chase', 'trackside', 'drone', 'passenger'].includes(qCam)) {
        deps.onSetCameraMode(qCam);
      }
      if (qYaw !== null && !Number.isNaN(Number(qYaw))) deps.cameraRig.lookYaw = Number(qYaw);
      if (qPitch !== null && !Number.isNaN(Number(qPitch))) deps.cameraRig.lookPitch = Number(qPitch);

      this.intervalId = window.setInterval(() => {
        const json = JSON.stringify(readStats());
        el.setAttribute('data-stats', json);
        el.textContent = json;
      }, 300);
    }

    (window as unknown as Record<string, unknown>).__steamDebug = {
      getStats: readStats,
      setView: (sPos: number, mode?: CameraMode, yaw = 0, pitch = 0) => {
        deps.physics.jumpToS(wrapMod(sPos, deps.route.totalLength), true);
        deps.onAfterJump?.();
        if (mode) deps.onSetCameraMode(mode);
        deps.cameraRig.lookYaw = yaw;
        deps.cameraRig.lookPitch = pitch;
      },
      setTime: (preset: TimeOfDayPreset) => deps.atmosphere.setTimePreset(preset),
      setWeather: (w: WeatherPreset) => deps.weather.setPreset(w),
      setControlScheme: (scheme: 'modern' | 'pro') => deps.controls.setControlScheme(scheme),
      getStations: () => deps.route.stations.map((st) => ({ id: st.id, s: st.s })),
    };
  }

  public dispose(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.statsEl?.remove();
    this.statsEl = null;
    delete (window as unknown as Record<string, unknown>).__steamDebug;
  }
}
