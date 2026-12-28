import { RouterError } from './errors.ts';
import { unreachable } from './types.ts';

import type { DeviceView } from './view.ts';

export type SortDir = 'asc' | 'desc';
export type DeviceListView = 'connection' | 'tech';
export type ConnectionSortKey = 'name' | 'band' | 'ip' | 'lastConnection' | 'whitelist';
export type TechSortKey = 'name' | 'rssi' | 'rate' | 'ip' | 'whitelist';

export type SortRequest =
  | { view: 'connection'; key: ConnectionSortKey; dir: SortDir }
  | { view: 'tech'; key: TechSortKey; dir: SortDir };

export interface DefaultSortDevice {
  active: boolean;
  associatedSeconds: number | null;
  lastConnectedAt: string | null;
  whitelisted: boolean;
}

function ipValue(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => Number(part));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function compareIP(a: string, b: string): number {
  const left = ipValue(a);
  const right = ipValue(b);
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  for (let i = 0; i < 4; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

function sortConnectionSeconds(device: DeviceView, now: number): number | null {
  if (device.active) return device.associatedSeconds;
  if (!device.lastConnectedAt) return null;
  const at = Date.parse(device.lastConnectedAt);
  if (Number.isNaN(at)) return null;
  return Math.max(0, (now - at) / 1000);
}

function compareConnectionNewestFirst(a: DeviceView, b: DeviceView, now: number): number {
  const left = sortConnectionSeconds(a, now);
  const right = sortConnectionSeconds(b, now);
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return right - left;
}

function keepMissingLast(result: number, missing: boolean): number | null {
  return missing ? result : null;
}

function compareRate(a: DeviceView, b: DeviceView): number {
  const left = a.downRate + a.upRate;
  const right = b.downRate + b.upRate;
  if (left !== right) return left - right;
  return a.downRate - b.downRate;
}

function compareConnection(a: DeviceView, b: DeviceView, key: ConnectionSortKey, now: number): number {
  switch (key) {
    case 'name':
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    case 'band': {
      if (!a.band && !b.band) return 0;
      if (!a.band) return 1;
      if (!b.band) return -1;
      return a.band.localeCompare(b.band, undefined, { numeric: true });
    }
    case 'ip': {
      const byIP = compareIP(a.ip, b.ip);
      return byIP !== 0 ? byIP : a.mac.localeCompare(b.mac);
    }
    case 'lastConnection':
      return compareConnectionNewestFirst(a, b, now);
    case 'whitelist':
      return Number(a.whitelisted) - Number(b.whitelisted);
    default:
      return unreachable(key);
  }
}

function compareTech(a: DeviceView, b: DeviceView, key: TechSortKey): number {
  switch (key) {
    case 'name':
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    case 'rate': {
      if (!a.active && !b.active) return 0;
      if (!a.active) return 1;
      if (!b.active) return -1;
      return compareRate(a, b);
    }
    case 'ip': {
      const byIP = compareIP(a.ip, b.ip);
      return byIP !== 0 ? byIP : a.mac.localeCompare(b.mac);
    }
    case 'rssi': {
      if (a.rssi == null && b.rssi == null) return 0;
      if (a.rssi == null) return 1;
      if (b.rssi == null) return -1;
      return a.rssi - b.rssi;
    }
    case 'whitelist':
      return Number(a.whitelisted) - Number(b.whitelisted);
    default:
      return unreachable(key);
  }
}

function compare(a: DeviceView, b: DeviceView, request: SortRequest, now: number): number {
  switch (request.view) {
    case 'connection':
      return compareConnection(a, b, request.key, now);
    case 'tech':
      return compareTech(a, b, request.key);
    default:
      return unreachable(request);
  }
}

function missingForSort(device: DeviceView, request: SortRequest, now: number): boolean {
  if (request.view === 'connection') {
    const key = request.key;
    switch (key) {
      case 'ip':
        return !device.ip;
      case 'lastConnection':
        return sortConnectionSeconds(device, now) == null;
      case 'band':
        return !device.band;
      case 'name':
      case 'whitelist':
        return false;
      default:
        return unreachable(key);
    }
  }
  const key = request.key;
  switch (key) {
    case 'ip':
      return !device.ip;
    case 'rssi':
      return device.rssi == null;
    case 'rate':
      return !device.active;
    case 'name':
    case 'whitelist':
      return false;
    default:
      return unreachable(key);
  }
}

export function parseDeviceListView(tech: string | null): DeviceListView {
  return tech === '1' ? 'tech' : 'connection';
}

export function parseSortDir(value: string | null): SortDir {
  if (value === null || value === '') return 'asc';
  if (value === 'asc' || value === 'desc') return value;
  throw new RouterError(`Unknown sort direction: ${value}`);
}

export function parseSortRequest(view: DeviceListView, key: string | null, dir: string | null): SortRequest | null {
  if (key === null || key === '') return null;
  const parsedDir = parseSortDir(dir);
  if (view === 'tech') {
    if (key === 'name' || key === 'rssi' || key === 'rate' || key === 'ip' || key === 'whitelist') {
      return { view, key, dir: parsedDir };
    }
  } else if (key === 'name' || key === 'band' || key === 'ip' || key === 'lastConnection' || key === 'whitelist') {
    return { view, key, dir: parsedDir };
  }
  throw new RouterError(`Unknown sort key: ${key}`);
}

function compareDuration(a: DefaultSortDevice, b: DefaultSortDevice): number {
  if (a.associatedSeconds != null || b.associatedSeconds != null) {
    if (a.associatedSeconds == null) return 1;
    if (b.associatedSeconds == null) return -1;
    return a.associatedSeconds - b.associatedSeconds;
  }
  if (!a.lastConnectedAt && !b.lastConnectedAt) return 0;
  if (!a.lastConnectedAt) return 1;
  if (!b.lastConnectedAt) return -1;
  return b.lastConnectedAt.localeCompare(a.lastConnectedAt);
}

export function defaultSortDevices<T extends DefaultSortDevice>(devices: T[], whitelistMode = false): T[] {
  return [...devices].sort((a, b) => {
    if (whitelistMode && a.whitelisted !== b.whitelisted) return a.whitelisted ? 1 : -1;
    if (a.active !== b.active) return a.active ? -1 : 1;
    return compareDuration(a, b);
  });
}

export function sortDevices(devices: DeviceView[], request: SortRequest, now = Date.now(), whitelistMode = false): DeviceView[] {
  const sign = request.dir === 'desc' ? -1 : 1;
  return devices
    .map((device, index) => ({ device, index }))
    .sort((left, right) => {
      if (whitelistMode && request.key !== 'whitelist' && left.device.whitelisted !== right.device.whitelisted) {
        return left.device.whitelisted ? 1 : -1;
      }
      const result = compare(left.device, right.device, request, now);
      if (result !== 0) {
        const missing = missingForSort(left.device, request, now) || missingForSort(right.device, request, now);
        const kept = keepMissingLast(result, missing);
        if (kept !== null) return kept;
        return result * sign;
      }
      return left.index - right.index;
    })
    .map((item) => item.device);
}
