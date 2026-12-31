import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { QualityPreset, QualityTierId } from '../config/quality';
import { expLerpFactor } from './noise';
import type { Disposable } from '../core/lifecycle';

const FilmGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.16 },
    uSplitTone: { value: 0.08 },
    uGrain: { value: 0.018 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uSplitTone;
    uniform float uGrain;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));

      // Subtle 1936 travel-poster split-toning (cool slate shadows + warm cream highlights)
      vec3 shadowTint = vec3(0.86, 0.90, 1.06);
      vec3 hiTint = vec3(1.05, 1.01, 0.92);
      float toneMix = smoothstep(0.2, 0.75, luma);
      col = mix(col, col * mix(shadowTint, hiTint, toneMix), uSplitTone);

      // Subtle warm dark espresso vignette
      vec2 d = (vUv - 0.5) * vec2(1.15, 1.0);
      float vig = smoothstep(0.32, 0.88, dot(d, d) * 1.85);
      col = mix(col, col * vec3(0.28, 0.19, 0.14), vig * uVignette);

      // Ultra-fine animated monochrome film grain (zeroed when reducedMotion is enabled)
      if (uGrain > 0.0001) {
        float grain = fract(sin(dot(vUv * vec2(1280.0, 720.0) + fract(uTime * 17.3) * 137.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        col += grain * uGrain;
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
    }
  `,
};

/**
 * Painterly HDR post-processing pipeline (RenderPass -> UnrealBloomPass -> OutputPass -> FilmGradeShader).
 * Active on high/medium tiers; falls back transparently to direct renderer.render() on low/mobile.
 */
export class PostProcessingPipeline implements Disposable {
  private composer: EffectComposer | null = null;
  private composerRT: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private filmGradePass: ShaderPass | null = null;
  private postTime = 0;

  public setup(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    qualityId: QualityTierId,
    quality: QualityPreset,
  ): void {
    this.dispose();
    if (qualityId !== 'high' && qualityId !== 'medium') return;

    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const pr = renderer.getPixelRatio();
    const rw = Math.max(1, Math.floor(w * pr));
    const rh = Math.max(1, Math.floor(h * pr));
    const wantSamples = quality.antialias && renderer.capabilities.isWebGL2 ? 4 : 0;

    let rt: THREE.WebGLRenderTarget;
    try {
      rt = new THREE.WebGLRenderTarget(rw, rh, {
        type: THREE.HalfFloatType,
        samples: wantSamples,
      });
    } catch {
      rt = new THREE.WebGLRenderTarget(rw, rh, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
    }

    const composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(scene, camera));

    const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.42, 0.86);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const filmGradePass = new ShaderPass(FilmGradeShader);
    composer.addPass(filmGradePass);

    this.composerRT = rt;
    this.composer = composer;
    this.bloomPass = bloomPass;
    this.filmGradePass = filmGradePass;
  }

  public resize(width: number, height: number, pixelRatio: number): void {
    if (!this.composer) return;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.bloomPass?.setSize(w, h);
  }

  public update(
    dt: number,
    isPaused: boolean,
    lampFactor: number,
    tunnelLightBlend: number,
    reducedMotion: boolean,
  ): void {
    this.postTime += isPaused ? 0 : dt;
    if (this.bloomPass) {
      const targetBloom = 0.34 + 0.10 * Math.max(lampFactor, tunnelLightBlend);
      this.bloomPass.strength = THREE.MathUtils.lerp(
        this.bloomPass.strength,
        targetBloom,
        expLerpFactor(3.5, dt),
      );
    }
    if (this.filmGradePass) {
      this.filmGradePass.uniforms.uTime.value = this.postTime;
      this.filmGradePass.uniforms.uGrain.value = reducedMotion ? 0.0 : 0.018;
    }
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
  ): void {
    if (this.composer) {
      this.composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  public dispose(): void {
    this.bloomPass?.dispose();
    this.filmGradePass?.dispose();
    this.composer?.dispose();
    this.composerRT?.dispose();
    this.bloomPass = null;
    this.filmGradePass = null;
    this.composer = null;
    this.composerRT = null;
  }
}
