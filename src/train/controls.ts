import { clamp } from '../world/noise';
import { removeStorageKey } from '../core/storage';
import type { PhysicsInput } from './physics';

export type ControlScheme = 'modern' | 'pro';

export interface ControlsSnapshot extends PhysicsInput {
  controlScheme: ControlScheme;
  onboardingComplete: boolean;
  gamepadConnected: boolean;
  gamepadName: string;
}

const LEGACY_MODE_STORAGE_KEY = 'highland_steam_1936_mode_v1';

/**
 * First-class input controller supporting:
 *  - Modern 5-Control Core ('modern'): Throttle (+Redline Overdrive), Air Brake, Coal, Sand, Whistle, Water Injector
 *  - Pro Steam ('pro'): unlocks manual Reverser/Cutoff (R/T) and Damper (C/V)
 *  - Keyboard, Mouse, Multi-Touch (via individual pointerId in HUD), and Gamepad API
 */
export class TrainControls {
  public controlScheme: ControlScheme = 'modern';
  public regulator = 0;      // 0 .. 1
  public reverser = 0.6;     // -0.75 .. +0.75
  public brakeCmd = 0;       // 0 .. 1
  public sanders = false;
  public damper = 0.55;      // 0 .. 1
  public injector = false;
  public whistle = false;
  public emergencyBrake = false;
  public setBack = false;
  public overdrive = false;
  public uiOverdrive = false;
  public uiWhistleHeld = false;
  public uiSandersOn = false;
  public onboardingComplete = false;
  public gamepadConnected = false;
  public gamepadName = '';

  private heldKeys = new Set<string>();
  private keyLocked = false;
  private paused = false;
  private setBackHoldSec = 0;
  private reverseHoldActive = false;
  private onShovelCoal: () => void;
  private onSchemeChange?: (scheme: ControlScheme) => void;
  private onSchemeCycle?: () => void;
  private onWhistleStart?: () => void;
  private prevGpButtons = new Map<number, boolean>();

