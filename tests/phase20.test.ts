import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/world/routeData';
import { SteamPhysics, type PhysicsInput } from '../src/train/physics';
import { TrainControls } from '../src/train/controls';
import { collectHorizonMarkers } from '../src/world/operationsLogic';
import {
  SPEED_ARC_MAX_DEG,
  SPEED_ARC_MIN_DEG,
  computeMobileHudLayout,
  computeSpeedArcAngles,
  shouldCruiseAutoFade,
} from '../src/ui/hudGauges';
import { PauseMenu } from '../src/ui/pauseMenu';
import { InputBinder } from '../src/app/inputBinder';
import { makeLevelSample } from '../scripts/sim';

const DT = 1 / 60;

function makeInput(overrides: Partial<PhysicsInput> = {}): PhysicsInput {
  return {
    mode: 'driver',
    easyLever: 0,
    regulator: 0,
    reverser: 0.55,
    brakeCmd: 0,
    sanders: false,
    damper: 0.55,
    injector: false,
    whistle: false,
    emergencyBrake: false,
    ...overrides,
  };
}

test('PhysicsInput.overdrive raises tractive push, exceeds 32 m/s on level track, burns 1.65x resources, and gates on >135 PSI', () => {
  const level = makeLevelSample();

  // Stock run (overdrive: false) stays <= 30.0 m/s
  const stock = new SteamPhysics(0);
  stock.resetForLevelStart(0);
  stock.state.speedMs = 28;
  for (let i = 0; i < 60 * 75; i++) {
    stock.state.boilerPSI = 185;
    stock.state.fireboxTempF = 920;
    stock.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: false }), level, 20_000);
  }
  assert.ok(stock.state.speedMs <= 30.0, `Expected stock <= 30.0 m/s, got ${stock.state.speedMs.toFixed(2)}`);
  assert.equal(stock.state.overdriveActive, false);

  // Overdrive run (overdrive: true, PSI > 135) exceeds 32 m/s on level track
  const red = new SteamPhysics(0);
  red.resetForLevelStart(0);
  red.state.speedMs = 28;
  for (let i = 0; i < 60 * 75; i++) {
    red.state.boilerPSI = 185;
    red.state.fireboxTempF = 920;
    red.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: true }), level, 20_000);
  }
  assert.equal(red.state.overdriveActive, true);
  assert.ok(red.state.speedMs > 32.0, `Expected overdrive > 32.0 m/s on level track, got ${red.state.speedMs.toFixed(2)}`);

  // Instant tractive push & fuel/water burn delta from identical initial state
  const pBase = new SteamPhysics(0);
  const pRed = new SteamPhysics(0);
  pBase.state.speedMs = 20;
  pRed.state.speedMs = 20;
  pBase.state.coalBed = 80;
  pRed.state.coalBed = 80;
  pBase.state.waterLevel = 80;
  pRed.state.waterLevel = 80;
  pBase.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: false }), level, 20_000);
  pRed.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: true }), level, 20_000);
  assert.ok(pRed.state.tractiveForceKN > pBase.state.tractiveForceKN * 1.15, 'Expected +18% overdrive tractive effort');
  assert.ok(80 - pRed.state.coalBed > (80 - pBase.state.coalBed) * 1.5, 'Expected 1.65x coal burn under overdrive');
  assert.ok(80 - pRed.state.waterLevel > (80 - pBase.state.waterLevel) * 1.5, 'Expected 1.65x water burn under overdrive');

  // Gate off cleanly when boilerPSI <= 135
  const lowPsi = new SteamPhysics(0);
  lowPsi.state.boilerPSI = 132;
  lowPsi.state.speedMs = 20;
  lowPsi.step(DT, makeInput({ regulator: 1.0, reverser: 0.4, overdrive: true }), level, 20_000);
  assert.equal(lowPsi.state.overdriveActive, false, 'Overdrive must deactivate when boilerPSI <= 135');
});

