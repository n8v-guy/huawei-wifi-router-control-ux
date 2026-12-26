import type { Band } from './types.ts';

export function visibleBand(band: Band | null, active: boolean): Band | null {
  if (!active) return null;
  return band;
}
