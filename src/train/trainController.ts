import * as THREE from 'three';
import type { QualityTierId } from '../config/quality';
import type { LocoSpec } from '../career/runs';
import type { EventBus, GameEvents } from '../core/events';
import type { Disposable } from '../core/lifecycle';
import type { CameraMode } from '../core/types';
import { clamp, lerp, lerpWrapped } from '../world/noise';
import { createRouteSample, type RouteData, type RouteSample } from '../world/routeData';
import type { WorldTextures } from '../world/textures';
import { buildInteractiveCab, type CabControlId, type InteractiveCab } from './cab';
import { buildArticulatedConsist, type ArticulatedConsist } from './consist';
import { TrainControls, type ControlsSnapshot } from './controls';
import { buildLocomotive, type LocomotiveRig } from './locomotive';
import { SteamPhysics, type ControlMode } from './physics';
import { SteamParticleSystem } from './steam';

export const FIXED_DT = 1 / 60;
const MAX_PHYSICS_SUBSTEPS = 6;

export interface TrainControllerCallbacks {
  onRequestProSteam(): void;
  onModeCycle(): void;
  onModeChangeToast(mode: ControlMode): void;
  onHoverTip(tip: string | null, x: number, y: number): void;
  onSoundCaption(key: string, text: string, cooldownSec: number): void;
  onLeverClank(pitch: number): void;
}

export interface TrainFixedStepContext {
  isPaused: () => boolean;
  railWetness: number;
  snowCover: number;
  onFixedStep: (fixedDt: number) => void;
}

export interface TrainFixedStepResult {
  ctrl: ControlsSnapshot;
  sp: RouteSample;
  renderS: number;
  renderSp: RouteSample;
  renderWheelAngle: number;
  renderWheelTravel: number;
  renderCabSway: number;
}

export interface TrainVisualContext {
  isPaused: boolean;
  renderS: number;
  renderSp: RouteSample;
  renderWheelAngle: number;
  renderWheelTravel: number;
  ctrl: ControlsSnapshot;
  cameraMode: CameraMode;
  cabLeanOut: boolean;
  cabLeanBlend: number;
  lampFactor: number;
  headlampFactor: number;
  snowCover: number;
  rainAmount: number;
}

export interface TrainControllerOptions {
  bus: EventBus<GameEvents>;
  route: RouteData;
  scene: THREE.Scene;
  textures: WorldTextures;
  qualityId: QualityTierId;
  startS: number;
  callbacks: TrainControllerCallbacks;
}

/**
 * Owns locomotive, consist, interactive 3D cab, particle steam, physics simulation,
 * controls, fixed-step 1/60 s accumulator, render-pose interpolation, and the Phase 21
 * external wreck-control & slow-motion simTimeScale hooks.
 */
export class TrainController implements Disposable {
  public readonly physics: SteamPhysics;
  public readonly controls: TrainControls;
  public readonly loco: LocomotiveRig;
  public readonly consist: ArticulatedConsist;
  public readonly cab: InteractiveCab;
  public readonly steam: SteamParticleSystem;

  public readonly basisMat = new THREE.Matrix4();
  public readonly locoVelWorld = new THREE.Vector3();

  private readonly bus: EventBus<GameEvents>;
  private readonly route: RouteData;
  private readonly callbacks: TrainControllerCallbacks;

  private cabWhistlePull = 0;
  private physicsAccum = 0;
  private prevPoseS = 0;
  private prevPoseWheelAngle = 0;
  private prevPoseWheelTravel = 0;
  private prevPoseCabSway = 0;
  private prevSlipActive = false;
  private prevSafetyValve = false;
  private prevFusibleBlown = false;
  private prevBrakePipePSI = 90;
  private prevWhistleActive = false;

  private simTimeScaleVal = 1.0;
  private externalWreckControl = false;

  private readonly tmpNegTan = new THREE.Vector3();
  private readonly scratchSpPre = createRouteSample();
  private readonly scratchRenderSp = createRouteSample();