  constructor(opts: {
    onShovelCoal: () => void;
    onSchemeChange?: (scheme: ControlScheme) => void;
    onSchemeCycle?: () => void;
    onWhistleStart?: () => void;
  }) {
    this.onShovelCoal = opts.onShovelCoal;
    this.onSchemeChange = opts.onSchemeChange;
    this.onSchemeCycle = opts.onSchemeCycle;
    this.onWhistleStart = opts.onWhistleStart;

    // Purge orphaned pre-Phase-20 mode key (access_v1.proSteam is now the single source of truth)
    removeStorageKey(LEGACY_MODE_STORAGE_KEY);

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
        this.setBack = false;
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
        this.setBack = false;
        this.regulator = 0;
      }
    }
  }

  public setControlScheme(scheme: ControlScheme, silent = false): void {
    if (this.controlScheme === scheme) return;
    if (scheme === 'pro' && this.reverser < 0.1 && this.reverser > -0.1) {
      this.reverser = 0.6;
    }
    this.controlScheme = scheme;
    this.setBack = false;
    this.overdrive = false;
    this.uiOverdrive = false;
    this.setBackHoldSec = 0;
    this.reverseHoldActive = false;
    if (!silent) this.onSchemeChange?.(scheme);
  }

  public toggleControlScheme(): void {
    this.setControlScheme(this.controlScheme === 'modern' ? 'pro' : 'modern');
  }

  public resetForStart(full = false): void {
    this.regulator = 0;
    this.brakeCmd = 0;
    this.setBack = false;
    this.emergencyBrake = false;
    this.uiOverdrive = false;
    this.overdrive = false;
    this.setBackHoldSec = 0;
    this.reverseHoldActive = false;
    if (full) {
      this.reverser = 0.6;
      this.damper = 0.55;
      this.injector = false;
      this.uiSandersOn = false;
      this.sanders = false;
    }
  }

  public triggerShovelCoal(): void {
    this.onShovelCoal();
  }

  public triggerEmergencyBrake(active: boolean): void {
    this.emergencyBrake = active;
    if (active) {
      this.regulator = 0;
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

    if (!this.isInputBlocked()) {
      const k = this.heldKeys;
      const throttleUpKey = k.has('KeyW') || k.has('ArrowUp');
      const throttleDownKey = k.has('KeyS') || k.has('ArrowDown');
      const shiftHeld = k.has('ShiftLeft') || k.has('ShiftRight');

      if (this.controlScheme === 'modern') {
        if (throttleUpKey) {
          if (this.reverseHoldActive) {
            this.reverseHoldActive = false;
            this.setBack = false;
            this.regulator = 0;
          }
          this.setBackHoldSec = 0;
          this.emergencyBrake = false;
          this.regulator = clamp(this.regulator + dt * 0.72, 0, 1);
        } else if (throttleDownKey) {
          this.uiOverdrive = false;
          if (this.reverseHoldActive) {
            this.setBack = true;
            this.regulator = clamp(this.regulator + dt * 0.62, 0, 0.55);
          } else if (this.regulator <= 0.01 && absSpeedMPH < 0.85 && this.brakeCmd < 0.1 && !this.setBack) {
            this.setBackHoldSec += dt;
            if (this.setBackHoldSec >= 0.35) {
              this.reverseHoldActive = true;
              this.setBack = true;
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
            this.setBack = false;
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
      keyWhistle = k.has('KeyH');
      keySanders = k.has('KeyX');
      keyOverdrive = shiftHeld && throttleUpKey;
    }

    const gpState = this.pollGamepad(dt);

    if (this.paused) {
      this.setWhistle(false);
      this.overdrive = false;
    } else {
      this.setWhistle(this.uiWhistleHeld || keyWhistle || gpState.whistle);
      this.sanders = this.uiSandersOn || keySanders || gpState.sanders;
      this.overdrive = !this.emergencyBrake && this.regulator >= 0.98 && (this.uiOverdrive || keyOverdrive || gpState.overdrive);
    }

    return {
      controlScheme: this.controlScheme,
      mode: 'driver',
      modernCore: this.controlScheme === 'modern',
      regulator: this.regulator,
      reverser: this.reverser,
      brakeCmd: this.brakeCmd,
      sanders: this.sanders,
      damper: this.damper,
      injector: this.injector,
      whistle: this.whistle,
      emergencyBrake: this.emergencyBrake,
      setBack: this.setBack,
      overdrive: this.overdrive,
      onboardingComplete: this.onboardingComplete,
      gamepadConnected: this.gamepadConnected,
      gamepadName: this.gamepadName,
    };
  }

  private pollGamepad(dt: number): { whistle: boolean; sanders: boolean; overdrive: boolean } {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads.find((p) => p && p.connected);
    if (!gp) {
      if (this.gamepadConnected) this.gamepadConnected = false;
      return { whistle: false, sanders: false, overdrive: false };
    }
    this.gamepadConnected = true;
    this.gamepadName = gp.id || 'Gamepad';

    // Always advance edge-triggered history so unlocking or switching schemes never fires stale edges
    const edge = (idx: number): boolean => {
      const pressed = !!gp.buttons[idx]?.pressed;
      const was = !!this.prevGpButtons.get(idx);
      this.prevGpButtons.set(idx, pressed);
      return pressed && !was;
    };
    const edgeB = edge(1); // B: Water Injector toggle
    const edgeX = edge(2); // X: Shovel coal
    const edgeY = edge(3); // Y: Cycle Modern -> Pro + Callum -> Pro Manual

    if (this.isInputBlocked()) {
      return { whistle: false, sanders: false, overdrive: false };
    }

    const dz = (v: number) => (Math.abs(v) < 0.14 ? 0 : v);
    const ly = -dz(gp.axes[1] || 0);
    const rt = gp.buttons[7]?.value || 0;
    const lt = gp.buttons[6]?.value || 0;

    if (ly !== 0) {
      if (ly > 0) this.emergencyBrake = false;
      this.regulator = clamp(this.regulator + ly * dt * 0.85, 0, 1);
    }
    if (rt > 0.1) { this.emergencyBrake = false; this.regulator = clamp(this.regulator + rt * dt * 0.85, 0, 1); }
    if (lt > 0.1) { this.uiOverdrive = false; this.brakeCmd = clamp(this.brakeCmd + lt * dt * 1.2, 0, 1); }
    if (gp.buttons[4]?.pressed) this.brakeCmd = clamp(this.brakeCmd - dt * 1.1, 0, 1); // LB release
    if (this.controlScheme === 'pro') {
      if (gp.buttons[12]?.pressed) this.reverser = clamp(this.reverser + dt * 0.75, -0.75, 0.75); // D-pad Up
      if (gp.buttons[13]?.pressed) this.reverser = clamp(this.reverser - dt * 0.75, -0.75, 0.75); // D-pad Down
      if (gp.buttons[15]?.pressed) this.damper = clamp(this.damper + dt * 0.6, 0, 1); // D-pad Right
      if (gp.buttons[14]?.pressed) this.damper = clamp(this.damper - dt * 0.6, 0, 1); // D-pad Left
    }
    if (edgeB) this.injector = !this.injector;
    if (edgeX) this.triggerShovelCoal();
    if (edgeY) {
      if (this.onSchemeCycle) this.onSchemeCycle();
      else this.toggleControlScheme();
    }

    const wKey = this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp');
    return {
      whistle: !!gp.buttons[0]?.pressed, // A
      sanders: !!gp.buttons[5]?.pressed, // RB
      overdrive: rt > 0.9 && (wKey || ly > 0.75),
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
      this.setBack = false;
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