test('Modern Core automates cutoff/damper while keeping real wheelslip, finite coal/water, Set Back cap, and Shift+W Redline', () => {
  const dampSteep = { ...makeLevelSample(), biome: 'loch_shore' as const, grade: 0.02 };

  // Easy Mode gentle start prevents slip on mist/damp rail vs Modern Core triggers honest wheelslip
  const easy = new SteamPhysics(1640);
  const core = new SteamPhysics(1640);
  for (let i = 0; i < 30; i++) {
    easy.step(DT, makeInput({ mode: 'easy', easyLever: 1.0 }), dampSteep, 20_000, 0.2, 0);
    core.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 1.0 }), dampSteep, 20_000, 0.2, 0);
  }
  assert.equal(easy.state.slipActive, false, 'Easy Mode gentle start must remain unchanged');
  assert.equal(core.state.slipActive, true, 'Modern Core must keep genuine wheelslip active');

  // Auto cutoff notches back with speed; auto damper opens on low PSI and trims near safety PSI
  const cruise = new SteamPhysics(0);
  cruise.state.speedMs = 0;
  cruise.state.boilerPSI = 155;
  cruise.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 0.5, reverser: 0.1, damper: 0.1 }), makeLevelSample(), 20_000);
  const lowSpeedCut = cruise.state.effReverser;
  assert.ok(cruise.state.effDamper >= 0.8, `Expected auto-damper open at 155 PSI, got ${cruise.state.effDamper}`);

  cruise.state.speedMs = 20;
  cruise.state.boilerPSI = 192;
  cruise.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 0.5, reverser: 0.75, damper: 1.0 }), makeLevelSample(), 20_000);
  assert.ok(cruise.state.effReverser < lowSpeedCut - 0.25, 'Expected auto-cutoff to notch back at speed');
  assert.ok(cruise.state.effDamper <= 0.3, `Expected auto-damper trimmed at 192 PSI, got ${cruise.state.effDamper}`);

  // Coal & water remain finite (never auto-refilled like Easy Mode)
  const drain = new SteamPhysics(0);
  drain.state.coalBed = 20;
  drain.state.waterLevel = 20;
  for (let i = 0; i < 60; i++) {
    drain.step(DT, makeInput({ mode: 'driver', modernCore: true, regulator: 0.6 }), makeLevelSample(), 20_000);
  }
  assert.ok(drain.state.coalBed < 20, 'Modern Core must not auto-refill coal');
  assert.ok(drain.state.waterLevel < 20, 'Modern Core must not auto-enable injector');

  // Set Back reverse caps speed <= 10 MPH
  const rev = new SteamPhysics(1640);
  for (let i = 0; i < 60 * 18; i++) {
    rev.step(DT, makeInput({ mode: 'driver', modernCore: true, easySetBack: true, regulator: 1.0 }), makeLevelSample(), 20_000);
  }
  assert.ok(rev.state.speedMs < -2, 'Modern Core Set Back must reverse');
  assert.ok(rev.state.absSpeedMPH <= 10.05, `Modern Core Set Back must cap <= 10 MPH, got ${rev.state.absSpeedMPH.toFixed(2)}`);

  // TrainControls stationary S hold -> Set Back, and Shift+W -> Redline Overdrive
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevInput = (globalThis as Record<string, unknown>).HTMLInputElement;
  const prevSelect = (globalThis as Record<string, unknown>).HTMLSelectElement;
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  (globalThis as Record<string, unknown>).window = {
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      let s = listeners.get(type);
      if (!s) { s = new Set(); listeners.set(type, s); }
      s.add(fn);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => { listeners.get(type)?.delete(fn); },
  };
  (globalThis as Record<string, unknown>).HTMLInputElement = class {};
  (globalThis as Record<string, unknown>).HTMLSelectElement = class {};
  const dispatch = (type: string, ev: unknown) => { for (const fn of listeners.get(type) ?? []) fn(ev); };

  let controls: TrainControls | null = null;
  try {
    controls = new TrainControls({ onShovelCoal: () => {} });
    controls.setMode('driver');
    controls.modernCore = true;
    controls.regulator = 0;
    controls.brakeCmd = 0;

    dispatch('keydown', { code: 'KeyS', repeat: false, shiftKey: false, target: null, preventDefault: () => {} });
    let snap = controls.update(0.2, 0);
    assert.equal(snap.easySetBack, false, 'Short tap of S must not enter Set Back yet');
    snap = controls.update(0.25, 0);
    assert.equal(snap.easySetBack, true, 'Holding S >= 0.35 s while stopped must enter Set Back');
    snap = controls.update(0.2, 1.5);
    assert.ok(snap.regulator > 0.05, 'Holding S in Set Back should apply backing throttle');
    dispatch('keyup', { code: 'KeyS' });
    snap = controls.update(0.05, 1.5);
    assert.equal(snap.easySetBack, false, 'Releasing S must exit hold Set Back');
    assert.equal(snap.regulator, 0);

    controls.regulator = 1.0;
    dispatch('keydown', { code: 'ShiftLeft', repeat: false, shiftKey: true, target: null, preventDefault: () => {} });
    dispatch('keydown', { code: 'KeyW', repeat: false, shiftKey: true, target: null, preventDefault: () => {} });
    snap = controls.update(0.05, 50);
    assert.equal(snap.overdrive, true, 'Shift+W at full throttle must engage Redline Overdrive');
    dispatch('keyup', { code: 'ShiftLeft' });
    dispatch('keyup', { code: 'KeyW' });
  } finally {
    controls?.dispose();
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
    if (prevInput === undefined) delete (globalThis as Record<string, unknown>).HTMLInputElement;
    else (globalThis as Record<string, unknown>).HTMLInputElement = prevInput;
    if (prevSelect === undefined) delete (globalThis as Record<string, unknown>).HTMLSelectElement;
    else (globalThis as Record<string, unknown>).HTMLSelectElement = prevSelect;
  }
});