  constructor(opts: TrainControllerOptions) {
    this.bus = opts.bus;
    this.route = opts.route;
    this.callbacks = opts.callbacks;

    this.loco = buildLocomotive(opts.textures);
    this.consist = buildArticulatedConsist(opts.textures);
    this.steam = new SteamParticleSystem(opts.textures.smokeSprite, opts.qualityId);
    opts.scene.add(this.loco.group, this.consist.group, this.steam.group);

    this.physics = new SteamPhysics(opts.startS);
    this.syncPrevRenderPose();

    this.controls = new TrainControls({
      onShovelCoal: () => {
        this.bus.emit('audio:unlock');
        const prevPrime = this.physics.state.primeFireCount;
        const overfired = this.physics.shovelCoal(18);
        const primeFireTriggered = this.physics.state.primeFireCount > prevPrime;
        this.bus.emit('train:shovel', { overfired, primeFireTriggered });
        this.cab.triggerShovelAnimation();
        this.steam.triggerCoalSoot();
        if (overfired) {
          this.bus.emit('ui:toast', {
            text: 'Overfired! Green coal cools the bright fire — wait a few seconds.',
            kind: 'warn',
            durationSec: 3.4,
          });
          this.bus.emit('callum:speak', {
            line: 'Easy on the shovel! Wait till the bed drops below 82% so you don’t smother the bright fire.',
          });
        } else if (primeFireTriggered) {
          this.bus.emit('ui:toast', {
            text: 'PRIME FIRE! +Steam surge for 8 s',
            kind: 'good',
            durationSec: 2.8,
          });
        } else {
          this.bus.emit('ui:toast', {
            text: 'Coal shovelled into firebox!',
            kind: 'info',
            durationSec: 2.2,
          });
        }
      },
      onModeChange: (mode) => this.callbacks.onModeChangeToast(mode),
      onModeCycle: () => this.callbacks.onModeCycle(),
      onWhistleStart: () => this.bus.emit('audio:unlock'),
    });

    this.cab = buildInteractiveCab(opts.textures, {
      onRegulator: (v) => {
        if (this.controls.mode === 'easy') {
          this.controls.easyLever = v > 0.02 ? v : 0;
        } else {
          if (v > 0) this.controls.emergencyBrake = false;
          if (v < 0.98) this.controls.uiOverdrive = false;
          this.controls.regulator = v;
        }
      },
      onReverser: (v) => {
        this.callbacks.onRequestProSteam();
        this.controls.reverser = v;
      },
      onBrake: (v) => {
        if (this.controls.mode === 'easy') {
          this.controls.easyLever = -v;
        } else {
          if (v < 0.95) this.controls.emergencyBrake = false;
          if (v > 0.05) this.controls.uiOverdrive = false;
          this.controls.brakeCmd = v;
        }
      },
      onDamper: (v) => {
        this.callbacks.onRequestProSteam();
        this.controls.damper = v;
      },
      onSanderToggle: () => {
        this.controls.uiSandersOn = !this.controls.uiSandersOn;
        this.controls.sanders = this.controls.uiSandersOn;
        this.callbacks.onLeverClank(1.18);
      },
      onInjectorToggle: () => {
        this.controls.injector = !this.controls.injector;
        this.callbacks.onLeverClank(0.92);
      },
      onWhistle: (pullDepth) => {
        this.bus.emit('audio:unlock');
        this.cabWhistlePull = pullDepth;
        this.controls.uiWhistleHeld = pullDepth > 0.04;
        this.controls.setWhistle(pullDepth > 0.04);
      },
      onLeverClank: (pitch) => {
        this.bus.emit('audio:unlock');
        this.callbacks.onLeverClank(pitch);
      },
      onFireboxShovel: () => this.controls.triggerShovelCoal(),
      onHoverTip: (tip, x, y) => this.callbacks.onHoverTip(tip, x, y),
    });
    this.loco.group.add(this.cab.group);
  }

  public get simTimeScale(): number {
    return this.simTimeScaleVal;
  }

  public setSimTimeScale(scale: number): void {
    this.simTimeScaleVal = clamp(scale, 0, 2);
  }

  public get isExternalWreckControl(): boolean {
    return this.externalWreckControl;
  }

