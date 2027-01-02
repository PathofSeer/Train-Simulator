import type * as THREE from 'three';
import { CallumFireman, shouldShowCutoffTip } from '../career/fireman';
import { HighlandMoments, type MomentId, type MomentsCallbacks } from '../career/moments';
import type { CareerRunDef, LocoSpec, UpgradeLevels } from '../career/runs';
import type { EventBus, GameEvents } from '../core/events';
import type { Disposable } from '../core/lifecycle';
import { formatMMSS } from '../core/time';
import type { CameraMode } from '../core/types';
import { getFullLevelById, getNextFullLevel } from '../game/levels/index';
import type { LevelDef, LevelScoreBreakdown } from '../game/levelTypes';
import type { ControlsSnapshot } from '../train/controls';
import type { TrainController } from '../train/trainController';
import { wrapMod } from '../world/noise';
import { RailwayOperations, type OperationsTelemetry, type SignalAspect } from '../world/operations';
import { collectHorizonMarkers, type HorizonMarker } from '../world/operationsLogic';
import type { RouteSample } from '../world/routeData';
import type { SeasonId, TimeOfDayPreset } from '../world/atmosphere';
import type { WeatherPreset } from '../world/weather';
import type { WorldManager } from '../world/worldManager';
import type { CameraRig } from './cameraRig';
import type { GameSession } from './session';

export interface RunDirectorOptions {
  bus: EventBus<GameEvents>;
  world: WorldManager;
  train: TrainController;
  session: GameSession;
  cameraRig: CameraRig;
  scene: THREE.Scene;
  getProSteam(): boolean;
  onShowFiremanLine(line: string): void;
  onShowSoundCaption(text: string): void;
  onTriggerSoundCaption(key: string, text: string, cooldownSec: number): void;
  onShowResults(
    title: string,
    result: LevelScoreBreakdown,
    bestScore: number,
    nextLegTitle: string | null,
    meta: { isNewPb: boolean; hadPriorBest: boolean },
  ): void;
  onCloseResults(): void;
  onSetCameraMode(mode: CameraMode): void;
  onSyncPaused(): void;
  onAudioReset(): void;
  onPlayBagpipes(): void;
  onPlayMailCatch(): void;
  onPlayArrivalFanfare(isPinpoint: boolean): void;
}

export interface RunFrameResult {
  opsTel: OperationsTelemetry;
  horizonMarkers: HorizonMarker[];
  auroraTarget: number;
}

/**
 * Coordinates RailwayOperations, LevelRunner, CallumFireman, HighlandMoments,
 * level/career/Free-Roam lifecycle, and fixed-step comfort/runner progression.
 */
export class RunDirector implements Disposable {
  public readonly operations: RailwayOperations;
  public readonly callum: CallumFireman;
  public readonly moments: HighlandMoments;
  public pendingNextLevel: LevelDef | null = null;

  private readonly bus: EventBus<GameEvents>;
  private readonly opts: RunDirectorOptions;
  private readonly momentCallbacks: MomentsCallbacks;
  private readonly unsubs: Array<() => void> = [];

  constructor(opts: RunDirectorOptions) {
    this.opts = opts;
    this.bus = opts.bus;
    const { world, session } = opts;

    this.operations = new RailwayOperations(world.route, {
      load: () => session.getOperationsSaveData(),
      save: (d) => session.syncOperationsSaveData(d),
    });
    opts.scene.add(this.operations.group);

    this.callum = new CallumFireman();
    this.moments = new HighlandMoments(world.route);
    opts.scene.add(this.moments.group);

    this.momentCallbacks = {
      onSpeak: (line) => this.sayCallum(line),
      onDiscover: (id, entry) => {
        session.recordMomentDiscovery(id, entry);
        if (id === 'ghost') session.activeLevelRunner?.recordGhostDiscovered();
      },
      onPenalty: (id, repLoss, msg) => {
        session.applyReputationPenalty(repLoss, msg);
        this.operations.showToast(msg, 'bad', 5.5);
        if (id === 'deer_hit') session.activeLevelRunner?.recordDeerHit();
      },
      onDeerCleared: () => session.activeLevelRunner?.recordDeerCleared(),
      onTriggerBagpipes: () => opts.onPlayBagpipes(),
      onCaption: (txt) => opts.onShowSoundCaption(txt),
    };

    this.unsubs.push(
      this.bus.on('ui:toast', ({ text, kind, durationSec }) => this.operations.showToast(text, kind, durationSec)),
      this.bus.on('callum:speak', ({ line }) => this.sayCallum(line)),
    );
  }

