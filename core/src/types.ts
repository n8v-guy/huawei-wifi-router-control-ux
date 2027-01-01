import { RouterError } from './errors.ts';

export type MacAddress = string & { readonly __brand: 'MacAddress' };

export type Band = '2.4' | '5' | 'LAN' | 'other';

export type FilterPolicy = 'whitelist' | 'blacklist';
export type FilterMode = 'off' | FilterPolicy;

export interface FilterEntry {
  mac: MacAddress;
  name: string;
}

export interface BandFilter {
  frequencyBand: string;
  configKey: 'config2g' | 'config5g';
  id: string;
  enabled: boolean;
  policy: FilterPolicy;
  whitelist: FilterEntry[];
  blacklist: FilterEntry[];
}

export interface RouterDevice {
  mac: MacAddress;
  actualName: string;
  hostName: string;
  ip: string;
  band: Band | null;
  rssi: number | null; // null iff the router omitted rssi
  active: boolean;
  isGuest: boolean;
  upRate: number;
  downRate: number;
  rate: number | null; // null iff the router omitted rate
  rxKBytes: number;
  txKBytes: number;
  associatedSeconds: number | null; // null iff the device is offline or the router omitted duration
  lastConnectedAt: string | null; // null iff the router sent no AccessRecord
  deviceId: string | null; // null iff the router omitted ID
}

export function hasRouterName(d: RouterDevice): boolean {
  return d.actualName !== '' || d.hostName !== '';
}

export function deviceName(d: RouterDevice): string {
  if (d.actualName !== '') return d.actualName;
  if (d.hostName !== '') return d.hostName;
  return 'Unknown device';
}

export function isMAC(value: string): boolean {
  return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(value.toUpperCase());
}

export function parseMac(value: string | undefined): MacAddress {
  const mac = (value ?? '').trim().toUpperCase();
  if (!isMAC(mac)) throw new RouterError('Give a MAC address like AA:BB:CC:DD:EE:FF.');
  return mac as MacAddress;
}

export function parseBand(interfaceType: string): Band | null {
  if (interfaceType === '') return null;
  if (interfaceType === '2.4G' || interfaceType === '2.4GHz') return '2.4';
  if (interfaceType === '5G' || interfaceType === '5GHz') return '5';
  if (interfaceType === 'LAN' || interfaceType === 'Ethernet') return 'LAN';
  return 'other';
}

export function parseFilterPolicy(value: number | null): FilterPolicy {
  if (value === 1) return 'whitelist';
  if (value === 0) return 'blacklist';
  throw new RouterError(`The router reported an unknown MAC filter policy: ${value}.`);
}

export function filterPolicyCode(policy: FilterPolicy): 0 | 1 {
  return policy === 'whitelist' ? 1 : 0;
}

export function unreachable(value: never): never {
  throw new RouterError(`Unhandled value: ${String(value)}`);
}