  /**
   * Phase 21 hook: suspends player input/physics stepping and releases loco/consist
   * world transforms so an external WreckSimulation can drive rigid-body motion.
   */
  public setExternalWreckControl(active: boolean): void {
    this.externalWreckControl = active;
    if (active) {
      this.physicsAccum = 0;
    } else {
      this.syncPrevRenderPose();
    }
  }

  public syncPrevRenderPose(): void {
    const st = this.physics.state;
    this.prevPoseS = st.s;
    this.prevPoseWheelAngle = st.wheelAngleRad;
    this.prevPoseWheelTravel = st.wheelTravelM;
    this.prevPoseCabSway = st.cabSwayPhase;
  }

  public resetAccumulator(): void {
    this.physicsAccum = 0;
    this.syncPrevRenderPose();
  }

  public resetForJump(wrappedS: number): void {
    this.physics.jumpToS(wrappedS, true);
    this.resetAccumulator();
    this.controls.easyLever = 0;
    this.controls.easySetBack = false;
    this.controls.regulator = 0;
    this.controls.brakeCmd = 0;
    this.controls.emergencyBrake = false;
    this.controls.uiOverdrive = false;
    this.controls.overdrive = false;
  }

  public resetForLevelStart(startS: number): void {
    this.physics.resetForLevelStart(startS);
    this.resetAccumulator();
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
  }

  public repairBoiler(): void {
    this.physics.repairFusiblePlug();
    this.controls.easyLever = 0;
    this.controls.regulator = 0;
    this.controls.brakeCmd = 0;
    this.controls.emergencyBrake = false;
    this.controls.easySetBack = false;
    this.controls.uiOverdrive = false;
    this.controls.overdrive = false;
  }

  public applyLocoVisuals(spec: LocoSpec): void {
    this.loco.setLivery(spec.boilerHex);
    this.loco.setHeadboard(spec.plateTitle, spec.plateSub);
    this.consist.setLivery(spec.boilerHex);
    this.cab.setWoodAndNameplate(spec.cabWoodHex, spec.plateTitle, spec.plateSub);
  }

  public handleCabQuickTap(id: CabControlId): void {
    if (id === 'sander') {
      this.controls.uiSandersOn = !this.controls.uiSandersOn;
      this.controls.sanders = this.controls.uiSandersOn;
    } else if (id === 'injector') {
      this.controls.injector = !this.controls.injector;
    } else if (id === 'whistle') {
      this.bus.emit('audio:unlock');
      this.cabWhistlePull = 0.65;
      this.controls.uiWhistleHeld = true;
      this.controls.setWhistle(true);
    } else if (id === 'firebox') {
      if (this.cab.isFireboxOpen()) {
        this.controls.triggerShovelCoal();
      } else {
        this.cab.setFireboxOpen(true);
        this.bus.emit('ui:toast', {
          text: 'Firebox doors open — tap again to shovel coal!',
          kind: 'info',
          durationSec: 2.4,
        });
      }
    }
  }

  public releaseCabWhistle(): void {
    this.cabWhistlePull = 0;
    this.controls.uiWhistleHeld = false;
    this.controls.setWhistle(false);
  }

  public getWhistlePull(ctrl: ControlsSnapshot): number {
    return this.cabWhistlePull > 0.04 ? this.cabWhistlePull : (ctrl.whistle ? 1.0 : 0);
  }

  public setQuality(id: QualityTierId): void {
    this.steam.setQuality(id);
  }

