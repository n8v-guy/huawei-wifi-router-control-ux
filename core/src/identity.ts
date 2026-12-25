import type { MacAddress } from './types.ts';

export interface IdentityDevice {
  mac: MacAddress;
  ip: string;
}

export interface IdentityInput {
  liveMACs: Set<MacAddress>;
  localIPs: Set<string>;
  devices: IdentityDevice[];
}

export function resolveThisMachineMACs(input: IdentityInput): Set<MacAddress> {
  const macs = new Set<MacAddress>();
  for (const mac of input.liveMACs) macs.add(mac);
  for (const device of input.devices) {
    if (device.ip !== '' && input.localIPs.has(device.ip)) {
      macs.add(device.mac);
    }
  }
  return macs;
}
