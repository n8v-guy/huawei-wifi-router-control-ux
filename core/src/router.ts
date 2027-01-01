import { accessRecordAt, connectionSeconds } from './duration.ts';
import { RouterError } from './errors.ts';
import { parseJson } from './json.ts';
import { deleteHostBody } from './remove.ts';
import {
  parseBand,
  parseFilterPolicy,
  parseMac,
  type BandFilter,
  type FilterEntry,
  type RouterDevice,
} from './types.ts';

const encoder = new TextEncoder();
const REQUEST_TIMEOUT_MS = 6000;

function toHex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

function fromHex(s: string): Uint8Array {
  if (s.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(s)) {
    throw new RouterError('The router login salt was not valid hex.');
  }
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function buf(b: Uint8Array): BufferSource {
  return b as unknown as BufferSource;
}

async function hmacSha256(key: Uint8Array, message: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, buf(message));
  return new Uint8Array(sig);
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: buf(salt), iterations: Math.max(iterations, 1) },
    k,
    256,
  );
  return new Uint8Array(bits);
}

export async function clientProof(
  password: string,
  salt: string,
  iterations: number,
  firstNonce: string,
  serverNonce: string,
): Promise<string> {
  const salted = await pbkdf2(password, fromHex(salt), iterations);
  // Huawei uses the key "Client Key" (with a space) here.
  const clientKey = await hmacSha256(encoder.encode('Client Key'), salted);
  const storedKey = new Uint8Array(await crypto.subtle.digest('SHA-256', buf(clientKey)));
  const authMessage = encoder.encode(`${firstNonce},${serverNonce},${serverNonce}`);
  const signature = await hmacSha256(authMessage, storedKey);
  const proof = clientKey.map((b, i) => b ^ signature[i]);
  return toHex(proof);
}

function nonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

function int(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

function parseRouterJson(text: string): unknown {
  return parseJson(text, 'The router returned a response that was not JSON.');
}

function readSetCookies(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === 'function') return h.getSetCookie();
  const all = res.headers.get('set-cookie');
  return all ? all.split(/,(?=\s*[A-Za-z0-9_-]+=)/) : [];
}

function parseDevice(d: unknown, now: Date): RouterDevice {
  if (typeof d !== 'object' || d === null) throw new RouterError('The router returned a device entry that was not an object.');
  const o = d as Record<string, unknown>;
  if (typeof o['MACAddress'] !== 'string' || o['MACAddress'] === '') {
    throw new RouterError('The router returned a device without a MAC address.');
  }
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const deviceId = str(o['ID']);
  return {
    mac: parseMac(o['MACAddress']),
    actualName: str(o['ActualName']),
    hostName: str(o['HostName']),
    ip: str(o['IPAddress']),
    band: parseBand(str(o['InterfaceType'])),
    rssi: int(o['rssi']),
    active: o['Active'] === true || o['Active'] === 1 || o['Active'] === '1',
    isGuest: o['IsGuest'] === true,
    upRate: int(o['UpRate']) ?? 0,
    downRate: int(o['DownRate']) ?? 0,
    rate: int(o['rate']),
    rxKBytes: int(o['RxKBytes']) ?? 0,
    txKBytes: int(o['TxKBytes']) ?? 0,
    associatedSeconds: connectionSeconds(o, now),
    lastConnectedAt: accessRecordAt(o['AccessRecord'])?.toISOString() ?? null,
    deviceId: deviceId === '' ? null : deviceId,
  };
}

function parseEntries(value: unknown): FilterEntry[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new RouterError('The router returned a MAC filter list that was not an array.');
  const out: FilterEntry[] = [];
  for (const e of value) {
    if (typeof e !== 'object' || e === null) throw new RouterError('The router returned a MAC filter entry that was not an object.');
    const o = e as Record<string, unknown>;
    if (typeof o['MACAddress'] !== 'string' || o['MACAddress'] === '') {
      throw new RouterError('The router returned a MAC filter entry without a MAC address.');
    }
    out.push({ mac: parseMac(o['MACAddress']), name: typeof o['HostName'] === 'string' ? o['HostName'] : '' });
  }
  return out;
}

