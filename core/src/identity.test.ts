import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveThisMachineMACs } from './identity.ts';
import { parseMac } from './types.ts';

test('resolves this machine by the router device IP even when the live MAC differs from hardware MACs', () => {
  const macs = resolveThisMachineMACs({
    liveMACs: new Set([parseMac('C0:C7:DB:47:28:DD')]),
    localIPs: new Set(['192.168.3.57']),
    devices: [
      { mac: parseMac('8A:0B:03:BC:E2:BA'), ip: '192.168.3.57' },
      { mac: parseMac('AA:BB:CC:DD:EE:FF'), ip: '192.168.3.18' },
    ],
  });
  assert.deepEqual([...macs].sort(), ['8A:0B:03:BC:E2:BA', 'C0:C7:DB:47:28:DD']);
});

test('keeps a live MAC that the router already listed', () => {
  const macs = resolveThisMachineMACs({
    liveMACs: new Set([parseMac('8A:0B:03:BC:E2:BA')]),
    localIPs: new Set(['192.168.3.57']),
    devices: [{ mac: parseMac('8A:0B:03:BC:E2:BA'), ip: '192.168.3.57' }],
  });
  assert.deepEqual([...macs], ['8A:0B:03:BC:E2:BA']);
});
