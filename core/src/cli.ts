#!/usr/bin/env node
import { bandCliLabel } from './band.ts';
import { configDir, loadConfig, readPassword, saveConfig, savePassword } from './config.ts';
import { RouterError } from './errors.ts';
import { RouterModel } from './model.ts';
import { parseMac } from './types.ts';

const USAGE = `hwrouter - Huawei WiFi AX3 router control (macOS / Ubuntu)

Usage:
  hwrouter ui                   Open the localhost device page
  hwrouter devices [--json]     List devices with Wi-Fi access state
  hwrouter status               Show router mode and this machine's MACs
  hwrouter allow <mac>          Give Wi-Fi access to a device
  hwrouter block <mac>          Revoke Wi-Fi access from a device
  hwrouter whitelist on|off     Turn whitelist mode on or off
  hwrouter label <mac> [text]   Set a local name (no text removes it)
  hwrouter config [--host H] [--username U] [--password P]
                                Show or change settings (password also: ROUTER_PASSWORD)

Settings live in ${configDir()}.
`;

function loadModel(): RouterModel {
  const cfg = loadConfig();
  const password = readPassword();
  const model = new RouterModel(cfg, password);
  if (!model.configured()) {
    throw new RouterError(
      `Router is not set up. Run: hwrouter config --host 192.168.3.1 --username admin --password <password>`,
    );
  }
  return model;
}

async function refreshAndReconcile(model: RouterModel): Promise<void> {
  await model.refresh();
  await model.reconcile();
}

function printTable(rows: string[][]): void {
  const widths: number[] = [];
  for (const row of rows) row.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, cell.length)));
  for (const row of rows) {
    console.log(row.map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(widths[i] + 2))).join(''));
  }
}

async function cmdDevices(json: boolean): Promise<number> {
  const model = loadModel();
  await refreshAndReconcile(model);
  if (json) {
    const out = model.devices.map((d) => ({
      mac: d.mac,
      name: model.displayName(d),
      routerName: d.actualName || d.hostName,
      ip: d.ip,
      band: bandCliLabel(d.band, d.interfaceType),
      active: d.active,
      access: model.hasAccess(d),
      thisMachine: model.isThisMachine(d.mac),
    }));
    console.log(JSON.stringify({ whitelistMode: model.whitelistMode, blacklistMode: model.blacklistMode, devices: out }, null, 2));
    return 0;
  }
  if (model.devices.length === 0) console.log('No devices.');
  else {
    const rows: string[][] = [['MAC', 'NAME', 'IP', 'BAND', 'STATE', 'ACCESS', '']];
    for (const d of model.devices) {
      const flags: string[] = [];
      if (model.isThisMachine(d.mac)) flags.push('this machine');
      if (model.whitelistMode && !model.isWhitelisted(d.mac)) flags.push('not in whitelist');
      if (model.blacklistMode && model.isBlocked(d.mac)) flags.push('blocked');
      rows.push([
        d.mac,
        model.displayName(d),
        d.ip || '-',
        bandCliLabel(d.band, d.interfaceType),
        d.active ? 'connected' : 'offline',
        model.hasAccess(d) ? 'allowed' : 'blocked',
        flags.join(', '),
      ]);
    }
    printTable(rows);
  }
  if (model.note) console.log(`\n${model.note}`);
  return 0;
}

async function cmdStatus(): Promise<number> {
  const model = loadModel();
  await refreshAndReconcile(model);
  console.log(`router:         ${model.config.routerAddress}`);
  console.log(`username:       ${model.config.username}`);
  console.log(`whitelist mode: ${model.whitelistMode ? 'on' : 'off'}`);
  console.log(`blacklist mode: ${model.blacklistMode ? 'on' : 'off'}`);
  console.log(`whitelist:      ${model.whitelist.length} device(s)`);
  console.log(`blacklist:      ${model.blacklist.length} device(s)`);
  console.log(`connected:      ${model.devices.filter((d) => d.active).length} of ${model.devices.length}`);
  console.log(`this machine:   ${[...model.thisMachineMACs].sort().join(', ') || 'unknown'}`);
  if (model.note) console.log(`\n${model.note}`);
  return 0;
}

async function cmdAccess(macArg: string | undefined, allow: boolean): Promise<number> {
  const mac = parseMac(macArg);
  const model = loadModel();
  await refreshAndReconcile(model);
  await model.setAccess(mac, allow);
  const dev = model.devices.find((d) => d.mac === mac);
  const name = dev ? model.displayName(dev) : (model.config.localNames[mac] ?? mac);
  console.log(`${mac} (${name}): Wi-Fi access ${allow ? 'given' : 'revoked'}.`);
  return 0;
}

async function cmdWhitelist(arg: string | undefined): Promise<number> {
  if (arg !== 'on' && arg !== 'off') throw new RouterError('Use: hwrouter whitelist on|off');
  const model = loadModel();
  await refreshAndReconcile(model);
  await model.setWhitelistMode(arg === 'on');
  console.log(`Whitelist mode is ${model.whitelistMode ? 'on' : 'off'}.`);
  if (model.note) console.log(model.note);
  return 0;
}

function cmdLabel(rest: string[]): number {
  const mac = parseMac(rest[0]);
  const name = rest.slice(1).join(' ').trim();
  const model = new RouterModel(loadConfig(), readPassword());
  model.setLocalName(mac, name);
  console.log(name === '' ? `Local name removed from ${mac}.` : `${mac} is now "${name}".`);
  return 0;
}

function cmdConfig(rest: string[]): number {
  const cfg = loadConfig();
  let changed = false;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--host' && rest[i + 1]) {
      cfg.routerAddress = rest[++i].trim();
      changed = true;
    } else if (arg === '--username' && rest[i + 1]) {
      cfg.username = rest[++i].trim() || 'admin';
      changed = true;
    } else if (arg === '--password') {
      const value = rest[++i] ?? process.env.ROUTER_PASSWORD ?? '';
      savePassword(value);
      console.log(value === '' ? 'Password removed.' : 'Password saved.');
    } else {
      throw new RouterError(`Unknown option: ${arg}`);
    }
  }
  if (changed) saveConfig(cfg);
  console.log(`router:   ${cfg.routerAddress}`);
  console.log(`username: ${cfg.username}`);
  console.log(`password: ${readPassword() !== '' ? 'set' : 'not set'}`);
  console.log(`names:    ${Object.keys(cfg.localNames).length}`);
  console.log(`folder:   ${configDir()}`);
  return 0;
}

async function main(): Promise<number> {
  const [cmd = 'devices', ...rest] = process.argv.slice(2);
  switch (cmd) {
    case 'help':
    case '-h':
    case '--help':
      console.log(USAGE);
      return 0;
    case 'ui':
      await import('./server.ts');
      await new Promise(() => {});
      return 0;
    case 'devices':
      return cmdDevices(rest.includes('--json'));
    case 'status':
      return cmdStatus();
    case 'allow':
      return cmdAccess(rest[0], true);
    case 'block':
      return cmdAccess(rest[0], false);
    case 'whitelist':
      return cmdWhitelist(rest[0]);
    case 'label':
      return cmdLabel(rest);
    case 'config':
      return cmdConfig(rest);
    default:
      console.error(`Unknown command: ${cmd}\n`);
      console.log(USAGE);
      return 2;
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`Error: ${msg}`);
    if (e instanceof RouterError && (e.kind === 'auth' || e.kind === 'locked')) {
      console.error('Check the router user name and password. The router locks the account after 3 failed logins.');
    }
    process.exit(1);
  },
);
