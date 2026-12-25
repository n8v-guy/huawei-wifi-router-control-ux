import { RouterError } from './errors.ts';
import type { FilterEntry, MacAddress } from './types.ts';

export interface NamedDevice {
  mac: MacAddress;
  ip: string;
  name: string;
}

export function ensureSelfWhitelisted(input: {
  whitelist: FilterEntry[];
  selfMACs: Set<MacAddress>;
  devices: NamedDevice[];
}): FilterEntry[] {
  if (input.selfMACs.size === 0) {
    throw new RouterError('Cannot turn on whitelist mode: this machine could not be identified by IP or MAC address.');
  }
  const next = [...input.whitelist];
  for (const mac of [...input.selfMACs].sort()) {
    if (next.some((entry) => entry.mac === mac)) continue;
    const device = input.devices.find((item) => item.mac === mac);
    next.push({ mac, name: device?.name || 'This machine' });
  }
  return next;
}

export function dropUnusedSelfEntries(input: {
  whitelist: FilterEntry[];
  selfMACs: Set<MacAddress>;
  hostMACs: Set<MacAddress>;
}): FilterEntry[] {
  return input.whitelist.filter((entry) => {
    if (entry.name !== 'This machine') return true;
    if (input.selfMACs.has(entry.mac)) return true;
    return input.hostMACs.has(entry.mac);
  });
}

export function removeFromWhitelist(input: {
  whitelist: FilterEntry[];
  mac: MacAddress;
  selfMACs: Set<MacAddress>;
  whitelistMode: boolean;
}): FilterEntry[] {
  if (input.whitelistMode && input.selfMACs.has(input.mac)) {
    throw new RouterError('This machine must stay allowed while whitelist mode is on.');
  }
  const next = input.whitelist.filter((entry) => entry.mac !== input.mac);
  if (input.whitelistMode && next.length === 0) {
    throw new RouterError('Keep at least one allowed device while whitelist mode is on.');
  }
  return next;
}