  public sayCallum(line: string): void {
    this.callum.sayImmediate(line, {
      onSpeak: (t) => this.opts.onShowFiremanLine(t),
      onShovel: () => this.opts.train.controls.triggerShovelCoal(),
    });
  }

  public applyLocoAndUpgrades(): void {
    const spec = this.opts.session.applyPhysicsModifiers(this.opts.train.physics);
    this.operations.setSpeedBonusMPH(spec.speedBonusMPH);
    this.opts.session.activeLevelRunner?.setSpeedBonusMPH(spec.speedBonusMPH);
    this.opts.train.applyLocoVisuals(spec);
  }

  public bootInitialMode(initParams: URLSearchParams, devMode: boolean): { initialLevel?: LevelDef; hasBypassParam: boolean } {
    const initialLevelId = initParams.get('level');
    const forceFreeRoam = initParams.get('freeroam') === '1';
    const hasBypassParam = initParams.get('dev') === '1'
      || initParams.has('s')
      || initParams.has('cam')
      || initParams.has('level')
      || forceFreeRoam;
    const initialLevel = initialLevelId
      ? getFullLevelById(initialLevelId)
      : (!devMode && !forceFreeRoam ? getFullLevelById('glenmore_stopper') : undefined);

    if (initialLevel) {
      this.startLevel(initialLevel, { silent: !hasBypassParam });
    } else {
      const { world } = this.opts;
      this.moments.configureForNormalPlay(
        world.atmosphere.state.season,
        world.weather.state.preset,
        world.atmosphere.state.timePreset,
      );
    }
    return { initialLevel, hasBypassParam };
  }

  public stepFixed(fixedDt: number): void {
    const { physics } = this.opts.train;
    this.operations.stepComfort(fixedDt, physics.state.accelMs2, physics.state.absSpeedMPH);
    this.stepActiveLevelRunner(fixedDt);
  }

  public stepActiveLevelRunner(dt: number): void {
    const { session, train, opts } = { session: this.opts.session, train: this.opts.train, opts: this.opts };
    if (!session.activeLevelRunner) return;
    session.lastLevelSnap = session.activeLevelRunner.step(dt, train.physics.state, {
      onCallumSay: (line) => this.sayCallum(line),
      onPromptSeen: session.persistPromptSeen,
      onSignalAspect: (sigId, aspect) => this.operations.setSignalAspect(sigId, aspect),
      onWhistleSalute: (landmark) => {
        this.operations.showToast(`+5 Rep • Highland Salute (${landmark})!`, 'good', 2.8);
        this.sayCallum(`Grand whistle salute for ${landmark}, driver!`);
      },
      onMailCatch: (catcher, withWhistleFlair) => {
        this.operations.markMailCatcherCaught(catcher.id);
        opts.onPlayMailCatch();
        this.bus.emit('train:mailCaught', {
          catcherId: catcher.id,
          label: catcher.label,
          withWhistleFlair,
          bonusPounds: 25,
        });
        this.operations.showToast(
          withWhistleFlair ? 'ROYAL MAIL CAUGHT! +£25 (Whistle Flair!)' : 'ROYAL MAIL CAUGHT! +£25',
          'good',
          3.4,
        );
        this.sayCallum(`Clean snag at ${catcher.label}! Royal Mail pouch aboard!`);
      },
      onFinish: (res) => {
        const { isNewPb, hadPriorBest } = session.persistLevelResult(
          res,
          (amt) => this.operations.addPounds(amt),
          () => { train.physics.state.waterLevel = Math.max(train.physics.state.waterLevel, 96); },
        );
        if (!res.failed) {
          opts.onPlayArrivalFanfare(Math.abs(res.stopOffsetM) <= 2.0);
          train.steam.triggerArrivalSteamBurst(1.2);
          this.bus.emit('run:completed', { result: res, isNewPb, hadPriorBest });
        } else {
          this.bus.emit('run:failed', { result: res, reason: res.failReason ?? 'Run failed.' });
        }
        this.pendingNextLevel = !res.failed && !session.activeLevelDef?.careerRunId
          ? getNextFullLevel(res.levelId)
          : null;
        const saveKey = session.getSaveKeyForLevel();
        const best = session.careerSave.bestScores[saveKey] ?? res.total;
        opts.onShowResults(
          session.activeLevelDef?.title ?? res.levelId,
          res,
          best,
          this.pendingNextLevel?.title ?? null,
          { isNewPb, hadPriorBest },
        );
      },
    }, {
      controlMode: opts.getProSteam() ? 'driver' : 'easy',
      firemanMode: this.callum.mode,
      whistleHeld: train.controls.whistle,
    });
  }