function parseBandFilter(d: unknown): BandFilter {
  if (typeof d !== 'object' || d === null) throw new RouterError('The router returned a band filter that was not an object.');
  const o = d as Record<string, unknown>;
  if (typeof o['FrequencyBand'] !== 'string') throw new RouterError('The router returned a band filter without FrequencyBand.');
  const frequencyBand = o['FrequencyBand'];
  const band = parseBand(frequencyBand);
  if (band === null) throw new RouterError('The router returned a band filter without FrequencyBand.');
  return {
    frequencyBand,
    configKey: frequencyBand === '5GHz' || frequencyBand === '5G' ? 'config5g' : 'config2g',
    id: typeof o['ID'] === 'string' ? o['ID'] : '',
    enabled: o['MACAddressControlEnabled'] === true,
    policy: parseFilterPolicy(int(o['MacFilterPolicy'])),
    whitelist: parseEntries(o['WMACAddresses']),
    blacklist: parseEntries(o['BMACAddresses']),
  };
}

export interface ClientOptions {
  routerAddress: string;
  username: string;
  password: string;
}

export class RouterClient {
  private base: string;
  private username: string;
  private password: string;
  private sessionCookie = '';
  private csrfParam = '';
  private csrfToken = '';
  private loggedIn = false;
  private loginWait: Promise<void> | null = null;

  constructor(o: ClientOptions) {
    const address = o.routerAddress.trim();
    this.base = `http://${address}:80`;
    const name = o.username.trim();
    this.username = name === '' ? 'admin' : name;
    this.password = o.password;
  }

  async fetchDevices(): Promise<RouterDevice[]> {
    const res = await this.request('GET', 'api/system/HostInfo', null);
    if (!Array.isArray(res)) throw new RouterError('The router returned a device list that was not an array.');
    const now = new Date();
    return res.map((d) => parseDevice(d, now));
  }

  async fetchFilters(): Promise<BandFilter[]> {
    const res = await this.request('GET', 'api/ntwk/wlanfilterenhance', null);
    if (!Array.isArray(res)) throw new RouterError('The router returned Wi-Fi access control settings that were not an array.');
    return res.map((d) => parseBandFilter(d));
  }

  async postFilter(payload: Record<string, unknown>): Promise<void> {
    await this.request('POST', 'api/ntwk/wlanfilterenhance', { data: payload });
  }

  async deleteHost(id: string): Promise<void> {
    await this.request('POST', 'api/system/HostInfo', deleteHostBody(id));
  }

  async setDeviceName(id: string, name: string): Promise<void> {
    await this.request('POST', 'api/system/changedevicename', {
      action: 'update',
      data: [{ ActualName: name, ID: id }],
    });
  }

