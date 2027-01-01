import { visibleBand } from './band.ts';
import { loadLastSeen, saveConfig, saveLastSeen, type Config } from './config.ts';
import { RouterError } from './errors.ts';
import { resolveThisMachineMACs } from './identity.ts';
import { readLocalIdentity } from './localnet.ts';
import { RouterClient } from './router.ts';
import { lastConnectionAt, leftoverLastSeen, type LastSeenStore } from './seen.ts';
import type { BandFilter, FilterEntry, FilterMode, FilterPolicy, MacAddress, RouterDevice } from './types.ts';
import { deviceName, filterPolicyCode, hasRouterName } from './types.ts';
import { forgetAction } from './forget.ts';
import { DEVICE_NAME_MAX } from './filter.ts';
import type { DeviceView, StateView } from './view.ts';
import { ensureSelfWhitelisted, removeFromWhitelist } from './whitelist.ts';

function uniqueFilterEntries(filters: BandFilter[], pick: (b: BandFilter) => FilterEntry[]): FilterEntry[] {
  const out: FilterEntry[] = [];
  for (const band of filters) {
    for (const e of pick(band)) {
      if (!out.some((x) => x.mac === e.mac)) {
        out.push({ mac: e.mac, name: e.name === '' ? 'Unknown device' : e.name });
      }
    }
  }
  return out;
}

export type SettingsChange = {
  routerAddress: string;
  username: string;
  password: string; // empty iff leave the current password unchanged
};

export class RouterModel {
  config: Config;
  password: string;
  lastUpdated: Date | null = null;
  private devices: RouterDevice[] = [];
  private whitelist: FilterEntry[] = [];
  private blacklist: FilterEntry[] = [];
  private filterMode: FilterMode = 'off';
  private thisMachineMACs: Set<MacAddress> = new Set();
  private safetyNote: string | null = null; // null iff no safety guard changed router state

  private filters: BandFilter[] = [];
  private client: RouterClient | null = null;
  private clientKey = '';
  private busy = false;
  private seen: LastSeenStore = loadLastSeen();
  private observed: LastSeenStore = {};

  constructor(config: Config, password: string) {
    this.config = config;
    this.password = password;
  }

  configured(): boolean {
    return this.config.routerAddress.trim() !== '' && this.password !== '';
  }

  applySettings(input: SettingsChange): void {
    if (input.routerAddress.trim() !== '') {
      this.config.routerAddress = input.routerAddress.trim();
    }
    this.config.username = input.username.trim() || 'admin';
    if (input.password !== '') this.setPassword(input.password);
    const previous = this.client;
    this.client = null;
    this.clientKey = '';
    if (previous) void previous.logout();
    saveConfig(this.config);
  }

  setPassword(password: string): void {
    if (this.password === password) return;
    const previous = this.client;
    this.password = password;
    this.client = null;
    this.clientKey = '';
    if (previous) void previous.logout();
  }

  async close(): Promise<void> {
    if (this.client) await this.client.logout();
    this.client = null;
    this.clientKey = '';
  }

  private makeClient(): RouterClient {
    const key = `${this.config.routerAddress}|${this.config.username}|${this.password}`;
    if (!this.client || this.clientKey !== key) {
      this.client = new RouterClient({
        routerAddress: this.config.routerAddress,
        username: this.config.username,
        password: this.password,
      });
      this.clientKey = key;
    }
    return this.client;
  }

  private resolveSelf(): void {
    const identity = readLocalIdentity();
    this.thisMachineMACs = resolveThisMachineMACs({
      liveMACs: identity.liveMACs,
      localIPs: identity.localIPs,
      devices: this.devices,
    });
  }

  async refresh(): Promise<RouterDevice[]> {
    if (this.busy) throw new RouterError('A router refresh is already running.');
    this.busy = true;
    try {
      const c = this.makeClient();
      const devs = await c.fetchDevices();
      const f = await c.fetchFilters();
      this.devices = devs;
      this.resolveSelf();
      this.filters = f;
      this.whitelist = uniqueFilterEntries(f, (b) => b.whitelist);
      this.blacklist = uniqueFilterEntries(f, (b) => b.blacklist);
      this.filterMode = 'off';
      if (f.length > 0 && f.every((b) => b.enabled && b.policy === 'whitelist')) this.filterMode = 'whitelist';
      else if (f.length > 0 && f.every((b) => b.enabled && b.policy === 'blacklist')) this.filterMode = 'blacklist';
      const now = new Date();
      for (const device of this.devices) {
        const at = lastConnectionAt(device, now);
        if (at) this.observed[device.mac] = at;
      }
      this.lastUpdated = now;
      return devs;
    } finally {
      this.busy = false;
    }
  }

