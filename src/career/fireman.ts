import type { SteamPhysics } from '../train/physics';
import type { TrainControls } from '../train/controls';
import type { SignalAspect } from '../world/operations';

export type FiremanMode = 'off' | 'advisory' | 'assisting';

export interface FiremanCallbacks {
  onSpeak(line: string): void;
  onShovel(): void;
}

export interface CutoffTipInput {
  proSteam: boolean;
  absSpeedMPH: number;
  effReverser: number;
  alreadySeen: boolean;
}

export function shouldShowCutoffTip(inp: CutoffTipInput): boolean {
  return inp.proSteam && !inp.alreadySeen && inp.absSpeedMPH > 18 && inp.effReverser > 0.52;
}

/**
 * Optional Opinionated AI Fireman ("Callum"):
 *  - Off / Advisory Voice / Assisting Fireman
 *  - Reacts to low water, falling PSI, wheelslip, rough braking, red signals & moments
 *  - In Assisting mode, actively tends coal, damper, and water injector
 *  - When proSteam is false (Modern Core), avoids manual cutoff/reverser advice
 */
export class CallumFireman {
  public mode: FiremanMode = 'advisory';
  private lastSpokeAt = new Map<string, number>();
  private globalCooldown = 0;
  private elapsed = 0;

  private say(tag: string, line: string, cooldownSec: number, cb: FiremanCallbacks): void {
    if (this.mode === 'off') return;
    const last = this.lastSpokeAt.get(tag) ?? -999;
    if (this.elapsed - last < cooldownSec || this.globalCooldown > 0) return;
    this.lastSpokeAt.set(tag, this.elapsed);
    this.globalCooldown = 4.2;
    cb.onSpeak(line);
  }

  public sayImmediate(line: string, cb: FiremanCallbacks): void {
    if (this.mode === 'off') return;
    this.globalCooldown = 3.2;
    cb.onSpeak(line);
  }

  public update(
    dt: number,
    phys: SteamPhysics,
    ctrl: TrainControls,
    gradePct: number,
    signalAspect: SignalAspect | null,
    signalDistM: number,
    cb: FiremanCallbacks,
    proSteam = true,
  ): void {
    this.elapsed += dt;
    this.globalCooldown = Math.max(0, this.globalCooldown - dt);
    if (this.mode === 'off') return;

    const st = phys.state;

    // Assisting mode actively tends firebox, damper & injector
    if (this.mode === 'assisting') {
      if (st.coalBed < 54 && st.timeSinceShovelSec >= 6.5) {
        cb.onShovel();
        this.say('assist_coal', "Stokin' up the grate, driver—good fire ahead of the bank.", 14, cb);
      }
      if (st.waterLevel < 52 && st.boilerPSI > 120) {
        ctrl.injector = true;
      } else if (st.waterLevel > 82 && ctrl.injector) {
        ctrl.injector = false;
      }
      if (st.boilerPSI < 158) ctrl.damper = 0.85;
      else if (st.boilerPSI > 190) ctrl.damper = 0.25;
    }

    // Opinionated real-time commentary!
    if (st.fusiblePlugBlown) {
      this.say('fusible_plug', "Fusible plug's gone! Steam's doused the fire—she's finished for this run, driver!", 25, cb);
    } else if (st.criticalWater) {
      this.say(
        'crit_water',
        proSteam
          ? "Mind the sight glass, man! Crown sheet's nearly bare—open the injector!"
          : "Mind the sight glass, man! Crown sheet's nearly bare—hit Water [I] now!",
        12,
        cb,
      );
    } else if (st.lowWaterWarn) {
      this.say(
        'low_water',
        proSteam
          ? "Water's dipping low—best crack the injector before the glen steepens."
          : "Crack the Injector [I]—sight glass is dipping!",
        18,
        cb,
      );
    } else if (st.slipActive) {
      this.say(
        'slip',
        proSteam
          ? "She's spinning her tyres! Ease the regulator or drop a pinch o' sand!"
          : "Ease the throttle or hold Sand [X]!",
        10,
        cb,
      );
    } else if (st.lowAirWarn) {
      this.say(
        'low_air',
        proSteam
          ? "Main reservoir's running low—stop fanning the brake and let the compressor catch up!"
          : "Main reservoir's running low—ease off the brake so the compressor catches up!",
        14,
        cb,
      );
    } else if (st.decelPeakMs2 > 1.35 && st.absSpeedMPH > 2) {
      this.say('jolt', "Easy on the air, driver—you'll have the Duchess wearing her tea!", 14, cb);
    } else if (signalAspect === 'red' && signalDistM < 220 && st.absSpeedMPH > 12) {
      this.say('red_sig', "Board's against us ahead! Check her speed, driver!", 10, cb);
    } else if (gradePct > 2.2 && st.boilerPSI < 148) {
      this.say(
        'low_psi',
        proSteam
          ? "Needle's slipping on the climb—more coal on the fire and notch back a touch!"
          : "Needle's slipping—give the grate a shovel [F] before the bank!",
        18,
        cb,
      );
    }
  }
}
