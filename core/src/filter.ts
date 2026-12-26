import type { MacAddress } from './types.ts';

export const NAME_WORD_SUGGESTION_LIMIT = 7;
export const DEVICE_NAME_MAX = 18;

export interface FilterableDevice {
  mac: MacAddress;
  name: string;
  ip: string;
}

export interface DeviceFilter {
  text: string;
}

export interface WordSuggestion {
  word: string;
  weight: number;
}

function nameWords(name: string): string[] {
  return name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
}

function preferredForm(forms: Map<string, number>, key: string): string {
  let best = key;
  let bestCount = -1;
  for (const [form, count] of forms) {
    if (count > bestCount) {
      best = form;
      bestCount = count;
      continue;
    }
    if (count < bestCount) continue;
    const formLower = form === form.toLowerCase();
    const bestLower = best === best.toLowerCase();
    if (formLower && !bestLower) best = form;
  }
  return best;
}

export function nameWordSuggestions(names: string[]): WordSuggestion[] {
  const buckets = new Map<string, { weight: number; forms: Map<string, number> }>();
  for (const name of names) {
    for (const word of nameWords(name)) {
      const key = word.toLowerCase();
      const bucket = buckets.get(key) ?? { weight: 0, forms: new Map<string, number>() };
      bucket.weight += 1;
      bucket.forms.set(word, (bucket.forms.get(word) ?? 0) + 1);
      buckets.set(key, bucket);
    }
  }
  const ranked = [...buckets.entries()]
    .map(([key, bucket]) => ({ word: preferredForm(bucket.forms, key), weight: bucket.weight }))
    .filter((item) => item.weight > 1)
    .sort((a, b) => b.weight - a.weight || a.word.toLowerCase().localeCompare(b.word.toLowerCase()));
  if (ranked.length <= NAME_WORD_SUGGESTION_LIMIT) return ranked;
  const cutoff = ranked[NAME_WORD_SUGGESTION_LIMIT - 1];
  const next = ranked[NAME_WORD_SUGGESTION_LIMIT];
  if (cutoff.weight !== next.weight) return ranked.slice(0, NAME_WORD_SUGGESTION_LIMIT);
  return ranked.filter((item) => item.weight > cutoff.weight);
}

function deviceMatchesWord(device: FilterableDevice, word: string): boolean {
  return (
    device.name.toLowerCase().includes(word) ||
    device.mac.toLowerCase().includes(word) ||
    device.ip.toLowerCase().includes(word)
  );
}

export function filterDevices<T extends FilterableDevice>(devices: T[], filter: DeviceFilter): T[] {
  const words = filter.text.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) return devices;
  return devices.filter((device) => words.every((word) => deviceMatchesWord(device, word)));
}
