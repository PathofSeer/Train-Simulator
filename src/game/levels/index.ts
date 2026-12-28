import type { LevelDef } from '../levelTypes';
import { GLENMORE_STOPPER } from './glenmoreStopper';
import { PEAT_MOOR_RUN } from './peatMoorRun';
import { SPIRAL_ASCENT } from './spiralAscent';
import { SUMMIT_DESCENT } from './summitDescent';
import { HARBOUR_LOOP } from './harbourLoop';

export { GLENMORE_STOPPER, PEAT_MOOR_RUN, SPIRAL_ASCENT, SUMMIT_DESCENT, HARBOUR_LOOP };

export const FULL_LEVEL_CATALOG: LevelDef[] = [
  GLENMORE_STOPPER,
  PEAT_MOOR_RUN,
  SPIRAL_ASCENT,
  SUMMIT_DESCENT,
  HARBOUR_LOOP,
];

export function getFullLevelById(id: string): LevelDef | undefined {
  return FULL_LEVEL_CATALOG.find((l) => l.id === id);
}

export function getNextFullLevel(currentLevelId: string): LevelDef | null {
  const idx = FULL_LEVEL_CATALOG.findIndex((l) => l.id === currentLevelId);
  if (idx < 0 || idx >= FULL_LEVEL_CATALOG.length - 1) return null;
  return FULL_LEVEL_CATALOG[idx + 1];
}