  public stepFixed(dt: number, ctx: TrainFixedStepContext): TrainFixedStepResult {
    const simDt = dt * this.simTimeScaleVal;
    const ctrl = this.controls.update(this.externalWreckControl ? 0 : simDt, this.physics.state.absSpeedMPH);

    if (!ctx.isPaused() && !this.externalWreckControl) {
      this.physicsAccum = Math.min(this.physicsAccum + simDt, FIXED_DT * MAX_PHYSICS_SUBSTEPS);
      let substeps = 0;
      while (this.physicsAccum >= FIXED_DT && substeps < MAX_PHYSICS_SUBSTEPS && !ctx.isPaused()) {
        this.syncPrevRenderPose();
        const spPre = this.route.sampleAtSInto(this.physics.state.s, this.scratchSpPre);
        this.physics.step(
          FIXED_DT,
          ctrl,
          spPre,
          this.route.totalLength,
          ctx.railWetness,
          ctx.snowCover,
        );
        ctx.onFixedStep(FIXED_DT);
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

    if (!ctx.isPaused()) {
      const pst = this.physics.state;
      if (pst.slipActive !== this.prevSlipActive) {
        this.bus.emit('train:wheelslip', { active: pst.slipActive, intensity: pst.wheelSlip });
        if (pst.slipActive) {
          this.callbacks.onSoundCaption('slip', '[Wheelslip — Driving Wheels Spinning]', 4);
        }
      }
      if (pst.safetyValveActive && !this.prevSafetyValve) {
        this.callbacks.onSoundCaption('safety', '[Safety Valve Blowing Off]', 5);
      }
      if (pst.fusiblePlugBlown && !this.prevFusibleBlown) {
        this.callbacks.onSoundCaption('fusible', '[FUSIBLE PLUG BLOWN — Crown Sheet Dry!]', 6);
      }
      const pipeDropRate = simDt > 0 ? (this.prevBrakePipePSI - pst.brakePipePSI) / simDt : 0;
      if (pipeDropRate > 12) {
        this.callbacks.onSoundCaption('brake_hiss', '[Heavy Air Brake Exhaust]', 4);
      }
      if (ctrl.whistle !== this.prevWhistleActive) {
        this.bus.emit('train:whistle', { active: ctrl.whistle, pullDepth: this.getWhistlePull(ctrl) });
        this.prevWhistleActive = ctrl.whistle;
      }
      this.prevSlipActive = pst.slipActive;
      this.prevSafetyValve = pst.safetyValveActive;
      this.prevFusibleBlown = pst.fusiblePlugBlown;
      this.prevBrakePipePSI = pst.brakePipePSI;
    }

    return {
      ctrl,
      sp,
      renderS,
      renderSp,
      renderWheelAngle,
      renderWheelTravel,
      renderCabSway,
    };
  }

  public updateVisuals(visualDt: number, simDt: number, ctx: TrainVisualContext): void {
    const {
      isPaused,
      renderS,
      renderSp,
      renderWheelAngle,
      renderWheelTravel,
      ctrl,
      cameraMode,
      cabLeanOut,
      cabLeanBlend,
      lampFactor,
      headlampFactor,
      snowCover,
      rainAmount,
    } = ctx;

    const hideValveGear = cameraMode === 'cab' && !cabLeanOut && cabLeanBlend < 0.05;
    this.loco.setValveGearVisible(!hideValveGear);

    if (!this.externalWreckControl) {
      this.loco.group.position.copy(renderSp.pos);
      this.tmpNegTan.copy(renderSp.tan).negate();
      this.basisMat.makeBasis(renderSp.right, renderSp.up, this.tmpNegTan);
      this.loco.group.quaternion.setFromRotationMatrix(this.basisMat);
      this.loco.update(renderWheelAngle, this.physics.state.effReverser);
      const tenderCoalPct = Math.max(22, 100 - this.physics.state.shovelCount * 1.8);
      this.consist.update(renderS, renderWheelTravel, tenderCoalPct, this.route);
    }

    this.locoVelWorld.copy(renderSp.tan).multiplyScalar(this.physics.state.speedMs);
    this.loco.setHeadlamp(headlampFactor);
    this.consist.setNightAndSnow(lampFactor, snowCover);

    this.cab.update(
      isPaused ? 0 : simDt,
      this.physics.state,
      ctrl.sanders,
      ctrl.injector,
      ctrl.whistle,
      renderSp.inTunnel,
      rainAmount,
      cameraMode === 'cab',
    );
    this.steam.update(
      visualDt,
      this.loco,
      this.physics.state,
      ctrl.whistle,
      renderSp.inTunnel,
      renderSp.pos.y,
      this.locoVelWorld,
    );
  }

  public setEasyLever(v: number): void {
    if (v > 0) this.controls.emergencyBrake = false;
    this.controls.easyLever = v;
  }

  public setThrottle(v: number): void {
    if (v > 0) this.controls.emergencyBrake = false;
    this.controls.regulator = clamp(v, 0, 1);
    this.controls.uiOverdrive = v > 1.02;
  }

  public setRegulator(v: number): void {
    if (v > 0) this.controls.emergencyBrake = false;
    if (v < 0.98) this.controls.uiOverdrive = false;
    this.controls.regulator = v;
  }

  public setBrake(v: number): void {
    if (v < 0.95) this.controls.emergencyBrake = false;
    if (v > 0.05) this.controls.uiOverdrive = false;
    this.controls.brakeCmd = v;
  }

  public toggleSetBack(): void {
    this.controls.easySetBack = !this.controls.easySetBack;
    if (this.controls.easySetBack) {
      this.controls.emergencyBrake = false;
      this.controls.uiOverdrive = false;
      this.controls.easyLever = 0;
      this.controls.regulator = 0;
      this.bus.emit('ui:toast', {
        text: 'Set Back engaged (reverse capped at 10 MPH). Push Throttle to back up.',
        kind: 'info',
        durationSec: 3.5,
      });
    }
  }

  public setSandersOn(on: boolean): void {
    this.controls.uiSandersOn = on;
    this.controls.sanders = on;
  }

  public setWhistleHeld(down: boolean): void {
    this.controls.uiWhistleHeld = down;
    this.controls.setWhistle(down);
  }

  public toggleEmergencyBrake(): void {
    this.controls.triggerEmergencyBrake(!this.controls.emergencyBrake);
    if (this.controls.emergencyBrake) {
      this.callbacks.onSoundCaption('brake_hiss', '[Heavy Air Brake Exhaust — E-Stop]', 4);
    }
    this.bus.emit('ui:toast', {
      text: this.controls.emergencyBrake ? 'EMERGENCY BRAKE APPLIED!' : 'Emergency brake released.',
      kind: this.controls.emergencyBrake ? 'bad' : 'info',
      durationSec: 3.0,
    });
  }

  public applyProSteamMode(proSteam: boolean, silent = false): boolean {
    const prevCore = this.controls.modernCore;
    this.controls.modernCore = !proSteam;
    if (this.controls.mode !== 'driver') {
      this.controls.mode = 'driver';
      if (this.controls.easyLever > 0.04) {
        this.controls.regulator = clamp((this.controls.easyLever - 0.04) / 0.96, 0, 1);
        this.controls.brakeCmd = 0;
      } else if (this.controls.easyLever < -0.04) {
        this.controls.regulator = 0;
        this.controls.brakeCmd = clamp((-this.controls.easyLever - 0.04) / 0.96, 0, 1);
      }
    }
    if (!silent && prevCore === proSteam) {
      this.bus.emit('ui:toast', {
        text: proSteam
          ? 'Pro Steam enabled — manual Reverser & Damper unlocked.'
          : 'Modern Core active — auto cutoff & damper, real slip & resources.',
        kind: 'info',
        durationSec: 3.0,
      });
    }
    return prevCore === proSteam;
  }

  private readonly dopplerVec = new THREE.Vector3();

  public computeDopplerRatio(cameraPos: THREE.Vector3, locoPos: THREE.Vector3, isTrackside: boolean): number {
    if (!isTrackside || this.physics.state.absSpeedMPH <= 0.5) return 1.0;
    this.dopplerVec.subVectors(cameraPos, locoPos);
    const dist = this.dopplerVec.length();
    if (dist <= 1) return 1.0;
    const radialVel = this.locoVelWorld.dot(this.dopplerVec.multiplyScalar(1 / dist));
    return clamp(343 / Math.max(250, 343 - radialVel), 0.86, 1.16);
  }

  public dispose(): void {
    this.controls.dispose();
    this.cab.dispose();
    this.loco.dispose();
    this.consist.dispose();
    this.steam.dispose();
  }
}
