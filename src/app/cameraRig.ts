import * as THREE from 'three';
import type { RouteData, RouteSample } from '../world/routeData';
import type { SteamPhysicsState } from '../train/physics';
import type { CameraMode } from '../ui/hud';
import { clamp, wrapMod } from '../world/noise';
import { sampleTerrainHeight } from '../world/terrainMath';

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

  // Scratch math objects reused every frame
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpQuatA = new THREE.Quaternion();
  private readonly tmpQuatB = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private readonly route: RouteData;

  constructor(route: RouteData, startS: number) {
    this.route = route;
    this.tracksideAnchorS = wrapMod(startS + 90, route.totalLength);
  }

  public toggleCabLeanOut(): boolean {
    this.cabLeanOut = !this.cabLeanOut;
    return this.cabLeanOut;
  }

  public setMode(mode: CameraMode, currentS: number): void {
    this.mode = mode;
    if (mode === 'trackside') {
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
    const sp = this.route.sampleAtS(s);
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

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    sp: RouteSample,
    basisMat: THREE.Matrix4,
    phys: SteamPhysicsState,
    passengerCoachObj: THREE.Object3D,
    reducedMotion: boolean
  ): void {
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
      const swayX = Math.sin(phys.cabSwayPhase * 0.7) * swayAmt + slipShake;
      const swayY = Math.abs(Math.sin(phys.cabSwayPhase * 1.4)) * swayAmt * 0.6;

      // Smoothly blend between leaning out the right cab window (1) and inside cab interior (0)
      const targetLean = this.cabLeanOut ? 1 : 0;
      this.cabLeanBlend += (targetLean - this.cabLeanBlend) * Math.min(1, dt * 8);
      const b = this.cabLeanBlend;

      const isNarrowPortrait = camera.aspect < 0.85;
      const outRight = isNarrowPortrait ? 1.44 : 1.50;
      const outTan = isNarrowPortrait ? -1.66 : -1.48;
      const outYaw = isNarrowPortrait ? 0.02 : 0.03;
      const inRight = isNarrowPortrait ? 0.42 : 0.50;
      const inTan = isNarrowPortrait ? -2.06 : -1.96;
      const inYaw = 0.05;

      const eyeRight = inRight + (outRight - inRight) * b;
      const eyeTan = inTan + (outTan - inTan) * b;
      const eyeY = 2.68 + (2.86 - 2.68) * b;
      const yawBase = inYaw + (outYaw - inYaw) * b;
      const pitchBase = -0.06 + (-0.045 - (-0.06)) * b;

      this.tmpVecA.copy(sp.pos)
        .addScaledVector(sp.right, eyeRight + swayX)
        .addScaledVector(sp.up, eyeY + swayY)
        .addScaledVector(sp.tan, eyeTan);
      camera.position.copy(this.tmpVecA);
      this.tmpQuatA.setFromRotationMatrix(basisMat);
      this.tmpEuler.set(this.lookPitch + pitchBase, this.lookYaw + yawBase, 0, 'YXZ');
      this.tmpQuatB.setFromEuler(this.tmpEuler);
      camera.quaternion.copy(this.tmpQuatA).multiply(this.tmpQuatB);
      return;
    }

    if (this.mode === 'chase') {
      if (sp.inTunnel) {
        this.tmpVecA.copy(sp.pos)
          .addScaledVector(sp.tan, 15.5)
          .addScaledVector(sp.flatRight, 0.85)
          .addScaledVector(WORLD_UP, 3.6);
        camera.position.copy(this.tmpVecA);
        camera.lookAt(sp.pos.x, sp.pos.y + 2.4, sp.pos.z);
        return;
      }
      // Three-quarter rear-right framing; raised/tucked at stations to clear the goods shed roof.
      const yaw = this.lookYaw + (sp.isStation ? 0.44 : 0.72);
      const orbitDist = sp.isStation ? 20.5 : 18.5;
      const upOff = (sp.isStation ? 7.8 : 5.4) - this.lookPitch * 12;
      this.tmpVecA.copy(sp.pos).addScaledVector(sp.tan, 2.2).addScaledVector(WORLD_UP, 2.4);
      this.tmpVecB.copy(this.tmpVecA)
        .addScaledVector(sp.tan, -Math.cos(yaw) * orbitDist)
        .addScaledVector(sp.flatRight, Math.sin(yaw) * orbitDist)
        .addScaledVector(WORLD_UP, upOff - 2.4);
      const minY = sampleTerrainHeight(this.route, this.tmpVecB.x, this.tmpVecB.z) + 1.8;
      if (this.tmpVecB.y < minY) this.tmpVecB.y = minY;
      camera.position.copy(this.tmpVecB);
      camera.lookAt(this.tmpVecA);
      return;
    }

    if (this.mode === 'trackside') {
      const anchor = this.route.sampleAtS(this.tracksideAnchorS);
      if (anchor.pos.distanceTo(sp.pos) > 220) {
        this.tracksideAnchorS = wrapMod(phys.s + 95, this.route.totalLength);
      }
      const ts = this.route.sampleAtS(this.tracksideAnchorS);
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
      const swayP = Math.sin(phys.cabSwayPhase * 0.55) * Math.min(0.035, phys.absSpeedMPH * 0.0007);
      this.tmpVecA.set(1.92, 2.98 + swayP, -0.5);
      passengerCoachObj.localToWorld(this.tmpVecA);
      camera.position.copy(this.tmpVecA);
      this.tmpVecB.set(1.8, 2.55, -26.0);
      passengerCoachObj.localToWorld(this.tmpVecB);
      camera.lookAt(this.tmpVecB);
      if (Math.abs(this.lookYaw) > 0.001 || Math.abs(this.lookPitch) > 0.001) {
        this.tmpEuler.set(this.lookPitch * 0.7, this.lookYaw * 0.9, 0, 'YXZ');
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
