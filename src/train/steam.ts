import * as THREE from 'three';
import type { QualityTierId } from '../config/quality';
import type { SteamPhysicsState } from './physics';
import type { LocomotiveRig } from './locomotive';

interface SteamParticle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  active: boolean;
  age: number;
  maxAge: number;
  vel: THREE.Vector3;
  startScale: number;
  endScale: number;
  startOpacity: number;
  isTunnelSteam: boolean;
  baseColor: THREE.Color;
}

const POOL_SIZE_BY_TIER: Record<QualityTierId, number> = {
  high: 150,
  medium: 108,
  low: 68,
  mobile: 46,
};

/**
 * Pooled, zero-allocation billowing steam & smoke particle system:
 *  - Chimney chuffs locked to wheel quarter-revolutions (4 per driver turn!)
 *  - Dark soot plume briefly after coal stoking
 *  - Dedicated crisp white jets for Whistle, Safety Valve (>195 PSI), and Cylinder Cocks
 *  - Open-air crosswind drift on viaducts/moors
 *  - Tunnel steam trapping & swirl along the crown inside Ben Kestrel Spiral Tunnel!
 */
export class SteamParticleSystem {
  public group: THREE.Group;
  private pool: SteamParticle[] = [];
  private maxActive: number;
  private lastQuarterIdx = 0;
  private coalSootTimer = 0;
  private whistleTimer = 0;
  private safetyTimer = 0;
  private cylTimer = 0;
  private cursor = 0;

  private tmpWorld = new THREE.Vector3();
  private tmpWind = new THREE.Vector3(2.8, 0, -1.6);

  constructor(smokeTex: THREE.CanvasTexture, qualityId: QualityTierId) {
    this.group = new THREE.Group();
    this.group.name = 'steam_particle_pool';
    this.maxActive = POOL_SIZE_BY_TIER[qualityId];

    // Pre-allocate max possible pool (150) once with zero runtime allocations
    const hardMax = 150;
    for (let i = 0; i < hardMax; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xf4f2ee,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.pool.push({
        sprite,
        mat,
        active: false,
        age: 0,
        maxAge: 2,
        vel: new THREE.Vector3(),
        startScale: 0.6,
        endScale: 3.5,
        startOpacity: 0.5,
        isTunnelSteam: false,
        baseColor: new THREE.Color(0xf4f2ee),
      });
    }
  }

  public setQuality(qualityId: QualityTierId): void {
    this.maxActive = POOL_SIZE_BY_TIER[qualityId];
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
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxActive;
    p.active = true;
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.startOpacity = opacity;
    p.isTunnelSteam = inTunnel;
    p.baseColor.setHex(colorHex);
    p.mat.color.setHex(colorHex);
    p.mat.opacity = opacity;
    p.vel.set(vx, vy, vz);
    p.sprite.position.copy(worldPos);
    p.sprite.scale.setScalar(startScale);
    p.sprite.visible = true;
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

    // 4. Cylinder cocks low white steam wisps on low-speed departure
    if (phys.absSpeedMPH < 12 && phys.effRegulator > 0.12) {
      this.cylTimer += dt;
      if (this.cylTimer > 0.14) {
        this.cylTimer = 0;
        for (const [loc, sx] of [[loco.cylLeftLocal, -1], [loco.cylRightLocal, 1]] as const) {
          this.tmpWorld.copy(loc);
          loco.group.localToWorld(this.tmpWorld);
          this.spawn(
            this.tmpWorld,
            sx * 2.2 + locoVelWorld.x * 0.2,
            0.35,
            locoVelWorld.z * 0.2,
            0.35,
            2.2,
            1.1,
            0.38,
            0xf2f4f7,
            inTunnel
          );
        }
      }
    }

    // Advance all active pooled sprites
    const crownY = trackY + 6.1;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      if (i >= this.maxActive) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.maxAge;

      if (p.isTunnelSteam) {
        // Trap exhaust under Ben Kestrel tunnel crown & swirl back past cab windows!
        p.sprite.position.addScaledVector(p.vel, dt);
        if (p.sprite.position.y > crownY) {
          p.sprite.position.y = crownY;
          p.vel.y = -0.35 - Math.random() * 0.35;
          p.vel.x += (Math.random() - 0.5) * 3.2;
          p.vel.z += (Math.random() - 0.5) * 3.2;
        }
        p.vel.multiplyScalar(Math.max(0, 1 - dt * 0.45));
      } else {
        // Open-air crosswind drift & buoyant cooling rise
        p.vel.x += (this.tmpWind.x - p.vel.x) * dt * 0.55;
        p.vel.z += (this.tmpWind.z - p.vel.z) * dt * 0.55;
        p.vel.y *= Math.max(0, 1 - dt * 0.48);
        p.sprite.position.addScaledVector(p.vel, dt);
      }

      const sc = p.startScale + (p.endScale - p.startScale) * Math.pow(t, 0.72);
      p.sprite.scale.setScalar(sc);
      const fade = t < 0.14 ? t / 0.14 : Math.pow(1 - (t - 0.14) / 0.86, 1.35);
      p.mat.opacity = p.startOpacity * fade;
    }
  }
}
