import * as THREE from 'three';
import type { QualityTierId } from '../config/quality';
import type { SteamPhysicsState } from './physics';
import type { LocomotiveRig } from './locomotive';
import { disposeObject3D } from '../world/geometryMerge';

interface SteamParticle {
  active: boolean;
  age: number;
  maxAge: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  startScale: number;
  endScale: number;
  startOpacity: number;
  isTunnelSteam: boolean;
  color: THREE.Color; // linear RGB
}

const POOL_SIZE_BY_TIER: Record<QualityTierId, number> = {
  high: 150,
  medium: 108,
  low: 68,
  mobile: 46,
};

const HARD_MAX = 150;

/**
 * Single-draw-call instanced billboard steam & smoke particle system (zero per-frame allocations):
 *  - Uses camera-facing InstancedMesh quads (never THREE.Points, avoiding gl_PointSize clipping)
 *  - Chimney chuffs locked to wheel quarter-revolutions (4 per driver turn!)
 *  - Dark soot plume briefly after coal stoking
 *  - Dedicated crisp white jets for Whistle, Safety Valve (>195 PSI), and Cylinder Cocks
 *  - Open-air crosswind drift on viaducts/moors & tunnel crown trapping inside Ben Kestrel
 */
export class SteamParticleSystem {
  public group: THREE.Group;
  private mesh: THREE.InstancedMesh;
  private posScaleAttr: THREE.InstancedBufferAttribute;
  private colorAlphaAttr: THREE.InstancedBufferAttribute;
  private posScaleArr: Float32Array;
  private colorAlphaArr: Float32Array;

  private pool: SteamParticle[] = [];
  private maxActive: number;
  private lastQuarterIdx = 0;
  private coalSootTimer = 0;
  private whistleTimer = 0;
  private safetyTimer = 0;
  private cylTimer = 0;
  private arrivalBurstTimer = 0;
  private cursor = 0;

  private tmpWorld = new THREE.Vector3();
  private tmpWind = new THREE.Vector3(2.8, 0, -1.6);

