import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { RouterError } from './errors.ts';
import { parseMac, type MacAddress } from './types.ts';

export interface Config {
  routerAddress: string;
  username: string;
  localNames: Record<string, string>;
}

function legacyConfigDir(): string {
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'HuaweiTray');
  }
  const xdg = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(xdg, 'huaweitary');
}

export function configDir(): string {
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'hwrouter');
  }
  const xdg = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(xdg, 'hwrouter');
}

export function ensureDir(): string {
  const dir = configDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function migrateLegacyConfig(): void {
  const next = configDir();
  const previous = legacyConfigDir();
  if (existsSync(join(next, 'config.json')) || !existsSync(previous)) return;
  mkdirSync(next, { recursive: true, mode: 0o700 });
  for (const name of ['config.json', 'last-seen.json', 'router-password', 'webauthn.json']) {
    const from = join(previous, name);
    if (existsSync(from)) cpSync(from, join(next, name));
  }
}

export function defaultConfig(): Config {
  return { routerAddress: '192.168.3.1', username: 'admin', localNames: {} };
}

function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch {
    throw new RouterError(`Cannot read ${file}.`);
  }
}

export function loadConfig(): Config {
  migrateLegacyConfig();
  const file = join(configDir(), 'config.json');
  const cfg = defaultConfig();
  if (!existsSync(file)) return cfg;
  const raw = readJsonFile(file);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new RouterError(`Cannot read ${file}.`);
  }
  const row = raw as Record<string, unknown>;
  const address = typeof row.routerAddress === 'string' ? row.routerAddress : typeof row.host === 'string' ? row.host : '';
  if (address.trim() !== '') cfg.routerAddress = address.trim();
  if (typeof row.username === 'string' && row.username.trim() !== '') cfg.username = row.username.trim();
  const names = row.localNames ?? row.labels;
  if (names && typeof names === 'object' && !Array.isArray(names)) {
    for (const [k, v] of Object.entries(names as Record<string, unknown>)) {
      if (typeof v === 'string' && v !== '') cfg.localNames[parseMac(k)] = v;
    }
  }
  return cfg;
}

export function saveConfig(cfg: Config): void {
  const file = join(ensureDir(), 'config.json');
  writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
}

export function loadLastSeen(): Record<MacAddress, string> {
  migrateLegacyConfig();
  const file = join(configDir(), 'last-seen.json');
  if (!existsSync(file)) return {};
  const raw = readJsonFile(file);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new RouterError(`Cannot read ${file}.`);
  }
  const out: Record<MacAddress, string> = {};
  for (const [mac, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value !== '') out[parseMac(mac)] = value;
  }
  return out;
}

export function saveLastSeen(store: Record<string, string>): void {
  const file = join(ensureDir(), 'last-seen.json');
  writeFileSync(file, JSON.stringify(store, null, 2) + '\n', { mode: 0o600 });
}

export function readPassword(): string {
  migrateLegacyConfig();
  const file = join(configDir(), 'router-password');
  if (!existsSync(file)) return '';
  return readFileSync(file, 'utf8').trim();
}

export function savePassword(value: string): void {
  const file = join(ensureDir(), 'router-password');
  if (value === '') {
    if (existsSync(file)) rmSync(file);
    return;
  }
  writeFileSync(file, value, { mode: 0o600 });
  chmodSync(file, 0o600);
}
