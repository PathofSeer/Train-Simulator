/**
 * Lightweight lifecycle contracts for subsystems and top-level game orchestration.
 */
export interface Disposable {
  dispose(): void;
}

export interface GameLifecycle {
  init(): Promise<void>;
  update(dt: number): void;
  render(): void;
  reset(): void;
  destroy(): void;
}
