import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseIfconfig } from './localnet.ts';
import { parseMac } from './types.ts';

const sample = `
lo0: flags=8049<UP,LOOPBACK,RUNNING,MULTICAST> mtu 16384
	inet 127.0.0.1 netmask 0xff000000
en0: flags=8863<UP,BROADCAST,SMART,RUNNING,SIMPLEX,MULTICAST> mtu 1500
	ether 8a:0b:03:bc:e2:ba
	inet 192.168.3.57 netmask 0xffffff00 broadcast 192.168.3.255
utun100: flags=8051<UP,POINTOPOINT,RUNNING,MULTICAST> mtu 1280
	inet 100.70.211.221 --> 100.70.211.221 netmask 0xff000000
`;

test('reads the live interface MAC and LAN IP from ifconfig output', () => {
  const id = parseIfconfig(sample);
  assert.equal(id.liveMACs.has(parseMac('8A:0B:03:BC:E2:BA')), true);
  assert.equal(id.localIPs.has('192.168.3.57'), true);
  assert.equal(id.localIPs.has('127.0.0.1'), false);
});

const macSample = `
en3: flags=8863<UP,BROADCAST,SMART,RUNNING,SIMPLEX,MULTICAST> mtu 1500
	ether d2:55:43:e2:19:c3
	status: inactive
en0: flags=8863<UP,BROADCAST,SMART,RUNNING,SIMPLEX,MULTICAST> mtu 1500
	ether 8a:0b:03:bc:e2:ba
	inet 192.168.3.57 netmask 0xffffff00 broadcast 192.168.3.255
	status: active
awdl0: flags=8863<UP,BROADCAST,SMART,RUNNING,SIMPLEX,MULTICAST> mtu 1500
	ether f6:3d:24:2f:48:3d
	status: active
utun100: flags=8051<UP,POINTOPOINT,RUNNING,MULTICAST> mtu 1280
	inet 100.70.211.221 --> 100.70.211.221 netmask 0xff000000
`;

test('keeps only the MAC and IP of an interface that is on the LAN', () => {
  const id = parseIfconfig(macSample);
  assert.deepEqual([...id.liveMACs], ['8A:0B:03:BC:E2:BA']);
  assert.deepEqual([...id.localIPs], ['192.168.3.57']);
});
