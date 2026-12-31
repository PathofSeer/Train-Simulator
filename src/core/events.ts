import type { QualityTierId } from '../config/quality';
import type { LevelScoreBreakdown } from '../game/levelTypes';
import type { CameraMode } from './types';

export type ModalId = 'photo' | 'logbook' | 'depot' | 'map' | 'access' | 'results' | 'pause';
export type ToastKind = 'info' | 'good' | 'warn' | 'bad';

export interface GameEvents {
  'audio:unlock': void;
  'train:shovel': { overfired: boolean; primeFireTriggered: boolean };
  'train:whistle': { active: boolean; pullDepth: number };
  'train:wheelslip': { active: boolean; intensity: number };
  /** Phase 21 hook — emitted when sand bites slick rail. */
  'train:sandBite': { intensity: number };
  'train:mailCaught': {
    catcherId: string;
    label: string;
    withWhistleFlair: boolean;
    bonusPounds: number;
  };
  'run:start': { levelId: string | null; title: string };
  'run:retry': { levelId: string | null };
  'run:completed': {
    result: LevelScoreBreakdown;
    isNewPb: boolean;
    hadPriorBest: boolean;
  };
  'run:failed': { result: LevelScoreBreakdown; reason: string };
  /** Phase 21 hook — emitted on curve overspeed, brake fade, or bridge hazard warning. */
  'hazard:warning': {
    kind: string;
    message: string;
    severity: 'warn' | 'critical';
  };
  /** Phase 21 hook — emitted when a catastrophic derailment or collision begins. */
  'hazard:catastrophe': { kind: string; speedMPH: number; s: number };
  'ui:modalChanged': { modal: ModalId | null; paused: boolean };
  'ui:toast': { text: string; kind: ToastKind; durationSec?: number };
  'callum:speak': { line: string };
  'camera:changed': { mode: CameraMode; cabLeanOut: boolean };
  'quality:changed': { tier: QualityTierId };
}

type AnyHandler = (payload: unknown) => void;

/**
 * Zero-dependency strictly typed EventBus for decoupled cross-subsystem messaging.
 * Snapshots listeners before dispatch so unsubscribing inside a handler is safe.
 */
export class EventBus<E extends { [K in keyof E]: E[K] }> {
  private listeners = new Map<keyof E, Set<AnyHandler>>();

  public on<K extends keyof E>(event: K, handler: (payload: E[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set<AnyHandler>();
      this.listeners.set(event, set);
    }
    set.add(handler as AnyHandler);
    return () => this.off(event, handler);
  }

  public off<K extends keyof E>(event: K, handler: (payload: E[K]) => void): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(handler as AnyHandler);
    if (set.size === 0) this.listeners.delete(event);
  }

  public emit<K extends keyof E>(
    ...args: E[K] extends void ? [event: K] : [event: K, payload: E[K]]
  ): void {
    const [event, payload] = args;
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    for (const fn of [...set]) {
      fn(payload);
    }
  }

  public clear(): void {
    this.listeners.clear();
  }
}
