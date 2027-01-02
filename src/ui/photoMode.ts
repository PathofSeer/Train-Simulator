import type { CameraMode } from '../core/types';

export interface PhotoCaptionInfo {
  landmark: string;
  timeLabel: string;
  season: string;
  weatherLabel: string;
}

/**
 * Vintage 1936 Photo Postcard Mode:
 *  - Pauses physics/timetable cleanly while open
 *  - Toggles cream postcard frame, vintage railway postmark stamp & auto-filled caption
 *  - Adjustable sepia/warm film grade slider
 *  - One-tap "Save Postcard" exporting composited PNG from the live WebGL frame
 */
export class PhotoModeOverlay {
  public isOpen = false;
  public postcardEnabled = true;
  public sepiaPct = 34;

  private root: HTMLElement;
  private frameEl: HTMLElement;
  private captionEl: HTMLElement;
  private sepiaSlider: HTMLInputElement;
  private btnFrame: HTMLButtonElement;
  private onTogglePause: (paused: boolean) => void;
  private onCameraChange: (mode: CameraMode) => void;
  private renderFrame: () => HTMLCanvasElement;
  private lastInfo: PhotoCaptionInfo = {
    landmark: 'Braehead Halt',
    timeLabel: 'Dawn Mist',
    season: 'Summer',
    weatherLabel: 'Highland Mist',
  };