  async reconcile(): Promise<void> {
    this.resolveSelf();
    const deviceMACs = new Set(this.devices.map((d) => d.mac));
    const c = this.makeClient();
    this.safetyNote = null;
    if (this.filterMode === 'whitelist' && this.thisMachineMACs.size > 0 && !this.isThisMachineAllowed()) {
      await this.push(c, false, 'whitelist', this.whitelist, this.blacklist);
      this.filterMode = 'off';
      this.safetyNote = 'Whitelist mode was on, but this machine was not in the whitelist. The tool turned it off.';
    }
    const leftovers = leftoverLastSeen(
      this.seen,
      this.whitelist.map((entry) => entry.mac),
      deviceMACs,
      this.observed,
    );
    const changed = JSON.stringify(leftovers) !== JSON.stringify(this.seen);
    this.seen = leftovers;
    if (changed) saveLastSeen(this.seen);
  }

  private isWhitelisted(mac: MacAddress): boolean {
    return this.whitelist.some((e) => e.mac === mac);
  }

  private isThisMachine(mac: MacAddress): boolean {
    return this.thisMachineMACs.has(mac);
  }

  private isThisMachineAllowed(): boolean {
    return this.whitelist.some((e) => this.thisMachineMACs.has(e.mac));
  }

  private displayName(d: RouterDevice): string {
    return deviceName(d);
  }

  private named(mac: MacAddress, device?: RouterDevice): boolean {
    if (device && hasRouterName(device)) return true;
    const listed = this.whitelist.find((e) => e.mac === mac)?.name;
    return !!listed && listed !== '' && listed !== 'Unknown device';
  }

  private filterEntryName(mac: MacAddress): string {
    const dev = this.devices.find((d) => d.mac === mac);
    return (
      (dev ? this.displayName(dev) : '') ||
      this.whitelist.find((e) => e.mac === mac)?.name ||
      this.blacklist.find((e) => e.mac === mac)?.name ||
      mac
    );
  }

  signedOutSnapshot(): StateView {
    return {
      configured: false,
      routerAddress: this.config.routerAddress,
      username: this.config.username,
      whitelistMode: false,
      safetyNote: null,
      devices: [],
      suggestions: [],
    };
  }

  snapshot(): StateView {
    const now = this.lastUpdated ?? new Date();
    const rows = new Map<string, DeviceView>();
    for (const d of this.devices) {
      rows.set(d.mac, {
        mac: d.mac,
        name: this.displayName(d),
        named: this.named(d.mac, d),
        ip: d.ip === '--' ? '' : d.ip,
        active: d.active,
        lastConnectedAt: lastConnectionAt(d, now),
        associatedSeconds: d.active ? d.associatedSeconds : null,
        band: visibleBand(d.band, d.active),
        rssi: d.active ? d.rssi : null,
        isGuest: d.isGuest,
        upRate: d.active ? d.upRate : 0,
        downRate: d.active ? d.downRate : 0,
        rate: d.active ? d.rate : null,
        rxKBytes: d.rxKBytes,
        txKBytes: d.txKBytes,
        whitelisted: this.isWhitelisted(d.mac),
        thisMachine: this.isThisMachine(d.mac),
      });
    }
    for (const entry of this.whitelist) {
      if (rows.has(entry.mac)) continue;
      rows.set(entry.mac, {
        mac: entry.mac,
        name: entry.name,
        named: this.named(entry.mac),
        ip: '',
        active: false,
        lastConnectedAt: this.seen[entry.mac] ?? this.observed[entry.mac] ?? null,
        associatedSeconds: null,
        band: null,
        rssi: null,
        isGuest: false,
        upRate: 0,
        downRate: 0,
        rate: null,
        rxKBytes: 0,
        txKBytes: 0,
        whitelisted: true,
        thisMachine: this.isThisMachine(entry.mac),
      });
    }
    return {
      configured: this.configured(),
      routerAddress: this.config.routerAddress,
      username: this.config.username,
      whitelistMode: this.filterMode === 'whitelist',
      safetyNote: this.safetyNote,
      devices: [...rows.values()],
      suggestions: [],
    };
  }

