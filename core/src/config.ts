import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { RouterError } from './errors.ts';
import { parseJsonObject } from './json.ts';
import { parseMac } from './types.ts';
import type { LastSeenStore } from './seen.ts';

export interface Config {
  routerAddress: string;
  username: string;
  localNames: Record<string, string>;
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

export function defaultConfig(): Config {
  return { routerAddress: '192.168.3.1', username: 'admin', localNames: {} };
}

function readJsonFile(file: string): Record<string, unknown> {
  return parseJsonObject(readFileSync(file, 'utf8'), `Cannot read ${file}.`);
}

export function loadConfig(): Config {
  const file = join(configDir(), 'config.json');
  const cfg = defaultConfig();
  if (!existsSync(file)) return cfg;
  const row = readJsonFile(file);
  if (typeof row.routerAddress === 'string' && row.routerAddress.trim() !== '') {
    cfg.routerAddress = row.routerAddress.trim();
  }
  if (typeof row.username === 'string' && row.username.trim() !== '') cfg.username = row.username.trim();
  const names = row.localNames;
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

export function loadLastSeen(): LastSeenStore {
  const file = join(configDir(), 'last-seen.json');
  if (!existsSync(file)) return {};
  const raw = readJsonFile(file);
  const out: LastSeenStore = {};
  for (const [mac, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value !== '') out[parseMac(mac)] = value;
  }
  return out;
}

export function saveLastSeen(store: LastSeenStore): void {
  const file = join(ensureDir(), 'last-seen.json');
  writeFileSync(file, JSON.stringify(store, null, 2) + '\n', { mode: 0o600 });
}