test('Pure HUD helpers: Speed Arc angles, cruise auto-fade, mobile touch layout, and Horizon markers', () => {
  const safe = computeSpeedArcAngles(30, 35, 85);
  assert.ok(safe.speedDeg > SPEED_ARC_MIN_DEG && safe.speedDeg < safe.limitDeg);
  assert.equal(safe.dangerStartDeg, safe.limitDeg);
  assert.equal(safe.dangerEndDeg, SPEED_ARC_MAX_DEG);
  assert.equal(safe.overspeeding, false);

  const over = computeSpeedArcAngles(41, 35, 85);
  assert.equal(over.overspeeding, true);
  assert.ok(over.speedDeg > over.limitDeg);

  // Cruise auto-fade contract
  assert.equal(shouldCruiseAutoFade({
    absSpeedMPH: 25, idleSec: 4.0, isPaused: false, pointerOverChrome: false,
    hasActiveWarning: false, hasActiveApproachOrPrompt: false,
  }), true);
  assert.equal(shouldCruiseAutoFade({
    absSpeedMPH: 7.5, idleSec: 5.0, isPaused: false, pointerOverChrome: false,
    hasActiveWarning: false, hasActiveApproachOrPrompt: false,
  }), false);
  assert.equal(shouldCruiseAutoFade({
    absSpeedMPH: 30, idleSec: 3.0, isPaused: false, pointerOverChrome: false,
    hasActiveWarning: false, hasActiveApproachOrPrompt: false,
  }), false);
  assert.equal(shouldCruiseAutoFade({
    absSpeedMPH: 30, idleSec: 6.0, isPaused: false, pointerOverChrome: true,
    hasActiveWarning: false, hasActiveApproachOrPrompt: false,
  }), false);
  assert.equal(shouldCruiseAutoFade({
    absSpeedMPH: 30, idleSec: 6.0, isPaused: false, pointerOverChrome: false,
    hasActiveWarning: true, hasActiveApproachOrPrompt: false,
  }), false);
  assert.equal(shouldCruiseAutoFade({
    absSpeedMPH: 30, idleSec: 6.0, isPaused: false, pointerOverChrome: false,
    hasActiveWarning: false, hasActiveApproachOrPrompt: true,
  }), false);
  assert.equal(shouldCruiseAutoFade({
    absSpeedMPH: 30, idleSec: 6.0, isPaused: true, pointerOverChrome: false,
    hasActiveWarning: false, hasActiveApproachOrPrompt: false,
  }), false);

  // Mobile portrait touch target layout invariants (390x844)
  const mob = computeMobileHudLayout(390, 844);
  assert.ok(mob.paddleW >= 44, `Touch paddle width must be >= 44 px, got ${mob.paddleW}`);
  assert.ok(mob.actionBtnH >= 44, `Touch action button height must be >= 44 px, got ${mob.actionBtnH}`);
  assert.equal(mob.speedArcSize, 112);
  assert.equal(mob.overlapsHorizontally, false, `Expected zero horizontal overlap on 390x844, gap=${mob.centerGapPx}`);

  // Horizon marker collection (speed drop ▼35 + viaduct + signal + stop)
  const route = buildRoute();
  const markers = collectHorizonMarkers({
    s: route.viaducts[0].sStart - 400,
    totalLength: route.totalLength,
    speedZones: [{ sStart: route.viaducts[0].sStart - 160, sEnd: route.viaducts[0].sEnd + 80, limitMPH: 35 }],
    defaultLimitMPH: 55,
    speedBonusMPH: 0,
    viaducts: route.viaducts,
    tunnelStartS: route.tunnel.sStart,
    upcomingSignal: { distanceM: 220, aspect: 'yellow' },
    signedDistToStationM: 900,
  });
  assert.ok(markers.some((m) => m.kind === 'speed_drop' && m.label === '▼35'), 'Expected ▼35 speed drop marker');
  assert.ok(markers.some((m) => m.kind === 'viaduct'), 'Expected viaduct marker');
  assert.ok(markers.some((m) => m.kind === 'signal' && m.aspect === 'yellow'), 'Expected yellow signal marker');
  assert.ok(markers.some((m) => m.kind === 'stop'), 'Expected STOP marker');
});

