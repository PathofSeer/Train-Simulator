import * as THREE from 'three';
import { createRouteSample, type RouteData, type RouteSample } from '../world/routeData';
import type { SteamPhysicsState } from '../train/physics';
import type { CameraMode } from '../core/types';
import { clamp, expLerpFactor, lerp, wrapMod } from '../world/noise';
import { sampleTerrainHeight } from '../world/terrainMath';
import { RAIL_JOINT_LEN_M } from '../audio/layers';

const WORLD_UP = new THREE.Vector3(0, 1, 0);
export const CAM_ORDER: CameraMode[] = ['cab', 'chase', 'trackside', 'drone', 'passenger'];

/**
 * Five-mode camera rig with pre-allocated scratch vectors/quaternions (zero per-frame GC churn).
 */
export class CameraRig {
  public mode: CameraMode = 'cab';
  public lookYaw = 0;
  public lookPitch = 0;
  public tracksideAnchorS: number;
  public readonly dronePos = new THREE.Vector3();
  public droneYaw = 0;
  public dronePitch = -0.25;
  public readonly heldDroneKeys = new Set<string>();
  public cabLeanOut = true;
  private cabLeanBlend = 1;
  private slipPhase = 0;
  private chaseYawOff = 0.72;
  private chaseOrbitDist = 18.5;
  private chaseUpOff = 5.4;
  private chaseLookAhead = 2.2;
  private chaseTunnelBlend = 0;
  private chaseInitialized = false;

  // Kinetic footplate feel state (pre-allocated scalars; zero GC)
  private inertiaPitch = 0;
  private jointJoltPos = 0;
  private jointJoltVel = 0;
  private lastJointIdx = 0;
  private jointInitialized = false;
  private shudderPhase = 0;
  private shudderX = 0;
  private shudderY = 0;
  private smoothedFov = 58;
  private lastTargetFov = 58;
  private fovInitialized = false;

  // 1936 Title Curtain live orbit & glide-to-cab transition
  public titleOrbitActive = false;
  private titleOrbitPhase = 0;
  private titleGlideBlend = 1;
  private readonly titleLastPos = new THREE.Vector3();
  private readonly titleLastQuat = new THREE.Quaternion();

  // Scratch math objects reused every frame
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpQuatA = new THREE.Quaternion();
  private readonly tmpQuatB = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpSampleA = createRouteSample();
  private readonly tmpSampleB = createRouteSample();

  private readonly route: RouteData;

  constructor(route: RouteData, startS: number) {
    this.route = route;
    this.tracksideAnchorS = wrapMod(startS + 90, route.totalLength);
  }

  public toggleCabLeanOut(): boolean {
    this.cabLeanOut = !this.cabLeanOut;
    return this.cabLeanOut;
  }

  public get cabLeanBlendValue(): number {
    return this.cabLeanBlend;
  }

  public resetChaseSmoothing(): void {
    this.chaseInitialized = false;
  }

  public resetKinesthetics(wheelTravelM = 0): void {
    this.inertiaPitch = 0;
    this.jointJoltPos = 0;
    this.jointJoltVel = 0;
    this.shudderPhase = 0;
    this.shudderX = 0;
    this.shudderY = 0;
    this.lastJointIdx = Math.floor(wheelTravelM / RAIL_JOINT_LEN_M);
    this.jointInitialized = true;
  }

  public getKinestheticDebug(): {
    inertiaPitch: number;
    jointJoltPos: number;
    shudderY: number;
    targetFov: number;
  } {
    return {
      inertiaPitch: this.inertiaPitch,
      jointJoltPos: this.jointJoltPos,
      shudderY: this.shudderY,
      targetFov: this.lastTargetFov,
    };
  }