  async setWhitelistMode(on: boolean): Promise<void> {
    this.resolveSelf();
    let wl = [...this.whitelist];
    if (on) {
      wl = ensureSelfWhitelisted({
        whitelist: wl,
        selfMACs: this.thisMachineMACs,
        devices: this.devices.map((d) => ({ mac: d.mac, name: this.displayName(d) })),
      });
    }
    if (on && wl.length === 0) {
      throw new RouterError('Allow at least one device before you turn on whitelist mode.');
    }
    const c = this.makeClient();
    const blockOn = !on && this.blacklist.length > 0;
    await this.push(c, on || blockOn, on ? 'whitelist' : 'blacklist', wl, this.blacklist);
    await this.refresh();
    await this.reconcile();
  }

  async setWhitelisted(mac: MacAddress, whitelisted: boolean): Promise<void> {
    this.resolveSelf();
    const name = this.filterEntryName(mac);
    let wl = [...this.whitelist];
    if (whitelisted) {
      wl = wl.filter((e) => e.mac !== mac);
      wl.push({ mac, name });
    } else {
      wl = removeFromWhitelist({
        whitelist: wl,
        mac,
        selfMACs: this.thisMachineMACs,
        whitelistMode: this.filterMode === 'whitelist',
      });
    }
    const enabled = this.filterMode !== 'off';
    const policy: FilterPolicy = this.filterMode === 'whitelist' ? 'whitelist' : 'blacklist';
    const c = this.makeClient();
    await this.push(c, enabled, policy, wl, this.blacklist);
    await this.refresh();
    await this.reconcile();
  }

  async forgetDevice(mac: MacAddress): Promise<void> {
    this.resolveSelf();
    const dev = this.devices.find((d) => d.mac === mac);
    const action = forgetAction({
      inDeviceList: !!dev,
      inWhitelist: this.isWhitelisted(mac),
      active: dev?.active ?? false,
      thisMachine: this.isThisMachine(mac),
      deviceId: dev?.deviceId ?? null,
    });
    if (this.isWhitelisted(mac)) {
      const enabled = this.filterMode !== 'off';
      const policy: FilterPolicy = this.filterMode === 'whitelist' ? 'whitelist' : 'blacklist';
      const wl = removeFromWhitelist({
        whitelist: this.whitelist,
        mac,
        selfMACs: this.thisMachineMACs,
        whitelistMode: this.filterMode === 'whitelist',
      });
      const c = this.makeClient();
      await this.push(c, enabled, policy, wl, this.blacklist);
    }
    if (action === 'delete-device' && dev?.deviceId) await this.makeClient().deleteHost(dev.deviceId);
    delete this.seen[mac];
    delete this.observed[mac];
    saveLastSeen(this.seen);
    await this.refresh();
    await this.reconcile();
  }

  async setDeviceName(mac: MacAddress, name: string): Promise<void> {
    const trimmed = name.trim();
    if (trimmed.length > DEVICE_NAME_MAX) {
      throw new RouterError(`Device names can be at most ${DEVICE_NAME_MAX} characters.`);
    }
    const device = this.devices.find((d) => d.mac === mac);
    if (!device) throw new RouterError('That device is not in the router device list.');
    if (device.deviceId === null || device.deviceId.trim() === '') {
      throw new RouterError('The router did not give a device id for this device.');
    }
    await this.makeClient().setDeviceName(device.deviceId, trimmed);
    await this.refresh();
  }

  private async push(
    c: RouterClient,
    enabled: boolean,
    policy: FilterPolicy,
    whitelist: FilterEntry[],
    blacklist: FilterEntry[],
  ): Promise<void> {
    if (this.filters.length === 0) {
      throw new RouterError('The router does not report Wi-Fi access control settings.');
    }
    const payload: Record<string, unknown> = {};
    for (const band of this.filters) {
      payload[band.configKey] = {
        MACAddressControlEnabled: enabled,
        WMacFilters: whitelist.map((e) => ({ MACAddress: e.mac, HostName: e.name })),
        ID: band.id,
        MacFilterPolicy: filterPolicyCode(policy),
        BMacFilters: blacklist.map((e) => ({ MACAddress: e.mac, HostName: e.name })),
        FrequencyBand: band.frequencyBand,
      };
    }
    await c.postFilter(payload);
  }
}