test('PauseMenu open/close/toggle idempotency, pause sync, callbacks, and clean dispose()', () => {
  class MockClassList {
    private set = new Set<string>();
    add(c: string): void { this.set.add(c); }
    remove(c: string): void { this.set.delete(c); }
    contains(c: string): boolean { return this.set.has(c); }
    toggle(c: string, force?: boolean): boolean {
      const next = force === undefined ? !this.set.has(c) : force;
      if (next) this.set.add(c);
      else this.set.delete(c);
      return next;
    }
  }
  class MockEl {
    public id = '';
    public innerHTML = '';
    public textContent = '';
    public classList = new MockClassList();
    public children: MockEl[] = [];
    public removed = false;
    public listeners = new Map<string, Array<(e: { target: unknown }) => void>>();
    set className(v: string) {
      this.classList = new MockClassList();
      for (const tok of v.split(/\s+/).filter(Boolean)) this.classList.add(tok);
    }
    appendChild(child: MockEl): void { this.children.push(child); }
    remove(): void { this.removed = true; }
    addEventListener(type: string, fn: (e: { target: unknown }) => void): void {
      const arr = this.listeners.get(type) ?? [];
      arr.push(fn);
      this.listeners.set(type, arr);
    }
    click(): void {
      for (const fn of this.listeners.get('click') ?? []) fn({ target: this });
    }
    public queryMap = new Map<string, MockEl>();
    querySelector(sel: string): MockEl | null {
      if (!this.queryMap.has(sel)) {
        const el = new MockEl();
        this.queryMap.set(sel, el);
      }
      return this.queryMap.get(sel)!;
    }
  }

  const prevDoc = (globalThis as Record<string, unknown>).document;
  const created: MockEl[] = [];
  (globalThis as Record<string, unknown>).document = {
    createElement: () => {
      const el = new MockEl();
      created.push(el);
      return el;
    },
  };

  try {
    const container = new MockEl();
    const pauseEvents: boolean[] = [];
    const actions: string[] = [];
    const pm = new PauseMenu(container as unknown as HTMLElement, {
      onResume: () => actions.push('resume'),
      onRestart: () => actions.push('restart'),
      onOpenLogbook: () => actions.push('logbook'),
      onOpenDepot: () => actions.push('depot'),
      onOpenMap: () => actions.push('map'),
      onOpenPhoto: () => actions.push('photo'),
      onOpenSettings: () => actions.push('settings'),
      onTogglePause: (paused) => pauseEvents.push(paused),
    });

    const root = created[0];
    assert.equal(pm.isOpen, false);
    assert.equal(root.classList.contains('hidden'), true);

    pm.setContext({ legTitle: 'The Glenmore Stopper', pounds: 250, proSteam: true });
    assert.match(root.querySelector('#pm-subtitle')!.textContent, /The Glenmore Stopper • £250 • Pro Steam/);
    assert.equal(root.querySelector('#pm-mode-badge')!.textContent, 'Pro Steam');

    pm.setOpen(false); // idempotent no-op
    assert.deepEqual(pauseEvents, []);

    pm.toggle();
    assert.equal(pm.isOpen, true);
    assert.equal(root.classList.contains('hidden'), false);
    assert.deepEqual(pauseEvents, [true]);

    pm.setOpen(true); // idempotent no-op
    assert.deepEqual(pauseEvents, [true]);

    root.querySelector('#pm-depot')!.click();
    assert.deepEqual(actions, ['depot']);
    assert.equal(pm.isOpen, false);
    assert.deepEqual(pauseEvents, [true, false]);

    pm.setOpen(true);
    root.querySelector('#pm-restart')!.click();
    assert.deepEqual(actions, ['depot', 'restart']);
    assert.equal(pm.isOpen, false);

    pm.setOpen(true);
    pm.dispose();
    assert.equal(pm.isOpen, false);
    assert.equal(root.removed, true);
  } finally {
    if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
    else (globalThis as Record<string, unknown>).document = prevDoc;
  }
});

