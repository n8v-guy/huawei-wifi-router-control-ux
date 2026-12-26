import type { Band, MacAddress } from './types.ts';
import type { WordSuggestion } from './filter.ts';

export interface DeviceView {
  mac: MacAddress;
  name: string;
  named: boolean;
  ip: string;
  active: boolean;
  lastConnectedAt: string | null; // null iff no AccessRecord and no leftover whitelist time
  associatedSeconds: number | null; // null iff the device is offline or duration is unknown
  band: Band | null; // null iff the device is offline or the router sent no band
  rssi: number | null; // null iff the device is offline or the router omitted rssi
  isGuest: boolean;
  upRate: number;
  downRate: number;
  whitelisted: boolean;
  thisMachine: boolean;
}

export interface StateView {
  configured: boolean;
  routerAddress: string;
  username: string;
  passwordSet: boolean;
  whitelistMode: boolean;
  safetyNote: string | null; // null iff no safety guard changed router state
  lastUpdated: string | null; // null iff the model has not refreshed yet
  thisMachine: MacAddress[];
  devices: DeviceView[];
  suggestions: WordSuggestion[];
}
