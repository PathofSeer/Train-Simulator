import * as THREE from 'three';
import type { CabControlId } from '../train/cab';
import type { SteamPhysicsState } from '../train/physics';
import type { Disposable } from '../core/lifecycle';
import type { CameraMode } from '../core/types';
import type { CameraRig } from './cameraRig';

export interface InputBinderDeps {
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  cameraRig: CameraRig;
  hitTestCab(raycaster: THREE.Raycaster): { id: CabControlId; tip: string } | null;
  applyCabDrag(id: CabControlId, dx: number, dy: number, phys: SteamPhysicsState): void;
  getPhysicsState(): SteamPhysicsState;
  onUnlockAudio(): void;
  onSetCameraMode(mode: CameraMode): void;
  onCabLeanToggle?(leaningOut: boolean): void;
  onTogglePhoto(): void;
  onToggleLogbook(): void;
  onToggleDepot(): void;
  onToggleMap(): void;
  onCloseModals(): void;
  onToggleMinimalHud?(): void;
  onCabQuickTap(id: CabControlId): void;
  onCabWhistleRelease(): void;
  onHoverTip(tip: string | null, x: number, y: number): void;
  onHoverControl?(id: CabControlId | null): void;
  isPaused?(): boolean;
  isLookAllowedWhenPaused?(): boolean;
  onResize?(width: number, height: number): void;
}

/**
 * Centralizes DOM keyboard shortcuts, 3D cab raycast/drag, canvas drag-look, audio unlock,
 * and window resize — with deterministic cleanup via dispose().
 */
export class InputBinder implements Disposable {
  private readonly deps: InputBinderDeps;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();

  private activeLookPtrId: number | null = null;
  private activeCabPtrId: number | null = null;
  private activeCabCtrl: { id: CabControlId; tip: string } | null = null;
  private ptrX = 0;
  private ptrY = 0;
  private cabPtrX = 0;
  private cabPtrY = 0;
  private audioUnlocked = false;