  public setMode(mode: CameraMode, currentS: number): void {
    this.mode = mode;
    if (mode === 'chase') {
      this.chaseInitialized = false;
    } else if (mode === 'trackside') {
      this.tracksideAnchorS = wrapMod(currentS + 95, this.route.totalLength);
    } else if (mode === 'drone') {
      this.snapDroneAbove(currentS);
    }
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  public cycle(currentS: number): CameraMode {
    const idx = CAM_ORDER.indexOf(this.mode);
    const next = CAM_ORDER[(idx + 1) % CAM_ORDER.length];
    this.setMode(next, currentS);
    return next;
  }

  public snapDroneAbove(s: number): void {
    const sp = this.route.sampleAtSInto(s, this.tmpSampleA);
    const distHarbour = Math.abs(s - this.route.harbourCenterS);
    if (distHarbour < 160) {
      this.dronePos.set(1975, 86, 2740);
      this.tmpVecA.set(1795, 6, 3005).sub(this.dronePos).normalize();
      this.droneYaw = Math.atan2(-this.tmpVecA.x, -this.tmpVecA.z);
      this.dronePitch = Math.asin(clamp(this.tmpVecA.y, -0.92, 0.92));
      return;
    }
    this.dronePos.copy(sp.pos)
      .addScaledVector(sp.flatRight, 72)
      .addScaledVector(sp.tan, -95)
      .addScaledVector(WORLD_UP, 62);
    const groundY = sampleTerrainHeight(this.route, this.dronePos.x, this.dronePos.z);
    if (this.dronePos.y < groundY + 28) this.dronePos.y = groundY + 28;
    this.tmpVecA.copy(sp.pos)
      .addScaledVector(sp.tan, 48)
      .addScaledVector(WORLD_UP, 6)
      .sub(this.dronePos)
      .normalize();
    this.droneYaw = Math.atan2(-this.tmpVecA.x, -this.tmpVecA.z);
    this.dronePitch = Math.asin(clamp(this.tmpVecA.y, -0.92, 0.92));
  }

  public applyLookDrag(dx: number, dy: number): void {
    if (this.mode === 'drone') {
      this.droneYaw -= dx * 0.0045;
      this.dronePitch = clamp(this.dronePitch - dy * 0.004, -1.35, 1.35);
    } else {
      this.lookYaw = clamp(this.lookYaw - dx * 0.0045, -1.35, 1.35);
      this.lookPitch = clamp(this.lookPitch - dy * 0.0038, -0.75, 0.65);
    }
  }

  private stepKinesthetics(dt: number, sp: RouteSample, phys: SteamPhysicsState, reducedMotion: boolean, camera: THREE.PerspectiveCamera): void {
    const motionScale = reducedMotion ? 0.15 : 1.0;
    const safeDt = Math.max(0, dt);

    // Dynamic speed FOV (58 deg at rest -> 64 deg at 55+ MPH, 55 deg in Ben Kestrel Tunnel)
    if (!this.fovInitialized) {
      this.smoothedFov = camera.fov;
      this.fovInitialized = true;
    }
    if (this.mode !== 'drone') {
      const speedFrac = clamp(phys.absSpeedMPH / 55, 0, 1);
      const rawTargetFov = sp.inTunnel ? 55 : lerp(58, 64, speedFrac);
      const targetFov = lerp(58, rawTargetFov, reducedMotion ? 0.25 : 1.0);
      this.lastTargetFov = targetFov;
      const prevFov = camera.fov;
      this.smoothedFov = lerp(this.smoothedFov, targetFov, expLerpFactor(3.8, safeDt));
      if (Math.abs(this.smoothedFov - prevFov) > 0.02) {
        camera.fov = this.smoothedFov;
        camera.updateProjectionMatrix();
      }
    }

    // Longitudinal inertia pitch kick (nose lifts on hard departure, dips under Westinghouse braking)
    const targetInertia = clamp(phys.accelMs2 * 0.032, -0.024, 0.018) * motionScale;
    this.inertiaPitch = lerp(this.inertiaPitch, targetInertia, expLerpFactor(6.5, safeDt));

    // 60-ft rail-joint micro-jolt synced with layers.ts RAIL_JOINT_LEN_M
    const jIdx = Math.floor(phys.wheelTravelM / RAIL_JOINT_LEN_M);
    if (!this.jointInitialized) {
      this.lastJointIdx = jIdx;
      this.jointInitialized = true;
    } else if (safeDt > 0 && jIdx !== this.lastJointIdx) {
      this.lastJointIdx = jIdx;
      if (phys.absSpeedMPH > 2.0) {
        this.jointJoltVel -= 0.65 * clamp(phys.absSpeedMPH / 45, 0.2, 1.35) * motionScale;
      }
    }
    if (safeDt > 0) {
      const steps = Math.max(1, Math.ceil(safeDt / 0.016));
      const h = Math.min(safeDt, 0.05) / steps;
      for (let i = 0; i < steps; i++) {
        const acc = -484 * this.jointJoltPos - 24.2 * this.jointJoltVel;
        this.jointJoltVel += acc * h;
        this.jointJoltPos = clamp(this.jointJoltPos + this.jointJoltVel * h, -0.035, 0.035);
      }
    }

    // Viaduct and heavy-brake structural micro-shudder
    const bridgeAmp = sp.onBridge && phys.absSpeedMPH > 6
      ? 0.008 * clamp(phys.absSpeedMPH / 35, 0.3, 1.2)
      : 0;
    const brakeAmp = phys.brakeCylinderPSI > 52 && phys.absSpeedMPH > 10
      ? 0.011 * clamp((phys.brakeCylinderPSI - 52) / 20, 0.2, 1.0)
      : 0;
    const shudderAmp = Math.max(bridgeAmp, brakeAmp) * motionScale;
    if (shudderAmp > 0 && safeDt > 0) {
      this.shudderPhase += safeDt;
      const waveY = Math.sin(this.shudderPhase * 43) * 0.55
        + Math.sin(this.shudderPhase * 71) * 0.30
        + Math.sin(this.shudderPhase * 107) * 0.15;
      const waveX = Math.sin(this.shudderPhase * 37 + 1.3) * 0.50
        + Math.cos(this.shudderPhase * 67) * 0.35;
      this.shudderY = waveY * shudderAmp;
      this.shudderX = waveX * shudderAmp * 0.7;
    } else if (shudderAmp === 0) {
      this.shudderY = 0;
      this.shudderX = 0;
    }
  }

  public startTitleOrbit(): void {
    this.titleOrbitActive = true;
    this.titleOrbitPhase = 0;
    this.titleGlideBlend = 1;
  }

  public dismissTitleOrbit(reducedMotion: boolean): void {
    this.titleOrbitActive = false;
    this.titleGlideBlend = reducedMotion ? 1 : 0;
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    sp: RouteSample,
    basisMat: THREE.Matrix4,
    phys: SteamPhysicsState,
    passengerCoachObj: THREE.Object3D,
    reducedMotion: boolean,
    cabSwayPhaseOverride?: number
  ): void {
    if (this.titleOrbitActive) {
      this.titleOrbitPhase += Math.max(0, dt) * (reducedMotion ? 0.04 : 0.14);
      const yaw = 0.68 + Math.sin(this.titleOrbitPhase) * 0.28;
      const dist = 15.5;
      const upOff = 4.2;
      this.tmpVecA.copy(sp.pos)
        .addScaledVector(sp.tan, 1.5)
        .addScaledVector(WORLD_UP, 2.1);
      this.tmpVecB.copy(sp.pos)
        .addScaledVector(sp.tan, Math.cos(yaw) * dist)
        .addScaledVector(sp.flatRight, Math.sin(yaw) * dist)
        .addScaledVector(WORLD_UP, upOff);
      const minY = sampleTerrainHeight(this.route, this.tmpVecB.x, this.tmpVecB.z) + 1.8;
      if (this.tmpVecB.y < minY) this.tmpVecB.y = minY;
      camera.position.copy(this.tmpVecB);
      camera.lookAt(this.tmpVecA);
      this.titleLastPos.copy(camera.position);
      this.titleLastQuat.copy(camera.quaternion);
      return;
    }

    this.stepKinesthetics(dt, sp, phys, reducedMotion, camera);
    const swayPhase = cabSwayPhaseOverride ?? phys.cabSwayPhase;
    if (this.mode === 'cab') {
      const motionScale = reducedMotion ? 0.12 : 1.0;
      const swayAmt = Math.min(0.05, phys.absSpeedMPH * 0.001) * motionScale;
      let slipShake = 0;
      if (phys.slipActive) {
        this.slipPhase += dt;
        const slipWave = Math.sin(this.slipPhase * 37) * 0.55
          + Math.sin(this.slipPhase * 61) * 0.30
          + Math.sin(this.slipPhase * 89) * 0.15;
        slipShake = slipWave * 0.024 * phys.wheelSlip * motionScale;
      } else {
        this.slipPhase = 0;
      }
      const swayX = Math.sin(swayPhase * 0.7) * swayAmt + slipShake + this.shudderX;
      const swayY = Math.abs(Math.sin(swayPhase * 1.4)) * swayAmt * 0.6 + this.jointJoltPos + this.shudderY;

      // Smoothly blend between leaning out the right cab window (1) and inside cab interior (0)
      const targetLean = this.cabLeanOut ? 1 : 0;
      this.cabLeanBlend += (targetLean - this.cabLeanBlend) * expLerpFactor(8, dt);
      const b = this.cabLeanBlend;

      const isNarrowPortrait = camera.aspect < 0.85;
      const outRight = isNarrowPortrait ? 1.62 : 1.64;
      const outTan = isNarrowPortrait ? -0.84 : -0.78;
      const outYaw = 0.03;
      const inRight = isNarrowPortrait ? 0.42 : 0.46;
      const inTan = isNarrowPortrait ? -2.02 : -1.94;
      const inYaw = 0.04;

      const eyeRight = inRight + (outRight - inRight) * b;
      const eyeTan = inTan + (outTan - inTan) * b;
      const eyeY = 2.76 + (2.88 - 2.76) * b;
      const yawBase = inYaw + (outYaw - inYaw) * b;
      const pitchBase = -0.075 + (-0.045 - (-0.075)) * b;

      this.tmpVecA.copy(sp.pos)
        .addScaledVector(sp.right, eyeRight + swayX)
        .addScaledVector(sp.up, eyeY + swayY)
        .addScaledVector(sp.tan, eyeTan);
      camera.position.copy(this.tmpVecA);
      this.tmpQuatA.setFromRotationMatrix(basisMat);
      this.tmpEuler.set(this.lookPitch + pitchBase + this.inertiaPitch, this.lookYaw + yawBase, 0, 'YXZ');
      this.tmpQuatB.setFromEuler(this.tmpEuler);
      camera.quaternion.copy(this.tmpQuatA).multiply(this.tmpQuatB);

      if (this.titleGlideBlend < 1) {
        this.titleGlideBlend = Math.min(1, this.titleGlideBlend + Math.max(0, dt) / 1.05);
        const t = this.titleGlideBlend;
        const ease = t * t * (3 - 2 * t);
        camera.position.lerpVectors(this.titleLastPos, camera.position, ease);
        camera.quaternion.slerpQuaternions(this.titleLastQuat, camera.quaternion, ease);
      }
      return;
    }

    if (this.mode === 'chase') {
      const totalLen = this.route.totalLength;
      const aheadInTunnel = this.route.sampleAtSInto(wrapMod(sp.s + 16, totalLen), this.tmpSampleA).inTunnel;
      const behindInTunnel = this.route.sampleAtSInto(wrapMod(sp.s - 14, totalLen), this.tmpSampleB).inTunnel;
      const tunnelFrame = sp.inTunnel || aheadInTunnel || behindInTunnel;

      const tYaw = tunnelFrame ? 0.0 : sp.isStation ? 0.44 : 0.72;
      const tDist = tunnelFrame ? 10.5 : sp.isStation ? 20.5 : 18.5;
      const tUp = tunnelFrame ? 4.55 : sp.isStation ? 7.8 : 5.4;
      const tLook = tunnelFrame ? 4.0 : 2.2;
      const tTunnel = tunnelFrame ? 1.0 : 0.0;

      if (!this.chaseInitialized) {
        this.chaseYawOff = tYaw;
        this.chaseOrbitDist = tDist;
        this.chaseUpOff = tUp;
        this.chaseLookAhead = tLook;
        this.chaseTunnelBlend = tTunnel;
        this.chaseInitialized = true;
      } else {
        const k = expLerpFactor(5.0, dt);
        this.chaseYawOff += (tYaw - this.chaseYawOff) * k;
        this.chaseOrbitDist += (tDist - this.chaseOrbitDist) * k;
        this.chaseUpOff += (tUp - this.chaseUpOff) * k;
        this.chaseLookAhead += (tLook - this.chaseLookAhead) * k;
        this.chaseTunnelBlend += (tTunnel - this.chaseTunnelBlend) * k;
      }

      // Three-quarter rear-right framing; smoothly tucks straight behind the loco inside tunnel bores.
      const lookScale = 1 - this.chaseTunnelBlend * 0.85;
      const yaw = this.lookYaw * lookScale + this.chaseYawOff;
      const upOff = this.chaseUpOff - this.lookPitch * 12 * lookScale;
      this.tmpVecA.copy(sp.pos).addScaledVector(sp.tan, this.chaseLookAhead).addScaledVector(WORLD_UP, 2.4);
      this.tmpVecB.copy(this.tmpVecA)
        .addScaledVector(sp.tan, -Math.cos(yaw) * this.chaseOrbitDist)
        .addScaledVector(sp.flatRight, Math.sin(yaw) * this.chaseOrbitDist)
        .addScaledVector(WORLD_UP, upOff - 2.4);
      if (sp.inTunnel || behindInTunnel) {
        this.tmpVecB.y = clamp(this.tmpVecB.y, sp.pos.y + 3.1, sp.pos.y + 5.65);
      } else {
        const minY = sampleTerrainHeight(this.route, this.tmpVecB.x, this.tmpVecB.z) + 1.8;
        if (this.tmpVecB.y < minY) this.tmpVecB.y = minY;
      }
      camera.position.copy(this.tmpVecB);
      camera.lookAt(this.tmpVecA);
      return;
    }

    if (this.mode === 'trackside') {
      let ts = this.route.sampleAtSInto(this.tracksideAnchorS, this.tmpSampleA);
      if (ts.pos.distanceTo(sp.pos) > 220) {
        this.tracksideAnchorS = wrapMod(phys.s + 95, this.route.totalLength);
        ts = this.route.sampleAtSInto(this.tracksideAnchorS, this.tmpSampleA);
      }
      const side = ts.inTunnel ? 0 : 12;
      const upOff = ts.inTunnel ? 3.2 : 5.2;
      camera.position.copy(ts.pos).addScaledVector(ts.flatRight, side).addScaledVector(WORLD_UP, upOff);
      if (!ts.inTunnel) {
        const minY = sampleTerrainHeight(this.route, camera.position.x, camera.position.z) + 1.8;
        if (camera.position.y < minY) camera.position.y = minY;
      }
      camera.lookAt(sp.pos.x, sp.pos.y + 2.2, sp.pos.z);
      return;
    }

    if (this.mode === 'passenger') {
      const motionScale = reducedMotion ? 0.15 : 1.0;
      const swayP = Math.sin(phys.cabSwayPhase * 0.55) * Math.min(0.035, phys.absSpeedMPH * 0.0007) * motionScale;
      this.tmpVecA.set(1.92, 2.98 + swayP + this.jointJoltPos + this.shudderY * 0.7, -0.5);
      passengerCoachObj.localToWorld(this.tmpVecA);
      camera.position.copy(this.tmpVecA);
      this.tmpVecB.set(1.8, 2.55, -26.0);
      passengerCoachObj.localToWorld(this.tmpVecB);
      camera.lookAt(this.tmpVecB);
      if (Math.abs(this.lookYaw) > 0.001 || Math.abs(this.lookPitch) > 0.001 || Math.abs(this.inertiaPitch) > 0.0001) {
        this.tmpEuler.set(this.lookPitch * 0.7 + this.inertiaPitch * 0.85, this.lookYaw * 0.9, 0, 'YXZ');
        this.tmpQuatB.setFromEuler(this.tmpEuler);
        camera.quaternion.multiply(this.tmpQuatB);
      }
      return;
    }

    // Drone free-fly camera
    const moveSpeed = (this.heldDroneKeys.has('ShiftLeft') || this.heldDroneKeys.has('ShiftRight') ? 280 : 95) * dt;
    this.tmpFwd.set(
      -Math.sin(this.droneYaw) * Math.cos(this.dronePitch),
      Math.sin(this.dronePitch),
      -Math.cos(this.droneYaw) * Math.cos(this.dronePitch),
    ).normalize();
    this.tmpRight.crossVectors(this.tmpFwd, WORLD_UP).normalize();
    if (this.heldDroneKeys.has('KeyW')) this.dronePos.addScaledVector(this.tmpFwd, moveSpeed);
    if (this.heldDroneKeys.has('KeyS')) this.dronePos.addScaledVector(this.tmpFwd, -moveSpeed);
    if (this.heldDroneKeys.has('KeyD')) this.dronePos.addScaledVector(this.tmpRight, moveSpeed);
    if (this.heldDroneKeys.has('KeyA')) this.dronePos.addScaledVector(this.tmpRight, -moveSpeed);
    if (this.heldDroneKeys.has('KeyE') || this.heldDroneKeys.has('Space')) this.dronePos.y += moveSpeed;
    if (this.heldDroneKeys.has('KeyQ')) this.dronePos.y -= moveSpeed;
    camera.position.copy(this.dronePos);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(this.dronePitch, this.droneYaw, 0);
  }
}
