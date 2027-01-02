import type { LevelDef } from '../game/levelTypes';
import { escapeHtml } from '../core/html';
import type { Disposable } from '../core/lifecycle';

export interface TitleCurtainCallbacks {
  onDismiss(action: 'start' | 'freeroam', level: LevelDef): void;
}

/**
 * Opening Title Curtain overlay displayed on clean `/` boots while the camera orbits Highland No. 42.
 */
export class TitleCurtain implements Disposable {
  private el: HTMLElement | null = null;
  private timer: number | null = null;
  private onKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private active = false;
  private activeLevel: LevelDef | null = null;

  public get isOpen(): boolean {
    return this.active;
  }

  public open(level: LevelDef, callbacks: TitleCurtainCallbacks): void {
    this.dispose();
    this.active = true;
    this.activeLevel = level;
    document.body.classList.add('title-curtain-active');

    const el = document.createElement('div');
    el.id = 'title-curtain';
    el.innerHTML = `
      <div class="tc-lockup">
        <div class="tc-eyebrow">1936 • Caledonian Highland Division</div>
        <h1 class="tc-title">HIGHLAND STEAM <span>1936</span></h1>
        <p class="tc-tagline">Read the line. Nurse the engine. Land the stop.</p>
        <div class="tc-actions">
          <button id="btn-title-start" class="brass-btn tc-primary" type="button">All Aboard — ${escapeHtml(level.title)}</button>
          <button id="btn-title-freeroam" class="tc-secondary" type="button">Free Roam</button>
        </div>
      </div>
    `;
    document.body.appendChild(el);
    this.el = el;

    el.querySelector('#btn-title-start')?.addEventListener('click', () => {
      callbacks.onDismiss('start', level);
    });
    el.querySelector('#btn-title-freeroam')?.addEventListener('click', () => {
      callbacks.onDismiss('freeroam', level);
    });

    const onKey = (e: KeyboardEvent) => {
      if (!this.active || e.repeat) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        callbacks.onDismiss('start', level);
      }
    };
    this.onKeyDown = onKey;
    window.addEventListener('keydown', onKey);
  }

  public dismiss(reducedMotion: boolean): LevelDef | null {
    if (!this.active) return null;
    this.active = false;
    const lvl = this.activeLevel;
    this.activeLevel = null;
    document.body.classList.remove('title-curtain-active');
    if (this.onKeyDown) {
      window.removeEventListener('keydown', this.onKeyDown);
      this.onKeyDown = null;
    }
    const el = this.el;
    if (el) {
      el.classList.add('dismissed');
      this.timer = window.setTimeout(() => {
        el.remove();
        if (this.el === el) this.el = null;
        this.timer = null;
      }, reducedMotion ? 10 : 520);
    }
    return lvl;
  }

  public dispose(): void {
    this.active = false;
    this.activeLevel = null;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.onKeyDown) {
      window.removeEventListener('keydown', this.onKeyDown);
      this.onKeyDown = null;
    }
    this.el?.remove();
    this.el = null;
    document.body.classList.remove('title-curtain-active');
  }
}