  constructor(smokeTex: THREE.CanvasTexture, qualityId: QualityTierId) {
    this.group = new THREE.Group();
    this.group.name = 'steam_particle_pool';
    this.maxActive = POOL_SIZE_BY_TIER[qualityId];

    const geo = new THREE.PlaneGeometry(1, 1);
    this.posScaleArr = new Float32Array(HARD_MAX * 4);
    this.colorAlphaArr = new Float32Array(HARD_MAX * 4);
    this.posScaleAttr = new THREE.InstancedBufferAttribute(this.posScaleArr, 4);
    this.posScaleAttr.setUsage(THREE.DynamicDrawUsage);
    this.colorAlphaAttr = new THREE.InstancedBufferAttribute(this.colorAlphaArr, 4);
    this.colorAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPosScale', this.posScaleAttr);
    geo.setAttribute('aColorAlpha', this.colorAlphaAttr);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMap: { value: smokeTex },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aPosScale;
        attribute vec4 aColorAlpha;
        varying vec2 vUv;
        varying vec4 vColorAlpha;
        void main() {
          vUv = uv;
          vColorAlpha = aColorAlpha;
          float sc = aColorAlpha.a > 0.002 ? aPosScale.w : 0.0;
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 wp = aPosScale.xyz + (camRight * position.x + camUp * position.y) * sc;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec2 vUv;
        varying vec4 vColorAlpha;
        void main() {
          if (vColorAlpha.a <= 0.002) discard;
          vec4 tex = texture2D(uMap, vUv);
          float alpha = tex.a * vColorAlpha.a;
          if (alpha <= 0.004) discard;
          gl_FragColor = vec4(tex.rgb * vColorAlpha.rgb, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, HARD_MAX);
    this.mesh.frustumCulled = false;
    this.mesh.count = this.maxActive;
    const identity = new THREE.Matrix4();
    for (let i = 0; i < HARD_MAX; i++) {
      this.mesh.setMatrixAt(i, identity);
      this.pool.push({
        active: false,
        age: 0,
        maxAge: 2,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        startScale: 0.6,
        endScale: 3.5,
        startOpacity: 0.5,
        isTunnelSteam: false,
        color: new THREE.Color(0xf4f2ee),
      });
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.mesh);
  }

  public setQuality(qualityId: QualityTierId): void {
    this.maxActive = POOL_SIZE_BY_TIER[qualityId];
    this.mesh.count = this.maxActive;
  }

  public triggerCoalSoot(): void {
    this.coalSootTimer = 6.0;
  }

  private spawn(
    worldPos: THREE.Vector3,
    vx: number,
    vy: number,
    vz: number,
    startScale: number,
    endScale: number,
    maxAge: number,
    opacity: number,
    colorHex: number,
    inTunnel: boolean
  ): void {
    const idx = this.cursor;
    const p = this.pool[idx];
    this.cursor = (idx + 1) % this.maxActive;
    p.active = true;
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.startOpacity = opacity;
    p.isTunnelSteam = inTunnel;
    p.color.setHex(colorHex); // converted to linear working color space by Three.js
    p.vel.set(vx, vy, vz);
    p.pos.copy(worldPos);

    const o = idx * 4;
    this.posScaleArr[o] = worldPos.x;
    this.posScaleArr[o + 1] = worldPos.y;
    this.posScaleArr[o + 2] = worldPos.z;
    this.posScaleArr[o + 3] = startScale;
    this.colorAlphaArr[o] = p.color.r;
    this.colorAlphaArr[o + 1] = p.color.g;
    this.colorAlphaArr[o + 2] = p.color.b;
    this.colorAlphaArr[o + 3] = opacity;
  }

  public triggerArrivalSteamBurst(durationSec = 1.2): void {
    this.arrivalBurstTimer = Math.max(this.arrivalBurstTimer, durationSec);
  }

  public update(
    dt: number,
    loco: LocomotiveRig,
    phys: SteamPhysicsState,
    whistleOn: boolean,
    inTunnel: boolean,
    trackY: number,
    locoVelWorld: THREE.Vector3
  ): void {
    if (this.coalSootTimer > 0) this.coalSootTimer = Math.max(0, this.coalSootTimer - dt);
    if (this.arrivalBurstTimer > 0) this.arrivalBurstTimer = Math.max(0, this.arrivalBurstTimer - dt);

    // 1. Wheel-quarter-revolution chimney chuffs (4 distinct exhaust beats per revolution!)
    const qIdx = Math.floor(phys.wheelAngleRad / (Math.PI * 0.5));
    const powerLoad = phys.effRegulator * (0.4 + Math.abs(phys.effReverser) / 0.75 * 0.6);
    if (qIdx !== this.lastQuarterIdx) {
      this.lastQuarterIdx = qIdx;
      if (powerLoad > 0.06 || phys.slipActive) {
        this.tmpWorld.copy(loco.chimneyLocal);
        loco.group.localToWorld(this.tmpWorld);
        const soot = this.coalSootTimer > 0;
        const hex = soot ? 0x3b3733 : powerLoad > 0.55 ? 0x8f8c88 : 0xebe8e2;
        const upVel = 4.2 + powerLoad * 7.8 + (phys.slipActive ? 4.5 : 0);
        this.spawn(
          this.tmpWorld,
          locoVelWorld.x * 0.25 + (Math.random() - 0.5) * 0.8,
          upVel,
          locoVelWorld.z * 0.25 + (Math.random() - 0.5) * 0.8,
          0.72,
          inTunnel ? 5.6 : 4.2 + powerLoad * 3.8,
          inTunnel ? 3.8 : 2.8 + powerLoad * 1.4,
          soot ? 0.78 : 0.42 + powerLoad * 0.34,
          hex,
          inTunnel
        );
      }
    }

    // Gentle simmering chimney wisp while stationary
    if (powerLoad <= 0.06 && Math.random() < dt * 2.2) {
      this.tmpWorld.copy(loco.chimneyLocal);
      loco.group.localToWorld(this.tmpWorld);
      this.spawn(
        this.tmpWorld,
        (Math.random() - 0.5) * 0.35,
        1.6 + Math.random() * 0.6,
        (Math.random() - 0.5) * 0.35,
        0.52,
        2.6,
        2.6,
        this.coalSootTimer > 0 ? 0.42 : 0.22,
        this.coalSootTimer > 0 ? 0x45413d : 0xebe8e2,
        inTunnel
      );
    }

    // 2. Chime Whistle crisp white steam jet
    if (whistleOn) {
      this.whistleTimer += dt;
      if (this.whistleTimer > 0.055) {
        this.whistleTimer = 0;
        this.tmpWorld.copy(loco.whistleLocal);
        loco.group.localToWorld(this.tmpWorld);
        this.spawn(
          this.tmpWorld,
          locoVelWorld.x * 0.35 + (Math.random() - 0.5) * 0.6,
          6.5,
          locoVelWorld.z * 0.35 + (Math.random() - 0.5) * 0.6,
          0.26,
          1.85,
          1.05,
          0.74,
          0xffffff,
          inTunnel
        );
      }
    }

    // 3. Ross Pop Safety Valve blow-off (>195 PSI)
    if (phys.safetyValveActive) {
      this.safetyTimer += dt;
      if (this.safetyTimer > 0.08) {
        this.safetyTimer = 0;
        this.tmpWorld.copy(loco.safetyLocal);
        loco.group.localToWorld(this.tmpWorld);
        this.spawn(
          this.tmpWorld,
          locoVelWorld.x * 0.3 + (Math.random() - 0.5) * 0.4,
          5.8,
          locoVelWorld.z * 0.3 + (Math.random() - 0.5) * 0.4,
          0.28,
          2.1,
          1.15,
          0.65,
          0xf8fbff,
          inTunnel
        );
      }
    }

    // 4. Cylinder cocks low white steam wisps on low-speed departure & arrival celebration burst
    const arrivalBurst = this.arrivalBurstTimer > 0;
    if ((phys.absSpeedMPH < 12 && phys.effRegulator > 0.12) || arrivalBurst) {
      this.cylTimer += dt;
      const interval = arrivalBurst ? 0.07 : 0.14;
      if (this.cylTimer > interval) {
        this.cylTimer = 0;
        for (const [loc, sx] of [[loco.cylLeftLocal, -1], [loco.cylRightLocal, 1]] as const) {
          this.tmpWorld.copy(loc);
          loco.group.localToWorld(this.tmpWorld);
          this.spawn(
            this.tmpWorld,
            sx * (arrivalBurst ? 3.2 : 2.2) + locoVelWorld.x * 0.2,
            arrivalBurst ? 0.65 : 0.35,
            locoVelWorld.z * 0.2,
            arrivalBurst ? 0.48 : 0.35,
            arrivalBurst ? 3.0 : 2.2,
            arrivalBurst ? 1.4 : 1.1,
            arrivalBurst ? 0.54 : 0.38,
            arrivalBurst ? 0xf8fbff : 0xf2f4f7,
            inTunnel
          );
        }
      }
    }

    // Advance all active pooled particles in-place into dynamic GPU attributes
    const crownY = trackY + 6.1;
    let dirty = false;
    for (let i = 0; i < HARD_MAX; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      dirty = true;
      const o = i * 4;
      if (i >= this.maxActive) {
        p.active = false;
        this.colorAlphaArr[o + 3] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.colorAlphaArr[o + 3] = 0;
        continue;
      }
      const t = p.age / p.maxAge;

      if (p.isTunnelSteam) {
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y > crownY) {
          p.pos.y = crownY;
          p.vel.y = -0.35 - Math.random() * 0.35;
          p.vel.x += (Math.random() - 0.5) * 3.2;
          p.vel.z += (Math.random() - 0.5) * 3.2;
        }
        p.vel.multiplyScalar(Math.max(0, 1 - dt * 0.45));
      } else {
        p.vel.x += (this.tmpWind.x - p.vel.x) * dt * 0.55;
        p.vel.z += (this.tmpWind.z - p.vel.z) * dt * 0.55;
        p.vel.y *= Math.max(0, 1 - dt * 0.48);
        p.pos.addScaledVector(p.vel, dt);
      }

      const sc = p.startScale + (p.endScale - p.startScale) * Math.pow(t, 0.72);
      const fade = t < 0.14 ? t / 0.14 : Math.pow(1 - (t - 0.14) / 0.86, 1.35);

      this.posScaleArr[o] = p.pos.x;
      this.posScaleArr[o + 1] = p.pos.y;
      this.posScaleArr[o + 2] = p.pos.z;
      this.posScaleArr[o + 3] = sc;
      this.colorAlphaArr[o + 3] = p.startOpacity * fade;
    }

    if (dirty) {
      this.posScaleAttr.needsUpdate = true;
      this.colorAlphaAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    disposeObject3D(this.group, { disposeTextures: false });
  }
}
