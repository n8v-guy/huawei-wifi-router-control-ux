import { execFileSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { isMAC, parseMac, type MacAddress } from './types.ts';

export interface LocalIdentity {
  liveMACs: Set<MacAddress>;
  localIPs: Set<string>;
}

function usableMAC(mac: string): boolean {
  const value = mac.toUpperCase();
  return isMAC(value) && value !== '00:00:00:00:00:00' && value !== '00:00:00:00:00:01' && value !== '02:00:00:00:00:00';
}

/// Parse `ifconfig` output. Node's networkInterfaces() can hide real MACs on macOS.
/// Only interfaces that have both a usable MAC and an IPv4 address count as this machine on the LAN.
export function parseIfconfig(text: string): LocalIdentity {
  const liveMACs = new Set<MacAddress>();
  const localIPs = new Set<string>();
  let loopback = false;
  let mac: MacAddress | '' = '';
  let ip = '';
  const flush = (): void => {
    if (!loopback && mac !== '' && ip !== '') {
      liveMACs.add(mac);
      localIPs.add(ip);
    }
    mac = '';
    ip = '';
  };
  for (const line of text.split('\n')) {
    const iface = /^([A-Za-z0-9]+):/.exec(line);
    if (iface) {
      flush();
      loopback = iface[1] === 'lo0' || iface[1] === 'lo';
      continue;
    }
    if (loopback) continue;
    const ether = /^\s*ether\s+([0-9a-fA-F:]{17})\b/.exec(line);
    if (ether && usableMAC(ether[1])) mac = parseMac(ether[1]);
    const inet = /^\s*inet\s+(\d+\.\d+\.\d+\.\d+)\b/.exec(line);
    if (inet && inet[1] !== '127.0.0.1') ip = inet[1];
  }
  flush();
  return { liveMACs, localIPs };
}

function mergeIdentity(into: LocalIdentity, extra: LocalIdentity): void {
  for (const mac of extra.liveMACs) into.liveMACs.add(mac);
  for (const ip of extra.localIPs) into.localIPs.add(ip);
}

/// Live addresses of this machine. Uses the MAC currently on the interface,
/// including a private Wi-Fi address, not only the hardware MAC.
export function readLocalIdentity(): LocalIdentity {
  const identity: LocalIdentity = { liveMACs: new Set(), localIPs: new Set() };
  try {
    const interfaces = networkInterfaces();
    for (const addrs of Object.values(interfaces)) {
      if (!addrs) continue;
      const macs = new Set<MacAddress>();
      const ips = new Set<string>();
      for (const addr of addrs) {
        if (addr.internal) continue;
        if (usableMAC(addr.mac)) macs.add(parseMac(addr.mac));
        if (addr.family === 'IPv4' && addr.address !== '127.0.0.1') ips.add(addr.address);
      }
      if (macs.size === 0 || ips.size === 0) continue;
      for (const mac of macs) identity.liveMACs.add(mac);
      for (const ip of ips) identity.localIPs.add(ip);
    }
  } catch {
    // Sandboxed or restricted environments can block uv_interface_addresses.
  }
  try {
    mergeIdentity(identity, parseIfconfig(execFileSync('ifconfig', { encoding: 'utf8' })));
  } catch {
    // ifconfig is missing on some Linux installs; Node addresses are enough there.
  }
  return identity;
}