  constructor(
    container: HTMLElement,
    opts: {
      onTogglePause: (paused: boolean) => void;
      onCameraChange: (mode: CameraMode) => void;
      renderFrame: () => HTMLCanvasElement;
    }
  ) {
    this.onTogglePause = opts.onTogglePause;
    this.onCameraChange = opts.onCameraChange;
    this.renderFrame = opts.renderFrame;

    this.root = document.createElement('div');
    this.root.id = 'photo-mode-overlay';
    this.root.className = 'hidden';
    this.root.innerHTML = `
      <div id="postcard-frame" class="visible">
        <div class="postcard-inner-border">
          <div class="postcard-stamp">
            <div class="stamp-ring">
              <span>CALEDONIAN</span>
              <strong>1936</strong>
              <span>HERITAGE LINE</span>
            </div>
          </div>
          <div class="postcard-caption-bar">
            <span id="postcard-caption">Braehead Halt — Dawn Mist, 1936</span>
          </div>
        </div>
      </div>
      <div id="photo-toolbar" class="glass-pill">
        <button id="pm-frame-toggle" class="brass-btn active" type="button">Postcard Frame</button>
        <label class="pm-sepia-wrap">
          <span>Film Grade</span>
          <input id="pm-sepia" type="range" min="0" max="100" step="1" value="34" />
        </label>
        <div class="pm-cams">
          <button class="brass-btn biome-btn" data-pm-cam="cab" type="button">1</button>
          <button class="brass-btn biome-btn" data-pm-cam="chase" type="button">2</button>
          <button class="brass-btn biome-btn" data-pm-cam="trackside" type="button">3</button>
          <button class="brass-btn biome-btn" data-pm-cam="drone" type="button">4</button>
          <button class="brass-btn biome-btn" data-pm-cam="passenger" type="button">5</button>
        </div>
        <button id="pm-save" class="brass-btn active" type="button">Save Postcard</button>
        <button id="pm-close" class="brass-btn danger" type="button">Exit (P)</button>
      </div>
    `;
    container.appendChild(this.root);

    this.frameEl = this.root.querySelector('#postcard-frame')!;
    this.captionEl = this.root.querySelector('#postcard-caption')!;
    this.sepiaSlider = this.root.querySelector('#pm-sepia') as HTMLInputElement;
    this.btnFrame = this.root.querySelector('#pm-frame-toggle')!;

    this.btnFrame.addEventListener('click', (e) => {
      e.stopPropagation();
      this.postcardEnabled = !this.postcardEnabled;
      this.frameEl.classList.toggle('visible', this.postcardEnabled);
      this.btnFrame.classList.toggle('active', this.postcardEnabled);
    });

    this.sepiaSlider.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.sepiaSlider.addEventListener('input', () => {
      this.sepiaPct = Number(this.sepiaSlider.value);
      this.applySepiaFilter();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pm-cam]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onCameraChange(btn.dataset.pmCam as CameraMode);
      });
    });

    this.root.querySelector('#pm-save')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.savePostcardPNG();
    });

    this.root.querySelector('#pm-close')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setOpen(false);
    });
  }

  private applySepiaFilter(): void {
    const glCanvas = document.getElementById('app-canvas');
    if (!glCanvas) return;
    if (this.isOpen && this.sepiaPct > 0) {
      const s = this.sepiaPct / 100;
      glCanvas.style.filter = `sepia(${s.toFixed(2)}) contrast(${(1 + s * 0.14).toFixed(2)}) brightness(${(1 - s * 0.04).toFixed(2)})`;
    } else {
      glCanvas.style.filter = '';
    }
  }

  public updateCaption(info: PhotoCaptionInfo): void {
    this.lastInfo = info;
    const seasonTitle = info.season.charAt(0).toUpperCase() + info.season.slice(1);
    this.captionEl.textContent = `${info.landmark} — ${info.timeLabel}, ${seasonTitle} • ${info.weatherLabel}, 1936`;
  }

  public setOpen(open: boolean): void {
    if (this.isOpen === open) return;
    this.isOpen = open;
    this.root.classList.toggle('hidden', !open);
    document.body.classList.toggle('photo-mode-active', open);
    this.applySepiaFilter();
    this.onTogglePause(open);
  }

  public toggle(): void {
    this.setOpen(!this.isOpen);
  }

  public savePostcardPNG(): void {
    const src = this.renderFrame();
    const w = src.width;
    const h = src.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d')!;

    if (this.sepiaPct > 0) {
      const s = this.sepiaPct / 100;
      ctx.filter = `sepia(${s.toFixed(2)}) contrast(${(1 + s * 0.14).toFixed(2)}) brightness(${(1 - s * 0.04).toFixed(2)})`;
    }
    ctx.drawImage(src, 0, 0, w, h);
    ctx.filter = 'none';

    if (this.postcardEnabled) {
      const pad = Math.round(Math.min(w, h) * 0.032);
      const minDim = Math.min(w, h);
      const maxDim = Math.max(w, h);

      // Warm radial edge vignette matching DOM postcard preview
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, minDim * 0.34, w * 0.5, h * 0.5, maxDim * 0.72);
      vig.addColorStop(0, 'rgba(42, 22, 6, 0)');
      vig.addColorStop(1, 'rgba(42, 22, 6, 0.46)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = '#f4ebd2';
      ctx.lineWidth = pad * 2;
      ctx.strokeRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(78, 49, 22, 0.78)';
      ctx.lineWidth = Math.max(2, Math.round(pad * 0.12));
      ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

      const inset = Math.max(4, Math.round(pad * 0.24));
      ctx.strokeStyle = 'rgba(78, 49, 22, 0.48)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(pad + inset, pad + inset, w - (pad + inset) * 2, h - (pad + inset) * 2);

      // Circular vintage postmark stamp (top-right)
      const sr = Math.round(minDim * 0.072);
      const sx = w - pad - sr * 1.45;
      const sy = pad + sr * 1.35;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-0.18);
      ctx.strokeStyle = 'rgba(72, 42, 18, 0.72)';
      ctx.fillStyle = 'rgba(244, 235, 210, 0.52)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([Math.max(4, Math.round(sr * 0.14)), Math.max(3, Math.round(sr * 0.10))]);
      ctx.beginPath();
      ctx.arc(0, 0, sr * 0.84, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(54, 30, 12, 0.86)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `bold ${Math.round(sr * 0.22)}px Georgia, serif`;
      ctx.fillText('CALEDONIAN', 0, -sr * 0.34);
      ctx.font = `bold ${Math.round(sr * 0.40)}px Georgia, serif`;
      ctx.fillText('1936', 0, 0);
      ctx.font = `${Math.round(sr * 0.18)}px Georgia, serif`;
      ctx.fillText('HERITAGE LINE', 0, sr * 0.34);
      ctx.restore();

      // Caption strip along bottom border
      const cap = this.captionEl.textContent || 'Highland Steam — 1936';
      const fontSz = Math.max(14, Math.round(pad * 0.72));
      ctx.font = `italic bold ${fontSz}px Georgia, serif`;
      const tw = ctx.measureText(cap).width + fontSz * 2;
      const bx = (w - tw) * 0.5;
      const by = h - pad - fontSz * 1.75;
      ctx.fillStyle = 'rgba(244, 235, 210, 0.90)';
      ctx.fillRect(bx, by, tw, fontSz * 1.5);
      ctx.strokeStyle = '#5c3c1c';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, tw, fontSz * 1.5);
      ctx.fillStyle = '#2d1a0a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cap, w * 0.5, by + fontSz * 0.76);
    }

    const slug = this.lastInfo.landmark.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = `highland-steam-1936-${slug}.png`;
      a.href = url;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  public dispose(): void {
    const glCanvas = document.getElementById('app-canvas');
    if (glCanvas) glCanvas.style.filter = '';
    document.body.classList.remove('photo-mode-active');
    this.isOpen = false;
    this.root.remove();
  }
}
