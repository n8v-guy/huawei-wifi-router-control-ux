import { RouterError } from './errors.ts';
import { unreachable } from './types.ts';

import type { DeviceView } from './view.ts';

export type SortKey = 'name' | 'band' | 'ip' | 'lastConnection' | 'whitelist';
export type SortDir = 'asc' | 'desc';

export interface DefaultSortDevice {
  active: boolean;
  associatedSeconds: number | null;
  lastConnectedAt: string | null;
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

function compare(a: DeviceView, b: DeviceView, key: SortKey, now: number, tech: boolean): number {
  switch (key) {
    case 'name':
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    case 'band': {
      if (tech) {
        if (!a.active && !b.active) return 0;
        if (!a.active) return 1;
        if (!b.active) return -1;
        return compareRate(a, b);
      }
      if (!a.band && !b.band) return 0;
      if (!a.band) return 1;
      if (!b.band) return -1;
      return a.band.localeCompare(b.band, undefined, { numeric: true });
    }
    case 'ip': {
      const byIP = compareIP(a.ip, b.ip);
      return byIP !== 0 ? byIP : a.mac.localeCompare(b.mac);
    }
    case 'lastConnection': {
      if (tech) {
        if (a.rssi == null && b.rssi == null) return 0;
        if (a.rssi == null) return 1;
        if (b.rssi == null) return -1;
        return a.rssi - b.rssi;
      }
      return compareConnectionNewestFirst(a, b, now);
    }
    case 'whitelist':
      return Number(a.whitelisted) - Number(b.whitelisted);
    default:
      return unreachable(key);
  }
}

export function parseSortKey(value: string | null): SortKey | null {
  if (value === null || value === '') return null;
  if (value === 'name' || value === 'band' || value === 'ip' || value === 'lastConnection' || value === 'whitelist') {
    return value;
  }
  throw new RouterError(`Unknown sort key: ${value}`);
}

export function parseSortDir(value: string | null): SortDir {
  if (value === null || value === '') return 'asc';
  if (value === 'asc' || value === 'desc') return value;
  throw new RouterError(`Unknown sort direction: ${value}`);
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

export function defaultSortDevices<T extends DefaultSortDevice>(devices: T[]): T[] {
  return [...devices].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return compareDuration(a, b);
  });
}

export function sortDevices(devices: DeviceView[], key: SortKey, dir: SortDir, now = Date.now(), tech = false): DeviceView[] {
  const sign = dir === 'desc' ? -1 : 1;
  return devices
    .map((device, index) => ({ device, index }))
    .sort((left, right) => {
      const result = compare(left.device, right.device, key, now, tech);
      if (result !== 0) {
        const missing =
          (key === 'ip' && (!left.device.ip || !right.device.ip)) ||
          (key === 'lastConnection' &&
            (tech
              ? left.device.rssi == null || right.device.rssi == null
              : sortConnectionSeconds(left.device, now) == null || sortConnectionSeconds(right.device, now) == null)) ||
          (key === 'band' && (tech ? !left.device.active || !right.device.active : !left.device.band || !right.device.band));
        const kept = keepMissingLast(result, missing);
        if (kept !== null) return kept;
        return result * sign;
      }
      return left.index - right.index;
    })
    .map((item) => item.device);
}
