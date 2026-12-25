import type { Band } from './types.ts';

export function bandLabel(band: Band | null, active: boolean): Band | null {
  if (!active) return null;
  return band;
}

export function bandCliLabel(band: Band | null, interfaceType: string): string {
  if (band === '2.4') return '2.4 GHz';
  if (band === '5') return '5 GHz';
  if (band === 'LAN') return 'LAN';
  return interfaceType || '-';
}