  constructor(deps: InputBinderDeps) {
    this.deps = deps;
    window.addEventListener('pointerdown', this.onUnlockOnce, { passive: true });
    window.addEventListener('keydown', this.onUnlockOnce, { passive: true });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    deps.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerEnd);
    window.addEventListener('pointercancel', this.onPointerEnd);
    window.addEventListener('resize', this.onResize);
  }

  private raycastCab(clientX: number, clientY: number): { id: CabControlId; tip: string } | null {
    if (this.deps.cameraRig.mode !== 'cab') return null;
    this.ndc.x = (clientX / window.innerWidth) * 2 - 1;
    this.ndc.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.deps.camera);
    return this.deps.hitTestCab(this.raycaster);
  }

  private readonly onUnlockOnce = (): void => {
    if (this.audioUnlocked) return;
    this.audioUnlocked = true;
    this.deps.onUnlockAudio();
    window.removeEventListener('pointerdown', this.onUnlockOnce);
    window.removeEventListener('keydown', this.onUnlockOnce);
  };

  private readonly onBlur = (): void => {
    this.deps.cameraRig.heldDroneKeys.clear();
    this.activeLookPtrId = null;
    if (this.activeCabCtrl?.id === 'whistle') {
      this.deps.onCabWhistleRelease();
    }
    this.activeCabPtrId = null;
    this.activeCabCtrl = null;
    this.deps.onHoverTip(null, 0, 0);
    this.deps.onHoverControl?.(null);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.key === 'Escape') {
      if (!e.repeat) {
        e.preventDefault();
        this.deps.onCloseModals();
      }
      return;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const paused = Boolean(this.deps.isPaused?.());
    const lookAllowed = !paused || Boolean(this.deps.isLookAllowedWhenPaused?.());
    if (!paused) {
      this.deps.cameraRig.heldDroneKeys.add(e.code);
    }
    if (lookAllowed) {
      if (e.code === 'Digit1') {
        if (this.deps.cameraRig.mode === 'cab') {
          const leaning = this.deps.cameraRig.toggleCabLeanOut();
          this.deps.onCabLeanToggle?.(leaning);
        } else {
          this.deps.onSetCameraMode('cab');
        }
      }
      else if (e.code === 'Digit2') this.deps.onSetCameraMode('chase');
      else if (e.code === 'Digit3') this.deps.onSetCameraMode('trackside');
      else if (e.code === 'Digit4') this.deps.onSetCameraMode('drone');
      else if (e.code === 'Digit5') this.deps.onSetCameraMode('passenger');
    }
    if (e.code === 'KeyP' && !e.repeat) this.deps.onTogglePhoto();
    else if (e.code === 'KeyL' && !e.repeat) this.deps.onToggleLogbook();
    else if (e.code === 'KeyD' && !e.repeat && this.deps.cameraRig.mode !== 'drone') this.deps.onToggleDepot();
    else if (e.code === 'KeyM' && !e.repeat) this.deps.onToggleMap();
    else if (e.code === 'KeyU' && !e.repeat && !paused) this.deps.onToggleMinimalHud?.();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.deps.cameraRig.heldDroneKeys.delete(e.code);
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    const paused = Boolean(this.deps.isPaused?.());
    if (!paused) {
      const hit = this.raycastCab(e.clientX, e.clientY);
      if (hit && this.activeCabPtrId === null) {
        this.activeCabPtrId = e.pointerId;
        this.activeCabCtrl = hit;
        this.cabPtrX = e.clientX;
        this.cabPtrY = e.clientY;
        this.deps.onHoverTip(hit.tip, e.clientX, e.clientY);
        this.deps.onHoverControl?.(hit.id);
        this.deps.onCabQuickTap(hit.id);
        return;
      }
    }
    if (paused && !this.deps.isLookAllowedWhenPaused?.()) return;
    if (this.activeLookPtrId !== null) return;
    this.activeLookPtrId = e.pointerId;
    this.ptrX = e.clientX;
    this.ptrY = e.clientY;
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const paused = Boolean(this.deps.isPaused?.());
    if (!paused && e.pointerId === this.activeCabPtrId && this.activeCabCtrl) {
      const dx = e.clientX - this.cabPtrX;
      const dy = e.clientY - this.cabPtrY;
      this.cabPtrX = e.clientX;
      this.cabPtrY = e.clientY;
      this.deps.applyCabDrag(this.activeCabCtrl.id, dx, dy, this.deps.getPhysicsState());
      this.deps.onHoverTip(this.activeCabCtrl.tip, e.clientX, e.clientY);
      this.deps.onHoverControl?.(this.activeCabCtrl.id);
      return;
    }
    if ((!paused || this.deps.isLookAllowedWhenPaused?.()) && e.pointerId === this.activeLookPtrId) {
      const dx = e.clientX - this.ptrX;
      const dy = e.clientY - this.ptrY;
      this.ptrX = e.clientX;
      this.ptrY = e.clientY;
      this.deps.cameraRig.applyLookDrag(dx, dy);
      return;
    }
    if (!paused && e.pointerType === 'mouse' && this.deps.cameraRig.mode === 'cab') {
      const hit = this.raycastCab(e.clientX, e.clientY);
      if (hit) {
        this.deps.canvas.style.cursor = 'pointer';
        this.deps.onHoverTip(hit.tip, e.clientX, e.clientY);
        this.deps.onHoverControl?.(hit.id);
      } else {
        this.deps.canvas.style.cursor = 'grab';
        this.deps.onHoverTip(null, 0, 0);
        this.deps.onHoverControl?.(null);
      }
    }
  };

  private readonly onPointerEnd = (e: PointerEvent): void => {
    if (e.pointerId === this.activeCabPtrId) {
      if (this.activeCabCtrl?.id === 'whistle') {
        this.deps.onCabWhistleRelease();
      }
      this.activeCabPtrId = null;
      this.activeCabCtrl = null;
      this.deps.onHoverTip(null, 0, 0);
      this.deps.onHoverControl?.(null);
    }
    if (e.pointerId === this.activeLookPtrId) {
      this.activeLookPtrId = null;
    }
  };

  private readonly onResize = (): void => {
    this.deps.camera.aspect = window.innerWidth / window.innerHeight;
    this.deps.camera.updateProjectionMatrix();
    this.deps.renderer.setSize(window.innerWidth, window.innerHeight);
    this.deps.onResize?.(window.innerWidth, window.innerHeight);
  };

  public dispose(): void {
    window.removeEventListener('pointerdown', this.onUnlockOnce);
    window.removeEventListener('keydown', this.onUnlockOnce);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.deps.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerEnd);
    window.removeEventListener('pointercancel', this.onPointerEnd);
    window.removeEventListener('resize', this.onResize);
  }
}