  public updateFrame(
    simDt: number,
    isPaused: boolean,
    ctrl: ControlsSnapshot,
    sp: RouteSample,
  ): RunFrameResult {
    const { world, train, session } = this.opts;
    const opts = this.opts;

    const opsTel = this.operations.update(
      isPaused ? 0 : simDt,
      train.physics,
      (sigId) => {
        train.controls.triggerEmergencyBrake(true);
        session.activeLevelRunner?.recordSpad(sigId);
        opts.onTriggerSoundCaption('spad', '[SPAD ALARM — Emergency Brake!]', 2);
      },
      () => { train.controls.easyLever = 0; train.controls.regulator = 0; train.controls.easySetBack = false; },
      () => { train.controls.easySetBack = false; },
      true,
    );
    if (train.controls.easySetBack && opsTel.signedDistanceToStationM >= 0) {
      train.controls.easySetBack = false;
      train.controls.easyLever = 0;
      this.operations.showToast('Back at stop mark — Set Back disengaged.', 'info', 2.6);
    }

    if (!isPaused) {
      const pst = train.physics.state;
      if (train.controls.mode === 'driver' && !session.lastLevelSnap?.activePrompt) {
        const tipOnce = (id: string, msg: string) => {
          if (session.seenPrompts.has(id)) return false;
          session.persistPromptSeen(id);
          this.operations.showToast(msg, 'info', 5.5);
          return true;
        };
        if (shouldShowCutoffTip({
          proSteam: opts.getProSteam(),
          absSpeedMPH: pst.absSpeedMPH,
          effReverser: pst.effReverser,
          alreadySeen: session.seenPrompts.has('drv_cutoff'),
        })) {
          tipOnce('drv_cutoff', 'Pro Steam Tip: Notch reverser back (T) near 25–35% to save steam at cruise.');
        } else if (pst.coalBed < 52 && this.callum.mode !== 'assisting') {
          tipOnce('drv_fire', 'Fire Tip: Tap Coal [F] when coal dips near 50% — avoid overfiring above 85%.');
        } else if (pst.waterGlassPct < 38 && this.callum.mode !== 'assisting') {
          tipOnce('drv_injector', 'Water Tip: Open Injector [I] before sight glass drops below 25% to protect the crown sheet.');
        } else if (pst.mainReservoirPSI < 92 || pst.brakePipePSI < 48) {
          tipOnce('drv_air', 'Brake Tip: Release brakes early so the air compressor can recharge the reservoir.');
        }
      }

      this.callum.update(
        simDt,
        train.physics,
        train.controls,
        sp.grade * 100,
        opsTel.upcomingSignal?.aspect ?? null,
        opsTel.upcomingSignal?.distanceM ?? 9999,
        {
          onSpeak: (t) => opts.onShowFiremanLine(t),
          onShovel: () => train.controls.triggerShovelCoal(),
        },
        opts.getProSteam(),
      );
    }

    const mState = this.moments.update(
      isPaused ? 0 : simDt,
      train.physics.state,
      ctrl.whistle,
      world.atmosphere.state.timePreset,
      world.weather.state.mistAmount,
      this.momentCallbacks,
      world.atmosphere.state.season,
      world.weather.state.snowAmount,
    );
    train.physics.mods.snowdriftDragN = mState.snowdriftDragN;

    const horizonMarkers = collectHorizonMarkers({
      s: train.physics.state.s,
      totalLength: world.route.totalLength,
      speedZones: this.operations.speedZones,
      defaultLimitMPH: session.activeLevelDef?.defaultLimitMPH ?? 55,
      speedBonusMPH: train.physics.mods.locoSpeedBonusMPH ?? 0,
      viaducts: world.route.viaducts,
      tunnelStartS: world.route.tunnel.sStart,
      mailCatchers: session.activeLevelDef?.mailCatchers,
      upcomingSignal: opsTel.upcomingSignal,
      signedDistToStationM: opsTel.signedDistanceToStationM,
    });

    return { opsTel, horizonMarkers, auroraTarget: mState.auroraTarget };
  }