  private async send(method: string, path: string, body?: string): Promise<{ status: number; text: string }> {
    const headers: Record<string, string> = {};
    if (this.sessionCookie !== '') headers['Cookie'] = this.sessionCookie;
    if (body !== undefined) headers['Content-Type'] = 'text/plain; charset=utf-8';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${this.base}/${path}`, { method, headers, body, signal: ctrl.signal, cache: 'no-store' });
    } catch (e) {
      throw new RouterError(`Cannot reach the router at ${this.base}. ${(e as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
    for (const c of readSetCookies(res)) {
      const m = /^SessionID_R3=([^;]+)/.exec(c);
      if (m) this.sessionCookie = `SessionID_R3=${m[1]}`;
    }
    const text = await res.text();
    return { status: res.status, text };
  }

  private csrf(): Record<string, string> {
    return { csrf_param: this.csrfParam, csrf_token: this.csrfToken };
  }

  private takeCSRF(json: unknown): void {
    if (typeof json !== 'object' || json === null) return;
    const d = json as Record<string, unknown>;
    if (typeof d['csrf_param'] === 'string' && typeof d['csrf_token'] === 'string') {
      this.csrfParam = d['csrf_param'];
      this.csrfToken = d['csrf_token'];
    }
  }

  private isCSRFError(json: unknown): boolean {
    return typeof json === 'object' && json !== null && (json as Record<string, unknown>)['csrf'] === 'Menu.csrf_err';
  }

  private checkError(json: unknown): void {
    if (typeof json !== 'object' || json === null) return;
    const d = json as Record<string, unknown>;
    const err = int(d['err']);
    if (err !== null && err !== 0) {
      const cat = typeof d['errorCategory'] === 'string' ? d['errorCategory'] : '';
      if (cat === 'user_pass_err') throw new RouterError('Wrong router user name or password.', 'auth');
      if (cat === 'Too_Many_user') {
        throw new RouterError(
          'The router already has its admin sessions full. Close the Huawei admin page if it is open, wait about a minute, then refresh.',
          'temporary',
        );
      }
      if (cat.startsWith('Three_time_err')) {
        const wait = int(d['waitTime']) ?? 1;
        throw new RouterError(
          `Too many failed logins. The router is locked for about ${wait} minute(s). Wait and try again.`,
          'locked',
        );
      }
      throw new RouterError(`Router error ${err} ${cat}`);
    }
    const code = int(d['errcode']);
    if (code !== null && code !== 0) {
      const csrf = typeof d['csrf'] === 'string' ? d['csrf'] : '';
      if (csrf === 'Menu.csrf_err') throw new RouterError('Router error 1 Menu.csrf_err', 'csrf');
      throw new RouterError(`Router error ${code} ${csrf}`);
    }
  }

  async logout(): Promise<void> {
    if (!this.loggedIn && this.sessionCookie === '') return;
    await this.bestEffortLogout();
    this.loggedIn = false;
    this.sessionCookie = '';
    this.csrfParam = '';
    this.csrfToken = '';
  }

  private async bestEffortLogout(): Promise<void> {
    try {
      await this.send('POST', 'api/system/user_logout', JSON.stringify({ csrf: this.csrf(), data: {} }));
    } catch {
      return;
    }
  }

  async login(): Promise<void> {
    if (this.loginWait) return this.loginWait;
    this.loginWait = this.loginFresh().finally(() => {
      this.loginWait = null;
    });
    return this.loginWait;
  }

  private async loginFresh(): Promise<void> {
    if (this.loggedIn || this.sessionCookie !== '') await this.logout();
    this.loggedIn = false;
    this.sessionCookie = '';
    this.csrfParam = '';
    this.csrfToken = '';
    await this.loginOnce();
  }

  private async openLoginPage(): Promise<void> {
    const page = await this.send('GET', 'html/index.html');
    const p = /name="csrf_param" content="([^"]+)"/.exec(page.text)?.[1];
    const t = /name="csrf_token" content="([^"]+)"/.exec(page.text)?.[1];
    if (page.status !== 200 || !p || !t) {
      throw new RouterError('Cannot open the router login page. Check the router address.');
    }
    this.csrfParam = p;
    this.csrfToken = t;
  }

  private async postLogin(path: string, data: Record<string, unknown>): Promise<unknown> {
    const res = await this.send('POST', path, JSON.stringify({ csrf: this.csrf(), data }));
    const json = parseRouterJson(res.text);
    this.takeCSRF(json);
    if (res.status !== 200) throw new RouterError(`Login failed (HTTP ${res.status}).`);
    if (this.isCSRFError(json)) throw new RouterError('Router error 1 Menu.csrf_err', 'csrf');
    this.checkError(json);
    return json;
  }

  private async loginOnce(): Promise<void> {
    await this.openLoginPage();
    const firstNonce = nonce();
    let nonceJson: unknown;
    try {
      nonceJson = await this.postLogin('api/system/user_login_nonce', { username: this.username, firstnonce: firstNonce });
    } catch (e) {
      if (!(e instanceof RouterError) || e.kind !== 'csrf') throw e;
      nonceJson = await this.postLogin('api/system/user_login_nonce', { username: this.username, firstnonce: firstNonce });
    }
    const r = (typeof nonceJson === 'object' && nonceJson !== null ? nonceJson : {}) as Record<string, unknown>;
    const serverNonce = r['servernonce'];
    const salt = r['salt'];
    const iterations = int(r['iterations']);
    if (typeof serverNonce !== 'string' || typeof salt !== 'string' || iterations === null) {
      throw new RouterError('Unexpected login response from the router.');
    }

    const proof = await clientProof(this.password, salt, iterations, firstNonce, serverNonce);
    try {
      await this.postLogin('api/system/user_login_proof', { clientproof: proof, finalnonce: serverNonce });
    } catch (e) {
      if (!(e instanceof RouterError) || e.kind !== 'csrf') throw e;
      await this.postLogin('api/system/user_login_proof', { clientproof: proof, finalnonce: serverNonce });
    }
    this.loggedIn = true;
  }

  private async request(method: string, path: string, envelope: Record<string, unknown> | null): Promise<unknown> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!this.loggedIn) await this.login();
      let body: string | undefined;
      if (envelope !== null) {
        body = JSON.stringify({ ...envelope, csrf: this.csrf() });
      }
      const { status, text } = await this.send(method, path, body);
      // Unauthenticated Huawei JSON endpoints answer 404 with an empty body.
      if (status === 404) {
        if (attempt === 0) {
          this.loggedIn = false;
          continue;
        }
        throw new RouterError(`The router refused the request: ${path} (HTTP ${status}).`);
      }
      const json = parseRouterJson(text);
      this.takeCSRF(json);
      if (this.isCSRFError(json) && attempt === 0) {
        continue;
      }
      this.checkError(json);
      return json;
    }
    throw new RouterError(`Request failed: ${path}`);
  }
}
