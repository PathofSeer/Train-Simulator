import { clamp } from '../world/noise';
import { readStorageString, writeStorageString } from '../core/storage';
import type { ControlMode, PhysicsInput } from './physics';

export interface ControlsSnapshot extends PhysicsInput {
  onboardingComplete: boolean;
  gamepadConnected: boolean;
  gamepadName: string;
}

const MODE_STORAGE_KEY = 'highland_steam_1936_mode_v1';

/**
 * Unified input controller supporting:
 *  - Easy Mode (single Power / Coast / Brake lever + auto-fireman)
 *  - Driver Mode (independent Regulator, Reverser/Cutoff, Brake, Sanders, Coal, Damper, Injector, Whistle)
 *  - Keyboard, Mouse, Multi-Touch (via individual pointerId in HUD), and Gamepad API
 */
export class TrainControls {
  public mode: ControlMode;
  public easyLever = 0;      // -1 .. +1
  public regulator = 0;      // 0 .. 1
  public reverser = 0.6;     // -0.75 .. +0.75
  public brakeCmd = 0;       // 0 .. 1
  public sanders = false;
  public damper = 0.55;      // 0 .. 1
  public injector = false;
  public whistle = false;
  public emergencyBrake = false;
  public easySetBack = false;
  public modernCore = false;
  public overdrive = false;
  public uiOverdrive = false;
  public onboardingComplete = false;
  public gamepadConnected = false;
  public gamepadName = '';

  private heldKeys = new Set<string>();
  private keyLocked = false;
  private paused = false;
  private setBackHoldSec = 0;
  private reverseHoldActive = false;
  private onShovelCoal: () => void;
  private onModeChange?: (mode: ControlMode) => void;
  private onModeCycle?: () => void;
  private onWhistleStart?: () => void;
  private prevGpButtons = new Map<number, boolean>();

