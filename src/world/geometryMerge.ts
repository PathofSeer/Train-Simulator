import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface MergeEntry {
  geometry: THREE.BufferGeometry;
  matrix?: THREE.Matrix4;
  vertexColor?: THREE.Color; // Linear RGB written as Float32BufferAttribute (supports >1.0 multipliers)
}

/**
 * Normalizes geometries (clone, apply optional transform, non-indexed, normals, aligned uv/color attributes)
 * and merges them via Three.js `mergeGeometries`, throwing explicitly if merging fails.
 */
export function mergeNormalizedGeometries(entries: MergeEntry[], label = 'merged_geo'): THREE.BufferGeometry {
  if (entries.length === 0) {
    throw new Error(`[geometryMerge] Cannot merge empty geometry list for "${label}"`);
  }

  let hasUv = false;
  let hasColor = false;
  for (const e of entries) {
    if (e.geometry.getAttribute('uv')) hasUv = true;
    if (e.vertexColor || e.geometry.getAttribute('color')) hasColor = true;
  }

  const normalized: THREE.BufferGeometry[] = [];
  for (const e of entries) {
    let g = e.geometry.clone();
    if (e.matrix) g.applyMatrix4(e.matrix);
    if (g.index) {
      const nonIdx = g.toNonIndexed();
      g.dispose();
      g = nonIdx;
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();

    const pos = g.getAttribute('position');
    const count = pos.count;

    if (hasUv && !g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }

    if (hasColor) {
      if (e.vertexColor) {
        const arr = new Float32Array(count * 3);
        const r = e.vertexColor.r;
        const gr = e.vertexColor.g;
        const b = e.vertexColor.b;
        for (let i = 0; i < count; i++) {
          arr[i * 3] = r;
          arr[i * 3 + 1] = gr;
          arr[i * 3 + 2] = b;
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
      } else if (!g.getAttribute('color')) {
        const arr = new Float32Array(count * 3);
        arr.fill(1);
        g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
      }
    }

    // Drop any extra attributes (e.g. tangent/uv2) that aren't universally present across the batch
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
        g.deleteAttribute(key);
      }
    }
    normalized.push(g);
  }

  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error(`[geometryMerge] mergeGeometries returned null for "${label}" (${entries.length} parts)`);
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Small helper to collect static meshes by material and emit 1 merged THREE.Mesh per material.
 */
export class StaticMeshBatcher {
  private buckets = new Map<THREE.Material, MergeEntry[]>();

  public add(geometry: THREE.BufferGeometry, material: THREE.Material, matrix?: THREE.Matrix4, vertexColor?: THREE.Color): void {
    let list = this.buckets.get(material);
    if (!list) {
      list = [];
      this.buckets.set(material, list);
    }
    list.push({ geometry, matrix, vertexColor });
  }

  public addMesh(mesh: THREE.Mesh, vertexColor?: THREE.Color): void {
    mesh.updateMatrix();
    const mat = mesh.material as THREE.Material;
    this.add(mesh.geometry, mat, mesh.matrix, vertexColor);
  }

  public flushInto(target: THREE.Group, labelPrefix = 'batch'): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    let idx = 0;
    for (const [mat, entries] of this.buckets) {
      const geo = mergeNormalizedGeometries(entries, `${labelPrefix}_${idx++}`);
      const m = new THREE.Mesh(geo, mat);
      target.add(m);
      out.push(m);
    }
    this.buckets.clear();
    return out;
  }
}

export interface DisposeObjectOptions {
  disposeTextures?: boolean;
  sharedTextures?: ReadonlySet<THREE.Texture>;
}

const TEX_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'envMap',
] as const;

/**
 * Recursively disposes deduplicated geometries, materials, InstancedMesh buffers,
 * and (when requested) owned material textures that are not in `sharedTextures`.
 */
export function disposeObject3D(root: THREE.Object3D, opts?: DisposeObjectOptions): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const instancedMeshes: THREE.InstancedMesh[] = [];
  const shared = opts?.sharedTextures;

  root.traverse((obj) => {
    const inst = obj as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      instancedMeshes.push(inst);
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        materials.add(m);
        if (opts?.disposeTextures) {
          const rec = m as unknown as Record<string, unknown>;
          for (const slot of TEX_SLOTS) {
            const val = rec[slot];
            if (val && typeof val === 'object' && 'isTexture' in val) {
              const tex = val as THREE.Texture;
              if (!shared?.has(tex)) textures.add(tex);
            }
          }
          const shaderMat = m as THREE.ShaderMaterial;
          if (shaderMat.uniforms) {
            for (const u of Object.values(shaderMat.uniforms)) {
              const val = u?.value;
              if (val && typeof val === 'object' && 'isTexture' in val) {
                const tex = val as THREE.Texture;
                if (!shared?.has(tex)) textures.add(tex);
              }
            }
          }
        }
      }
    }
  });

  for (const inst of instancedMeshes) inst.dispose();
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  for (const t of textures) t.dispose();
  root.clear();
}
