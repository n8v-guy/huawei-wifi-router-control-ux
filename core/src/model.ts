import { bandLabel } from './band.ts';
import { loadLastSeen, saveConfig, saveLastSeen, type Config } from './config.ts';
import { RouterError } from './errors.ts';
import { resolveThisMachineMACs } from './identity.ts';
import { readLocalIdentity } from './localnet.ts';
import { RouterClient } from './router.ts';
import { lastConnectionAt, leftoverLastSeen, type LastSeenStore } from './seen.ts';
import type { BandFilter, FilterEntry, FilterPolicy, MacAddress, RouterDevice } from './types.ts';
import { deviceName, filterPolicyCode, hasRouterName } from './types.ts';
import { defaultSortDevices } from './sort.ts';
import { forgetAction } from './forget.ts';
import type { DeviceView, StateView } from './view.ts';
import { dropUnusedSelfEntries, ensureSelfWhitelisted, removeFromWhitelist } from './whitelist.ts';

export type { DeviceView, StateView };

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

type SettingsChange = {
  routerAddress?: string;
  username?: string;
  password?: string;
} & (
  | { routerAddress: string }
  | { username: string }
  | { password: string }
);

export class RouterModel {
  config: Config;
  password: string;
  devices: RouterDevice[] = [];
  whitelist: FilterEntry[] = [];
  blacklist: FilterEntry[] = [];
  whitelistMode = false;
  blacklistMode = false;
  thisMachineMACs: Set<MacAddress> = new Set();
  lastUpdated: Date | null = null;
  note: string | null = null; // null iff no safety guard changed router state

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
    if (typeof input.routerAddress === 'string' && input.routerAddress.trim() !== '') {
      this.config.routerAddress = input.routerAddress.trim();
    }
    if (typeof input.username === 'string') this.config.username = input.username.trim() || 'admin';
    if (typeof input.password === 'string' && input.password !== '') this.setPassword(input.password);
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
      this.whitelistMode = f.length > 0 && f.every((b) => b.enabled && b.policy === 'whitelist');
      this.blacklistMode = f.length > 0 && f.every((b) => b.enabled && b.policy === 'blacklist');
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
    const hostMACs = new Set(this.devices.map((d) => d.mac));
    const cleaned = dropUnusedSelfEntries({
      whitelist: this.whitelist,
      selfMACs: this.thisMachineMACs,
      hostMACs,
    });
    const c = this.makeClient();
    if (cleaned.length !== this.whitelist.length && this.filters.length > 0) {
      const enabled = this.whitelistMode || this.blacklistMode;
      const policy: FilterPolicy = this.whitelistMode ? 'whitelist' : 'blacklist';
      await this.push(c, enabled, policy, cleaned, this.blacklist);
      this.whitelist = cleaned;
    }
    this.note = null;
    if (this.whitelistMode && this.thisMachineMACs.size > 0 && !this.isThisMachineAllowed()) {
      await this.push(c, false, 'whitelist', this.whitelist, this.blacklist);
      this.whitelistMode = false;
      this.note = 'Whitelist mode was on, but this machine was not in the whitelist. The tool turned it off.';
    }
    const leftovers = leftoverLastSeen(
      this.seen,
      this.whitelist.map((entry) => entry.mac),
      hostMACs,
      this.observed,
    );
    const changed = JSON.stringify(leftovers) !== JSON.stringify(this.seen);
    this.seen = leftovers;
    if (changed) saveLastSeen(this.seen);
  }

  isWhitelisted(mac: MacAddress): boolean {
    return this.whitelist.some((e) => e.mac === mac);
  }

  isBlocked(mac: MacAddress): boolean {
    return this.blacklist.some((e) => e.mac === mac);
  }

  isThisMachine(mac: MacAddress): boolean {
    return this.thisMachineMACs.has(mac);
  }

  private isThisMachineAllowed(): boolean {
    return this.whitelist.some((e) => this.thisMachineMACs.has(e.mac));
  }

  hasAccess(d: RouterDevice): boolean {
    if (this.whitelistMode) return this.isWhitelisted(d.mac);
    if (this.blacklistMode) return !this.isBlocked(d.mac);
    return true;
  }

  displayName(d: RouterDevice): string {
    const local = this.config.localNames[d.mac];
    if (local && local !== '') return local;
    return deviceName(d);
  }

  named(mac: MacAddress, device?: RouterDevice): boolean {
    const local = this.config.localNames[mac];
    if (local && local !== '') return true;
    if (device && hasRouterName(device)) return true;
    const listed = this.whitelist.find((e) => e.mac === mac)?.name;
    return !!listed && listed !== '' && listed !== 'Unknown device';
  }

  unsignedSnapshot(): StateView {
    return {
      configured: false,
      routerAddress: this.config.routerAddress,
      username: this.config.username,
      passwordSet: false,
      whitelistMode: false,
      note: null,
      lastUpdated: null,
      thisMachine: [],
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
        band: bandLabel(d.band, d.active),
        rssi: d.active ? d.rssi : null,
        isGuest: d.isGuest,
        upRate: d.active ? d.upRate : 0,
        downRate: d.active ? d.downRate : 0,
        whitelisted: this.isWhitelisted(d.mac),
        thisMachine: this.isThisMachine(d.mac),
      });
    }
    for (const entry of this.whitelist) {
      if (rows.has(entry.mac)) continue;
      rows.set(entry.mac, {
        mac: entry.mac,
        name: this.config.localNames[entry.mac] || entry.name,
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
        whitelisted: true,
        thisMachine: this.isThisMachine(entry.mac),
      });
    }
    return {
      configured: this.configured(),
      routerAddress: this.config.routerAddress,
      username: this.config.username,
      passwordSet: this.password !== '',
      whitelistMode: this.whitelistMode,
      note: this.note,
      lastUpdated: this.lastUpdated ? this.lastUpdated.toISOString() : null,
      thisMachine: [...this.thisMachineMACs].sort(),
      devices: defaultSortDevices([...rows.values()]),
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
        devices: this.devices.map((d) => ({ mac: d.mac, ip: d.ip, name: this.displayName(d) })),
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
    const dev = this.devices.find((d) => d.mac === mac);
    const name =
      (dev ? this.displayName(dev) : '') ||
      this.whitelist.find((e) => e.mac === mac)?.name ||
      this.config.localNames[mac] ||
      mac;
    let wl = [...this.whitelist];
    if (whitelisted) {
      wl = wl.filter((e) => e.mac !== mac);
      wl.push({ mac, name });
    } else {
      wl = removeFromWhitelist({
        whitelist: wl,
        mac,
        selfMACs: this.thisMachineMACs,
        whitelistMode: this.whitelistMode,
      });
    }
    const enabled = this.whitelistMode || this.blacklistMode;
    const policy: FilterPolicy = this.whitelistMode ? 'whitelist' : 'blacklist';
    const c = this.makeClient();
    await this.push(c, enabled, policy, wl, this.blacklist);
    await this.refresh();
    await this.reconcile();
  }

  async setAccess(mac: MacAddress, allow: boolean): Promise<void> {
    if (this.whitelistMode) {
      await this.setWhitelisted(mac, allow);
      return;
    }
    const dev = this.devices.find((d) => d.mac === mac);
    const name =
      (dev ? this.displayName(dev) : '') ||
      this.whitelist.find((e) => e.mac === mac)?.name ||
      this.blacklist.find((e) => e.mac === mac)?.name ||
      this.config.localNames[mac] ||
      mac;
    let bl = [...this.blacklist];
    bl = bl.filter((e) => e.mac !== mac);
    if (!allow) bl.push({ mac, name });
    const enabled = bl.length > 0;
    const c = this.makeClient();
    await this.push(c, enabled, 'blacklist', this.whitelist, bl);
    await this.refresh();
    await this.reconcile();
  }

  async forgetDevice(mac: MacAddress): Promise<void> {
    this.resolveSelf();
    const dev = this.devices.find((d) => d.mac === mac);
    const action = forgetAction({
      inHostList: !!dev,
      inWhitelist: this.isWhitelisted(mac),
      active: dev?.active ?? false,
      thisMachine: this.isThisMachine(mac),
      hostId: dev?.hostId ?? '',
    });
    if (this.isWhitelisted(mac)) {
      const enabled = this.whitelistMode || this.blacklistMode;
      const policy: FilterPolicy = this.whitelistMode ? 'whitelist' : 'blacklist';
      const wl = removeFromWhitelist({
        whitelist: this.whitelist,
        mac,
        selfMACs: this.thisMachineMACs,
        whitelistMode: this.whitelistMode,
      });
      const c = this.makeClient();
      await this.push(c, enabled, policy, wl, this.blacklist);
    }
    if (action === 'delete-host' && dev) await this.makeClient().deleteHost(dev.hostId);
    this.setLocalName(mac, '');
    delete this.seen[mac];
    delete this.observed[mac];
    saveLastSeen(this.seen);
    await this.refresh();
    await this.reconcile();
  }

  setLocalName(mac: MacAddress, name: string): void {
    if (name === '') delete this.config.localNames[mac];
    else this.config.localNames[mac] = name;
    saveConfig(this.config);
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
