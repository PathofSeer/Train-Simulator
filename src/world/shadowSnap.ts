import * as THREE from 'three';

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const ALT_UP = new THREE.Vector3(0, 0, 1);
const lightDir = new THREE.Vector3();
const lightRight = new THREE.Vector3();
const lightUp = new THREE.Vector3();

/**
 * Snaps an orthographic directional-light target in light space to shadow-map texel increments
 * to eliminate shadow-edge shimmer/crawl while moving (zero per-frame allocations).
 */
export function snapShadowTargetToTexelGrid(
  rawTarget: THREE.Vector3,
  sunDir: THREE.Vector3,
  frustumHalfExtent: number,
  mapSize: number,
  out: THREE.Vector3
): THREE.Vector3 {
  if (mapSize <= 0 || frustumHalfExtent <= 0) {
    return out.copy(rawTarget);
  }
  lightDir.copy(sunDir).normalize();
  const refUp = Math.abs(lightDir.y) > 0.99 ? ALT_UP : WORLD_UP;
  lightRight.crossVectors(refUp, lightDir).normalize();
  lightUp.crossVectors(lightDir, lightRight).normalize();

  const texelWorldSize = (frustumHalfExtent * 2) / mapSize;
  const rx = rawTarget.dot(lightRight);
  const uy = rawTarget.dot(lightUp);
  const dz = rawTarget.dot(lightDir);

  const snappedX = Math.round(rx / texelWorldSize) * texelWorldSize;
  const snappedY = Math.round(uy / texelWorldSize) * texelWorldSize;

  return out
    .set(0, 0, 0)
    .addScaledVector(lightRight, snappedX)
    .addScaledVector(lightUp, snappedY)
    .addScaledVector(lightDir, dz);
}