  public jumpToS(s: number, suggestedCam?: CameraMode, opts?: { isLegStart?: boolean }): void {
    const { world, train, cameraRig } = this.opts;
    const wrapped = wrapMod(s, world.route.totalLength);
    train.resetForJump(wrapped);
    this.opts.onAudioReset();
    cameraRig.resetKinesthetics(train.physics.state.wheelTravelM);
    if (suggestedCam) this.opts.onSetCameraMode(suggestedCam);
    else {
      cameraRig.resetChaseSmoothing();
      if (cameraRig.mode === 'trackside') cameraRig.tracksideAnchorS = wrapMod(wrapped + 95, world.route.totalLength);
      else if (cameraRig.mode === 'drone') cameraRig.snapDroneAbove(wrapped);
    }

    let bestIdx = 0;
    let bestDist = Infinity;
    world.route.stations.forEach((st, idx) => {
      const d = wrapMod(st.s - wrapped, world.route.totalLength);
      if (d > 40 && d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    this.operations.setTargetStationByIndex(bestIdx, wrapped, !opts?.isLegStart);

    const sp = world.route.sampleAtS(wrapped);
    const focus = cameraRig.mode === 'drone' ? cameraRig.dronePos : sp.pos;
    world.warmAround(focus, sp.inTunnel, cameraRig.mode === 'drone');
  }

  public startLevel(level: LevelDef, opts?: { silent?: boolean }): void {
    const { world, train, session, cameraRig } = this.opts;
    this.pendingNextLevel = null;
    const runner = session.beginLevel(level);
    this.opts.onCloseResults();
    world.atmosphere.setTimePreset(level.timePreset);
    world.atmosphere.setSeason(level.season);
    world.weather.setPreset(level.weather);
    this.applyLocoAndUpgrades();

    const endIdx = Math.max(0, world.route.stations.findIndex((x) => x.id === level.endStationId));
    train.resetForLevelStart(runner.startS);
    this.opts.onAudioReset();
    cameraRig.resetKinesthetics(train.physics.state.wheelTravelM);

    this.operations.setScriptedLevel(
      runner.signals.map((sg) => ({ id: sg.id, aspect: sg.aspect })),
      runner.speedZones,
      runner.endS,
      level.brakingBoardOffsetsM,
      endIdx,
      runner.startS,
      level.defaultLimitMPH,
    );
    this.operations.buildMailCatchers(level.mailCatchers ?? []);
    this.moments.configureForLevel(level.events.map((e) => ({ id: e.id, s: e.s })));
    this.opts.onSetCameraMode('cab');
    const sp = world.route.sampleAtS(runner.startS);
    world.warmAround(sp.pos, sp.inTunnel, false);
    this.bus.emit('run:start', { levelId: level.id, title: level.title });
    if (!opts?.silent) {
      this.operations.showToast(`${level.title} — Booked ${formatMMSS(level.bookedTimeSec)}`, 'good', 4.0);
      this.sayCallum(level.briefCallout ?? `Morning, driver! ${level.title} — ${level.subtitle}. Mind the speed boards and land a smooth stop!`);
    }
    this.stepActiveLevelRunner(0);
    this.opts.onSyncPaused();
  }

  public exitLevelToFreeRoam(): void {
    const { world, session } = this.opts;
    this.pendingNextLevel = null;
    session.clearLevel();
    this.opts.onCloseResults();
    this.operations.clearScriptedLevel();
    this.moments.configureForNormalPlay(
      world.atmosphere.state.season,
      world.weather.state.preset,
      world.atmosphere.state.timePreset,
    );
    this.bus.emit('run:start', { levelId: null, title: 'Free Roam' });
    this.opts.onSyncPaused();
  }

  public startCareerRun(run: CareerRunDef): void {
    if (run.id !== 'free' && run.levelId) {
      const base = getFullLevelById(run.levelId);
      if (base) {
        this.startLevel({
          ...base,
          id: run.levelId,
          careerRunId: run.id,
          title: run.title,
          subtitle: run.subtitle,
          briefing: run.briefing,
          timePreset: run.timePreset,
          season: run.season,
          weather: run.weather,
          massTons: run.massTons,
          rewardBonus: run.rewardBonus,
          smoothWeight: run.smoothWeight,
          punctualityWeight: run.punctualityWeight,
          bookedTimeSec: run.bookedTimeSec ?? base.bookedTimeSec,
        });
        return;
      }
    }
    const { world, session } = this.opts;
    this.exitLevelToFreeRoam();
    session.activeRunMassTons = run.massTons;
    world.atmosphere.setTimePreset(run.timePreset);
    world.atmosphere.setSeason(run.season);
    world.weather.setPreset(run.weather);
    this.applyLocoAndUpgrades();
    const st = world.route.stations.find((x) => x.id === run.startStationId) ?? world.route.stations[0];
    this.jumpToS(st.s, 'cab', { isLegStart: true });
    this.operations.showToast(`${run.title} — ${run.subtitle}`, 'good', 4.0);
    this.sayCallum(`All aboard for ${run.title}, driver! Mind the ${run.weather} rail.`);
  }

  public resetRun(): void {
    const level = this.opts.session.activeLevelDef;
    this.bus.emit('run:retry', { levelId: level?.id ?? null });
    if (level) {
      this.startLevel(level);
    } else {
      this.jumpToS(this.opts.world.route.stations[0].s, 'cab', { isLegStart: true });
    }
  }

  public buyUpgrade(id: keyof UpgradeLevels): string | null {
    const msg = this.opts.session.buyUpgrade(id, (cost) => this.operations.spendPounds(cost));
    if (msg) this.applyLocoAndUpgrades();
    return msg;
  }

  public buyOrSelectLoco(locoSpec: LocoSpec): { ok: boolean; msg: string; kind: 'good' | 'info' } {
    const res = this.opts.session.buyOrSelectLoco(locoSpec, (cost) => this.operations.spendPounds(cost));
    if (res.ok) this.applyLocoAndUpgrades();
    return res;
  }

  public resetCareer(): void {
    this.opts.session.resetCareer();
    this.operations.syncFromSave(this.opts.session.getOperationsSaveData());
    this.operations.showToast('Career save reset (£100 starting balance).', 'info');
    this.applyLocoAndUpgrades();
  }

  public triggerMoment(id: MomentId): void {
    const { world } = this.opts;
    this.moments.triggerMoment(
      id,
      (s) => this.jumpToS(s),
      (ti, se, wx) => {
        world.atmosphere.setTimePreset(ti);
        world.atmosphere.setSeason(se);
        world.weather.setPreset(wx);
      },
      this.momentCallbacks,
    );
  }

  public forceSignal(aspect: SignalAspect): void {
    this.operations.setUpcomingSignalAspect(aspect, this.opts.train.physics.state.s);
    this.operations.showToast(`Dev: Next signal set to ${aspect.toUpperCase()}`, 'info', 2.5);
  }

  public repairBoiler(): void {
    this.opts.train.repairBoiler();
    this.opts.onAudioReset();
    this.operations.showToast('Shed fitters replaced the fusible plug — boiler re-lit and ready!', 'good', 4.2);
  }

  public applyFreeRoamConditions(patch: Partial<{ timePreset: TimeOfDayPreset; season: SeasonId; weather: WeatherPreset }>): void {
    const { world, session } = this.opts;
    if (session.activeLevelDef) return;
    if (patch.timePreset) world.atmosphere.setTimePreset(patch.timePreset);
    if (patch.season) world.atmosphere.setSeason(patch.season);
    if (patch.weather) world.weather.setPreset(patch.weather);
    this.moments.configureForNormalPlay(
      world.atmosphere.state.season,
      world.weather.state.preset,
      world.atmosphere.state.timePreset,
    );
    this.operations.showToast(
      `Free Roam: ${world.atmosphere.state.timeLabel} • ${world.atmosphere.state.season} • ${world.weather.state.label}`,
      'info',
      2.6,
    );
  }

  public handleTitleDismiss(action: 'start' | 'freeroam', level: LevelDef): void {
    if (action === 'start') {
      this.bus.emit('ui:toast', {
        text: `${level.title} — Booked ${formatMMSS(level.bookedTimeSec)}`,
        kind: 'good',
        durationSec: 4.0,
      });
      this.sayCallum(level.briefCallout ?? `Morning, driver! ${level.title} — ${level.subtitle}. Mind the speed boards and land a smooth stop!`);
    } else {
      this.exitLevelToFreeRoam();
      this.bus.emit('ui:toast', { text: 'Free Roam — 20.4 km Highland loop open.', kind: 'info', durationSec: 3.0 });
    }
  }

  public announceModeChange(mode: 'easy' | 'driver'): void {
    const text = mode === 'driver' && this.opts.train.controls.modernCore
      ? 'Modern Core — 5 controls active (auto cutoff & damper, real slip).'
      : mode === 'easy'
        ? 'Assisted Driving — single throttle/brake control active.'
        : this.callum.mode === 'assisting'
          ? 'Pro Steam + Callum — full levers while Callum tends fire & water.'
          : this.callum.mode === 'off'
            ? 'Pro Steam (No AI) — full manual controls, Callum silent.'
            : 'Pro Steam Manual — manual Reverser, Damper, Coal & Injector.';
    this.bus.emit('ui:toast', { text, kind: 'info', durationSec: 3.1 });
  }

  public dispose(): void {
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;
    this.operations.dispose();
    this.moments.dispose();
  }
}
