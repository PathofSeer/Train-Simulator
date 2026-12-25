export type QualityTierId = 'high' | 'medium' | 'low' | 'mobile';

export interface QualityPreset {
  id: QualityTierId;
  label: string;
  maxPixelRatio: number;
  antialias: boolean;
  terrainChunkViewDist: number;
  terrainHighLodDist: number;
  terrainMidLodDist: number;
  terrainHighSegs: number;
  terrainMidSegs: number;
  terrainLowSegs: number;
  treesPerChunk: number;
  rocksPerChunk: number;
  fogDensity: number;
  cameraFar: number;
}

export const QUALITY_PRESETS: Record<QualityTierId, QualityPreset> = {
  high: {
    id: 'high',
    label: 'High (60 FPS)',
    maxPixelRatio: 2.0,
    antialias: true,
    terrainChunkViewDist: 3, // 7x7 chunks of 512m => ~3.6 km radius
    terrainHighLodDist: 650,
    terrainMidLodDist: 1450,
    terrainHighSegs: 40,
    terrainMidSegs: 20,
    terrainLowSegs: 10,
    treesPerChunk: 58,
    rocksPerChunk: 14,
    fogDensity: 0.00048,
    cameraFar: 4200,
  },
  medium: {
    id: 'medium',
    label: 'Medium (60 FPS)',
    maxPixelRatio: 1.5,
    antialias: true,
    terrainChunkViewDist: 3,
    terrainHighLodDist: 520,
    terrainMidLodDist: 1200,
    terrainHighSegs: 32,
    terrainMidSegs: 16,
    terrainLowSegs: 8,
    treesPerChunk: 38,
    rocksPerChunk: 10,
    fogDensity: 0.00055,
    cameraFar: 3600,
  },
  low: {
    id: 'low',
    label: 'Low (Battery)',
    maxPixelRatio: 1.25,
    antialias: false,
    terrainChunkViewDist: 2,
    terrainHighLodDist: 420,
    terrainMidLodDist: 980,
    terrainHighSegs: 24,
    terrainMidSegs: 12,
    terrainLowSegs: 6,
    treesPerChunk: 22,
    rocksPerChunk: 6,
    fogDensity: 0.00068,
    cameraFar: 2800,
  },
  mobile: {
    id: 'mobile',
    label: 'Mobile (30 FPS)',
    maxPixelRatio: 1.25,
    antialias: false,
    terrainChunkViewDist: 2,
    terrainHighLodDist: 380,
    terrainMidLodDist: 920,
    terrainHighSegs: 24,
    terrainMidSegs: 12,
    terrainLowSegs: 6,
    treesPerChunk: 20,
    rocksPerChunk: 6,
    fogDensity: 0.00072,
    cameraFar: 2600,
  },
};

export function detectIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return coarse || window.innerWidth < 768;
}

export function detectDefaultQuality(): QualityTierId {
  if (detectIsMobile()) return 'mobile';
  const cores = navigator.hardwareConcurrency || 4;
  if (cores >= 8) return 'high';
  if (cores >= 4) return 'medium';
  return 'low';
}