test('InputBinder Escape closes modals even from focused input, ignores repeat, and cleans up', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevInput = (globalThis as Record<string, unknown>).HTMLInputElement;
  const prevSelect = (globalThis as Record<string, unknown>).HTMLSelectElement;
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  (globalThis as Record<string, unknown>).window = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      let s = listeners.get(type);
      if (!s) { s = new Set(); listeners.set(type, s); }
      s.add(fn);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => { listeners.get(type)?.delete(fn); },
  };
  class MockInput {}
  (globalThis as Record<string, unknown>).HTMLInputElement = MockInput;
  (globalThis as Record<string, unknown>).HTMLSelectElement = class {};
  const dispatch = (type: string, ev: unknown) => { for (const fn of [...(listeners.get(type) ?? [])]) fn(ev); };

  const noop = () => {};
  const mockCanvas = { addEventListener: noop, removeEventListener: noop };
  let closeCalls = 0;
  let prevented = 0;
  const binder = new InputBinder({
    canvas: mockCanvas as unknown as HTMLCanvasElement,
    camera: {} as never,
    renderer: {} as never,
    cameraRig: { mode: 'cab', heldDroneKeys: new Set<string>(), toggleCabLeanOut: () => false } as never,
    hitTestCab: () => null,
    applyCabDrag: noop,
    getPhysicsState: () => ({} as never),
    onUnlockAudio: noop,
    onSetCameraMode: noop,
    onTogglePhoto: noop,
    onToggleLogbook: noop,
    onToggleDepot: noop,
    onToggleMap: noop,
    onCloseModals: () => { closeCalls += 1; },
    onCabQuickTap: noop,
    onCabWhistleRelease: noop,
    onHoverTip: noop,
  });

  try {
    dispatch('keydown', { code: 'Escape', key: 'Escape', repeat: false, target: null, preventDefault: () => { prevented += 1; } });
    assert.equal(closeCalls, 1);
    assert.equal(prevented, 1);

    // Repeat suppressed
    dispatch('keydown', { code: 'Escape', key: 'Escape', repeat: true, target: null, preventDefault: () => { prevented += 1; } });
    assert.equal(closeCalls, 1);
    assert.equal(prevented, 1);

    // Still fires when a slider/checkbox input has focus
    dispatch('keydown', { code: 'Escape', key: 'Escape', repeat: false, target: new MockInput(), preventDefault: () => { prevented += 1; } });
    assert.equal(closeCalls, 2);
    assert.equal(prevented, 2);

    // Works via key fallback
    dispatch('keydown', { code: '', key: 'Escape', repeat: false, target: null, preventDefault: () => { prevented += 1; } });
    assert.equal(closeCalls, 3);
    assert.equal(prevented, 3);
  } finally {
    binder.dispose();
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
    if (prevInput === undefined) delete (globalThis as Record<string, unknown>).HTMLInputElement;
    else (globalThis as Record<string, unknown>).HTMLInputElement = prevInput;
    if (prevSelect === undefined) delete (globalThis as Record<string, unknown>).HTMLSelectElement;
    else (globalThis as Record<string, unknown>).HTMLSelectElement = prevSelect;
  }
});

