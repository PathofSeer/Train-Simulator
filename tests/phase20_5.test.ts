import test from 'node:test';
import assert from 'node:assert/strict';
import { selectPrimaryHudAlert, type PrimaryAlertInput } from '../src/ui/hudGauges';
import { CallumFireman, shouldShowCutoffTip } from '../src/career/fireman';
import { SteamPhysics } from '../src/train/physics';
import { TrainControls } from '../src/train/controls';

function makeAlertInput(overrides: Partial<PrimaryAlertInput> = {}): PrimaryAlertInput {
  return {
    fusiblePlugBlown: false,
    inScriptedLevel: true,
    dryCrownSec: 0,
    slipActive: false,
    sandersOn: false,
    criticalWater: false,
    waterGlassPct: 75,
    lowWaterWarn: false,
    lowAirWarn: false,
    activePromptText: null,
    mailApproachText: null,
    onboardingText: null,
    ...overrides,
  };
}

test('selectPrimaryHudAlert returns at most one pill with strict critical priority order', () => {
  assert.equal(selectPrimaryHudAlert(makeAlertInput()), null);

  // Onboarding < Mail < Prompt < Low Air < Low Water < Crit Water < Wheelslip < Dry Crown < Fusible Plug
  const onboarding = selectPrimaryHudAlert(makeAlertInput({ onboardingText: 'Depart' }));
  assert.equal(onboarding?.id, 'onboarding');
  assert.equal(onboarding?.isCritical, false);

  const mail = selectPrimaryHudAlert(makeAlertInput({
    onboardingText: 'Depart',
    mailApproachText: 'Mail Exchange',
  }));
  assert.equal(mail?.id, 'mail');
  assert.equal(mail?.isCritical, false);

  const prompt = selectPrimaryHudAlert(makeAlertInput({
    onboardingText: 'Depart',
    mailApproachText: 'Mail Exchange',
    activePromptText: 'Watch viaduct limit',
  }));
  assert.equal(prompt?.id, 'prompt');
  assert.equal(prompt?.isCritical, false);

  const lowAir = selectPrimaryHudAlert(makeAlertInput({
    lowAirWarn: true,
    activePromptText: 'Watch viaduct limit',
  }));
  assert.equal(lowAir?.id, 'low_air');
  assert.equal(lowAir?.isCritical, true);

  const lowWater = selectPrimaryHudAlert(makeAlertInput({
    lowWaterWarn: true,
    lowAirWarn: true,
  }));
  assert.equal(lowWater?.id, 'low_water');
  assert.equal(lowWater?.isCritical, true);

  const critWater = selectPrimaryHudAlert(makeAlertInput({
    criticalWater: true,
    waterGlassPct: 8,
    lowWaterWarn: true,
    lowAirWarn: true,
  }));
  assert.equal(critWater?.id, 'crit_water');
  assert.equal(critWater?.kind, 'bad');

  const slip = selectPrimaryHudAlert(makeAlertInput({
    slipActive: true,
    sandersOn: false,
    criticalWater: true,
    waterGlassPct: 6,
    lowAirWarn: true,
  }));
  assert.equal(slip?.id, 'wheelslip');
  assert.match(slip?.text ?? '', /\[X\]/);

  const slipSanding = selectPrimaryHudAlert(makeAlertInput({
    slipActive: true,
    sandersOn: true,
  }));
  assert.match(slipSanding?.text ?? '', /SANDING RAILS/);

  const dryCrown = selectPrimaryHudAlert(makeAlertInput({
    dryCrownSec: 0.4,
    slipActive: true,
    criticalWater: true,
  }));
  assert.equal(dryCrown?.id, 'dry_crown');
  assert.equal(dryCrown?.kind, 'bad');

  const plugLevel = selectPrimaryHudAlert(makeAlertInput({
    fusiblePlugBlown: true,
    dryCrownSec: 8,
    slipActive: true,
  }));
  assert.equal(plugLevel?.id, 'fusible_plug');
  assert.equal(plugLevel?.kind, 'bad');
  assert.ok(!/Tap Repair/.test(plugLevel?.text ?? ''));

  const plugFree = selectPrimaryHudAlert(makeAlertInput({
    fusiblePlugBlown: true,
    inScriptedLevel: false,
  }));
  assert.equal(plugFree?.id, 'fusible_plug');
  assert.match(plugFree?.text ?? '', /Tap Repair/);
});

test('CallumFireman avoids cutoff/reverser language when proSteam is false while warning on slip, water, air, and red signals', () => {
  const mkCtrl = () => ({ injector: false, damper: 0.5 } as unknown as TrainControls);
  const runLine = (setup: (p: SteamPhysics) => void, gradePct: number, sig: 'red' | null, sigDistM: number, proSteam: boolean): string[] => {
    const c = new CallumFireman();
    c.mode = 'advisory';
    const p = new SteamPhysics(0);
    setup(p);
    const spoken: string[] = [];
    c.update(0.1, p, mkCtrl(), gradePct, sig, sigDistM, {
      onSpeak: (t) => spoken.push(t),
      onShovel: () => {},
    }, proSteam);
    return spoken;
  };

  // Steep climb low PSI in Modern Core must NOT emit cutoff/reverser/notch back advice
  const climbModern = runLine((p) => { p.state.boilerPSI = 140; }, 2.6, null, 9999, false);
  assert.equal(climbModern.length, 1);
  assert.ok(!/notch back|cutoff|reverser/i.test(climbModern[0]));
  assert.match(climbModern[0], /\[F\]/);

  // Pro Steam keeps authentic manual climb callout
  const climbPro = runLine((p) => { p.state.boilerPSI = 140; }, 2.6, null, 9999, true);
  assert.equal(climbPro.length, 1);
  assert.match(climbPro[0], /notch back/i);

  // Wheelslip, low water, low air, and red signals remain active in Modern Core
  const slip = runLine((p) => { p.state.slipActive = true; }, 0, null, 9999, false);
  assert.equal(slip.length, 1);
  assert.match(slip[0], /\[X\]/);
  assert.ok(!/notch back|cutoff|reverser/i.test(slip[0]));

  const water = runLine((p) => { p.state.lowWaterWarn = true; }, 0, null, 9999, false);
  assert.equal(water.length, 1);
  assert.match(water[0], /\[I\]/);

  const air = runLine((p) => { p.state.lowAirWarn = true; }, 0, null, 9999, false);
  assert.equal(air.length, 1);
  assert.match(air[0], /reservoir/i);

  const redSig = runLine((p) => { p.state.absSpeedMPH = 24; }, 0, 'red', 140, false);
  assert.equal(redSig.length, 1);
  assert.match(redSig[0], /Board's against us/i);
});

test('shouldShowCutoffTip gates strictly on proSteam, unseen status, speed, and reverser', () => {
  assert.equal(shouldShowCutoffTip({ proSteam: false, absSpeedMPH: 30, effReverser: 0.65, alreadySeen: false }), false);
  assert.equal(shouldShowCutoffTip({ proSteam: true, absSpeedMPH: 30, effReverser: 0.65, alreadySeen: true }), false);
  assert.equal(shouldShowCutoffTip({ proSteam: true, absSpeedMPH: 15, effReverser: 0.65, alreadySeen: false }), false);
  assert.equal(shouldShowCutoffTip({ proSteam: true, absSpeedMPH: 30, effReverser: 0.40, alreadySeen: false }), false);
  assert.equal(shouldShowCutoffTip({ proSteam: true, absSpeedMPH: 28, effReverser: 0.62, alreadySeen: false }), true);
});