  constructor(opts: {
    onShovelCoal: () => void;
    onModeChange?: (mode: ControlMode) => void;
    onModeCycle?: () => void;
    onWhistleStart?: () => void;
  }) {
    this.onShovelCoal = opts.onShovelCoal;
    this.onModeChange = opts.onModeChange;
    this.onModeCycle = opts.onModeCycle;
    this.onWhistleStart = opts.onWhistleStart;

    const saved = readStorageString(MODE_STORAGE_KEY);
    this.mode = saved === 'driver' ? 'driver' : 'easy';

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeld);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
  }

  private isInputBlocked(): boolean {
    return this.keyLocked || this.paused;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.heldKeys.clear();
      this.whistle = false;
      this.overdrive = false;
      this.setBackHoldSec = 0;
      if (this.reverseHoldActive) {
        this.reverseHoldActive = false;
        this.easySetBack = false;
        this.regulator = 0;
      }
    }
  }

  public setDroneInputLocked(locked: boolean): void {
    this.keyLocked = locked;
    if (locked) {
      this.heldKeys.clear();
      this.sanders = this.uiSandersOn;
      this.whistle = this.uiWhistleHeld;
      this.overdrive = false;
      this.setBackHoldSec = 0;
      if (this.reverseHoldActive) {
        this.reverseHoldActive = false;
        this.easySetBack = false;
        this.regulator = 0;
      }
    }
  }

  public setMode(mode: ControlMode): void {
    if (this.mode === mode) return;
    // Carry over current throttle/brake feel smoothly when switching modes!
    if (mode === 'driver') {
      if (this.easyLever > 0.04) {
        this.regulator = clamp((this.easyLever - 0.04) / 0.96, 0, 1);
        this.brakeCmd = 0;
      } else if (this.easyLever < -0.04) {
        this.regulator = 0;
        this.brakeCmd = clamp((-this.easyLever - 0.04) / 0.96, 0, 1);
      } else {
        this.regulator = 0;
        this.brakeCmd = 0;
      }
      if (this.reverser < 0.1 && this.reverser > -0.1) this.reverser = 0.6;
    } else {
      this.easyLever = this.brakeCmd > 0.08 ? -this.brakeCmd : this.regulator;
    }
    this.mode = mode;
    this.easySetBack = false;
    this.overdrive = false;
    this.uiOverdrive = false;
    this.setBackHoldSec = 0;
    this.reverseHoldActive = false;
    writeStorageString(MODE_STORAGE_KEY, mode);
    this.onModeChange?.(mode);
  }

  public toggleMode(): void {
    this.setMode(this.mode === 'easy' ? 'driver' : 'easy');
  }

  public triggerShovelCoal(): void {
    this.onShovelCoal();
  }

  public triggerEmergencyBrake(active: boolean): void {
    this.emergencyBrake = active;
    if (active) {
      this.regulator = 0;
      this.easyLever = -1;
      this.brakeCmd = 1;
      this.overdrive = false;
      this.uiOverdrive = false;
      this.setBackHoldSec = 0;
      this.reverseHoldActive = false;
    }
  }

  public setWhistle(active: boolean): void {
    if (active && !this.whistle) this.onWhistleStart?.();
    this.whistle = active;
  }

  public update(dt: number, absSpeedMPH: number): ControlsSnapshot {
    if (!this.paused && absSpeedMPH >= 1.2 && !this.onboardingComplete) {
      this.onboardingComplete = true;
    }

    let keyWhistle = false;
    let keySanders = false;
    let keyOverdrive = false;
    // Keyboard continuous adjustments (disabled while Drone WASD free-fly or modal pause is active)
    if (!this.isInputBlocked()) {
      const k = this.heldKeys;
      const throttleUpKey = k.has('KeyW') || k.has('ArrowUp');
      const throttleDownKey = k.has('KeyS') || k.has('ArrowDown');
      const shiftHeld = k.has('ShiftLeft') || k.has('ShiftRight');

      if (this.mode === 'easy') {
        if (throttleUpKey) {
          this.emergencyBrake = false;
          this.easyLever = clamp(this.easyLever + dt * 0.95, -1, 1);
        }
        if (throttleDownKey) {
          this.uiOverdrive = false;
          this.easyLever = clamp(this.easyLever - dt * 0.95, -1, 1);
        }
        if (k.has('Space')) {
          this.uiOverdrive = false;
          this.easyLever = clamp(this.easyLever - dt * 1.4, -1, 1);
        }
        if (k.has('KeyB')) {
          this.emergencyBrake = false;
          this.easyLever = Math.max(0, this.easyLever);
        }
      } else {
        if (this.modernCore) {
          if (throttleUpKey) {
            if (this.reverseHoldActive) {
              this.reverseHoldActive = false;
              this.easySetBack = false;
              this.regulator = 0;
            }
            this.setBackHoldSec = 0;
            this.emergencyBrake = false;
            this.regulator = clamp(this.regulator + dt * 0.72, 0, 1);
          } else if (throttleDownKey) {
            this.uiOverdrive = false;
            if (this.reverseHoldActive) {
              this.easySetBack = true;
              this.regulator = clamp(this.regulator + dt * 0.62, 0, 0.55);
            } else if (this.regulator <= 0.01 && absSpeedMPH < 0.85 && this.brakeCmd < 0.1 && !this.easySetBack) {
              this.setBackHoldSec += dt;
              if (this.setBackHoldSec >= 0.35) {
                this.reverseHoldActive = true;
                this.easySetBack = true;
                this.emergencyBrake = false;
                this.regulator = clamp(this.regulator + dt * 0.62, 0, 0.55);
              }
            } else {
              this.setBackHoldSec = 0;
              this.regulator = clamp(this.regulator - dt * 0.72, 0, 1);
            }
          } else {
            this.setBackHoldSec = 0;
            if (this.reverseHoldActive) {
              this.regulator = 0;
              this.reverseHoldActive = false;
              this.easySetBack = false;
            }
          }
        } else {
          if (throttleUpKey) {
            this.emergencyBrake = false;
            this.regulator = clamp(this.regulator + dt * 0.72, 0, 1);
          }
          if (throttleDownKey) {
            this.uiOverdrive = false;
            this.regulator = clamp(this.regulator - dt * 0.72, 0, 1);
          }
          if (k.has('KeyR')) this.reverser = clamp(this.reverser + dt * 0.75, -0.75, 0.75);
          if (k.has('KeyT')) this.reverser = clamp(this.reverser - dt * 0.75, -0.75, 0.75);
          if (k.has('KeyV')) this.damper = clamp(this.damper + dt * 0.6, 0, 1);
          if (k.has('KeyC')) this.damper = clamp(this.damper - dt * 0.6, 0, 1);
        }
        if (k.has('Space')) {
          this.uiOverdrive = false;
          this.brakeCmd = clamp(this.brakeCmd + dt * 1.15, 0, 1);
        }
        if (k.has('KeyB')) {
          this.emergencyBrake = false;
          this.brakeCmd = clamp(this.brakeCmd - dt * 1.15, 0, 1);
        }
      }
      keyWhistle = k.has('KeyH');
      keySanders = k.has('KeyX');
      keyOverdrive = shiftHeld && throttleUpKey;
    }

    // Gamepad API polling (control mutations skipped while keyLocked or paused)
    const gpState = this.pollGamepad(dt);

    // Combined pass so ui / keyboard / gamepad never fight or leave stuck toggles
    if (this.paused) {
      this.setWhistle(false);
      this.overdrive = false;
    } else {
      this.setWhistle(this.uiWhistleHeld || keyWhistle || gpState.whistle);
      this.sanders = this.uiSandersOn || keySanders || gpState.sanders;
      const atFull = this.mode === 'easy' ? this.easyLever >= 0.98 : this.regulator >= 0.98;
      this.overdrive = !this.emergencyBrake && atFull && (this.uiOverdrive || keyOverdrive || gpState.overdrive);
    }

    return {
      mode: this.mode,
      easyLever: this.easyLever,
      regulator: this.regulator,
      reverser: this.reverser,
      brakeCmd: this.brakeCmd,
      sanders: this.sanders,
      damper: this.damper,
      injector: this.injector,
      whistle: this.whistle,
      emergencyBrake: this.emergencyBrake,
      easySetBack: this.easySetBack,
      overdrive: this.overdrive,
      modernCore: this.modernCore,
      onboardingComplete: this.onboardingComplete,
      gamepadConnected: this.gamepadConnected,
      gamepadName: this.gamepadName,
    };
  }

  public uiWhistleHeld = false;
  public uiSandersOn = false;

  private pollGamepad(dt: number): { whistle: boolean; sanders: boolean; overdrive: boolean } {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads.find((p) => p && p.connected);
    if (!gp) {
      if (this.gamepadConnected) this.gamepadConnected = false;
      return { whistle: false, sanders: false, overdrive: false };
    }
    this.gamepadConnected = true;
    this.gamepadName = gp.id || 'Gamepad';

    // Always advance edge-triggered history so unlocking or switching modes never fires stale edges
    const edge = (idx: number): boolean => {
      const pressed = !!gp.buttons[idx]?.pressed;
      const was = !!this.prevGpButtons.get(idx);
      this.prevGpButtons.set(idx, pressed);
      return pressed && !was;
    };
    const edgeB = edge(1); // B (Injector toggle in Driver mode)
    const edgeX = edge(2); // X (Shovel coal)
    const edgeY = edge(3); // Y (Toggle Easy/Driver mode)

    if (this.isInputBlocked()) {
      return { whistle: false, sanders: false, overdrive: false };
    }

    const dz = (v: number) => (Math.abs(v) < 0.14 ? 0 : v);
    const ly = -dz(gp.axes[1] || 0); // Push stick up = accelerate
    const rt = gp.buttons[7]?.value || 0;
    const lt = gp.buttons[6]?.value || 0;

    if (this.mode === 'easy') {
      if (ly !== 0) {
        if (ly > 0) this.emergencyBrake = false;
        this.easyLever = clamp(this.easyLever + ly * dt * 1.1, -1, 1);
      }
      if (rt > 0.1) { this.emergencyBrake = false; this.easyLever = clamp(this.easyLever + rt * dt * 0.9, -1, 1); }
      if (lt > 0.1) { this.uiOverdrive = false; this.easyLever = clamp(this.easyLever - lt * dt * 1.2, -1, 1); }
    } else {
      if (ly !== 0) {
        if (ly > 0) this.emergencyBrake = false;
        this.regulator = clamp(this.regulator + ly * dt * 0.85, 0, 1);
      }
      if (rt > 0.1) { this.emergencyBrake = false; this.regulator = clamp(this.regulator + rt * dt * 0.85, 0, 1); }
      if (lt > 0.1) { this.uiOverdrive = false; this.brakeCmd = clamp(this.brakeCmd + lt * dt * 1.2, 0, 1); }
      if (gp.buttons[4]?.pressed) this.brakeCmd = clamp(this.brakeCmd - dt * 1.1, 0, 1); // LB release
      if (!this.modernCore) {
        if (gp.buttons[12]?.pressed) this.reverser = clamp(this.reverser + dt * 0.75, -0.75, 0.75); // D-pad Up
        if (gp.buttons[13]?.pressed) this.reverser = clamp(this.reverser - dt * 0.75, -0.75, 0.75); // D-pad Down
        if (gp.buttons[15]?.pressed) this.damper = clamp(this.damper + dt * 0.6, 0, 1); // D-pad Right
        if (gp.buttons[14]?.pressed) this.damper = clamp(this.damper - dt * 0.6, 0, 1); // D-pad Left
      }
      if (edgeB) this.injector = !this.injector;
    }

    if (edgeX) this.triggerShovelCoal();
    if (edgeY) {
      if (this.onModeCycle) this.onModeCycle();
      else this.toggleMode();
    }
    const wKey = this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp');
    const gpOverdrive = rt > 0.9 && (wKey || ly > 0.75);
    return {
      whistle: !!gp.buttons[0]?.pressed, // A
      sanders: !!gp.buttons[5]?.pressed, // RB
      overdrive: gpOverdrive,
    };
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (this.paused) return;
    const code = e.code;
    if (code === 'Space' && !this.isInputBlocked()) e.preventDefault();
    if (!e.repeat) {
      if (code === 'KeyF' && !this.isInputBlocked()) this.triggerShovelCoal();
      else if (code === 'KeyI' && !this.isInputBlocked()) this.injector = !this.injector;
      else if (code === 'KeyE' && !this.isInputBlocked() && e.shiftKey) {
        this.triggerEmergencyBrake(!this.emergencyBrake);
      }
    }
    this.heldKeys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private clearHeld = (): void => {
    this.heldKeys.clear();
    if (!this.uiWhistleHeld) this.whistle = false;
    if (!this.uiSandersOn) this.sanders = false;
    if (!this.uiOverdrive) this.overdrive = false;
    this.setBackHoldSec = 0;
    if (this.reverseHoldActive) {
      this.reverseHoldActive = false;
      this.easySetBack = false;
      this.regulator = 0;
    }
  };

  private handleGamepadConnected = (e: GamepadEvent): void => {
    this.gamepadConnected = true;
    this.gamepadName = e.gamepad.id || 'Gamepad';
  };

  private handleGamepadDisconnected = (): void => {
    this.gamepadConnected = false;
    this.gamepadName = '';
  };

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearHeld);
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
  }
}
