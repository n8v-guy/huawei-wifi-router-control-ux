import type { MacAddress } from './types.ts';

export type LastSeenStore = Record<string, string>;

export interface SeenDevice {
  mac: MacAddress;
  active: boolean;
  lastConnectedAt: string | null; // null iff the router sent no AccessRecord
}

export function lastConnectionAt(device: SeenDevice, now: Date): string | null {
  if (device.active) return now.toISOString();
  return device.lastConnectedAt;
}

export function leftoverLastSeen(
  store: LastSeenStore,
  whitelistMACs: Iterable<string>,
  hostMACs: Set<string>,
  observed: LastSeenStore,
): LastSeenStore {
  const next: LastSeenStore = {};
  for (const mac of whitelistMACs) {
    if (hostMACs.has(mac)) continue;
    const value = observed[mac] ?? store[mac];
    if (value) next[mac] = value;
  }
  return next;
}
