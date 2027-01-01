import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultSortDevices, parseSortRequest, sortDevices } from './sort.ts';
import { parseMac } from './types.ts';
import type { DeviceView } from './view.ts';

function device(partial: Omit<Partial<DeviceView>, 'mac'> & { mac: string; name: string }): DeviceView {
  return {
    named: true,
    ip: '',
    active: false,
    lastConnectedAt: null,
    associatedSeconds: null,
    band: null,
    rssi: null,
    isGuest: false,
    upRate: 0,
    downRate: 0,
    rate: null,
    rxKBytes: 0,
    txKBytes: 0,
    whitelisted: false,
    thisMachine: false,
    ...partial,
    mac: parseMac(partial.mac),
  };
}

const devices = [
  device({
    mac: 'AA:BB:CC:DD:EE:02',
    name: 'Phone',
    ip: '192.168.3.27',
    lastConnectedAt: '2026-12-24T09:00:00.000Z',
  }),
  device({
    mac: 'AA:BB:CC:DD:EE:01',
    name: 'Kitchen tablet',
    ip: '192.168.3.18',
    active: true,
    lastConnectedAt: '2026-12-25T18:00:00.000Z',
    associatedSeconds: 600,
    band: '5',
    rssi: -48,
    upRate: 12,
    downRate: 40,
    whitelisted: true,
  }),
  device({
    mac: 'AA:BB:CC:DD:EE:03',
    name: 'Laptop',
    whitelisted: true,
  }),
];

const now = Date.parse('2026-12-25T18:00:00.000Z');

test('sorts devices by name ascending', () => {
  assert.deepEqual(
    sortDevices(devices, { view: 'connection', key: 'name', dir: 'asc' }).map((d) => d.name),
    ['Kitchen tablet', 'Laptop', 'Phone'],
  );
});

test('sorts online bands before disconnected devices', () => {
  assert.deepEqual(
    sortDevices(devices, { view: 'connection', key: 'band', dir: 'asc' }).map((d) => d.band || d.mac),
    ['5', 'AA:BB:CC:DD:EE:02', 'AA:BB:CC:DD:EE:03'],
  );
});

test('sorts devices by IP and puts missing IPs last', () => {
  assert.deepEqual(
    sortDevices(devices, { view: 'connection', key: 'ip', dir: 'asc' }).map((d) => d.ip || d.mac),
    ['192.168.3.18', '192.168.3.27', 'AA:BB:CC:DD:EE:03'],
  );
});

test('sorts devices by last connection time with unknown times last', () => {
  assert.deepEqual(
    sortDevices(devices, { view: 'connection', key: 'lastConnection', dir: 'desc' }, now).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:01', 'AA:BB:CC:DD:EE:02', 'AA:BB:CC:DD:EE:03'],
  );
});

test('sorts connection by duration rather than the displayed age text', () => {
  const rows = [
    device({ mac: 'AA:BB:CC:DD:EE:21', name: 'Day', ip: '192.168.3.21', lastConnectedAt: '2026-12-22T18:00:00.000Z', whitelisted: true }),
    device({ mac: 'AA:BB:CC:DD:EE:22', name: 'Hour', ip: '192.168.3.22', active: true, lastConnectedAt: '2026-12-25T18:00:00.000Z', associatedSeconds: 3600, band: '5', rssi: -70, upRate: 1, downRate: 2, whitelisted: true }),
    device({ mac: 'AA:BB:CC:DD:EE:23', name: 'Minute', ip: '192.168.3.23', active: true, lastConnectedAt: '2026-12-25T18:00:00.000Z', associatedSeconds: 300, band: '2.4', rssi: -40, upRate: 8, downRate: 20, whitelisted: true }),
  ];
  assert.deepEqual(
    sortDevices(rows, { view: 'connection', key: 'lastConnection', dir: 'desc' }, now).map((d) => d.name),
    ['Minute', 'Hour', 'Day'],
  );
  assert.deepEqual(
    sortDevices(rows, { view: 'connection', key: 'lastConnection', dir: 'asc' }, now).map((d) => d.name),
    ['Day', 'Hour', 'Minute'],
  );
});

test('sorts tech mode by rssi and puts missing rssi last', () => {
  const rows = [
    device({ mac: 'AA:BB:CC:DD:EE:31', name: 'Weak', ip: '192.168.3.31', active: true, rssi: -78, band: '2.4' }),
    device({ mac: 'AA:BB:CC:DD:EE:32', name: 'Gone', ip: '192.168.3.32' }),
    device({ mac: 'AA:BB:CC:DD:EE:33', name: 'Strong', ip: '192.168.3.33', active: true, rssi: -41, band: '5' }),
  ];
  assert.deepEqual(
    sortDevices(rows, { view: 'tech', key: 'rssi', dir: 'desc' }, now).map((d) => d.name),
    ['Strong', 'Weak', 'Gone'],
  );
  assert.deepEqual(
    sortDevices(rows, { view: 'tech', key: 'rssi', dir: 'asc' }, now).map((d) => d.name),
    ['Weak', 'Strong', 'Gone'],
  );
});

test('sorts tech mode by PHY rate and puts missing rates last', () => {
  const rows = [
    device({ mac: 'AA:BB:CC:DD:EE:41', name: 'Idle', ip: '192.168.3.41', active: true, rssi: -50, rate: 65, band: '2.4' }),
    device({ mac: 'AA:BB:CC:DD:EE:42', name: 'Gone', ip: '192.168.3.42' }),
    device({ mac: 'AA:BB:CC:DD:EE:43', name: 'Busy', ip: '192.168.3.43', active: true, rssi: -55, rate: 1201, band: '5' }),
  ];
  assert.deepEqual(
    sortDevices(rows, { view: 'tech', key: 'rate', dir: 'desc' }, now).map((d) => d.name),
    ['Busy', 'Idle', 'Gone'],
  );
  assert.deepEqual(
    sortDevices(rows, { view: 'tech', key: 'rate', dir: 'asc' }, now).map((d) => d.name),
    ['Idle', 'Busy', 'Gone'],
  );
});

test('sorts tech mode by RxKBytes and breaks ties with TxKBytes', () => {
  const rows = [
    device({ mac: 'AA:BB:CC:DD:EE:51', name: 'TieLowTx', ip: '192.168.3.51', active: true, rxKBytes: 2048, txKBytes: 512 }),
    device({ mac: 'AA:BB:CC:DD:EE:52', name: 'HeavyRx', ip: '192.168.3.52', active: true, rxKBytes: 4096, txKBytes: 100 }),
    device({ mac: 'AA:BB:CC:DD:EE:53', name: 'TieHighTx', ip: '192.168.3.53', active: true, rxKBytes: 2048, txKBytes: 1024 }),
  ];
  assert.deepEqual(
    sortDevices(rows, { view: 'tech', key: 'usage', dir: 'desc' }, now).map((d) => d.name),
    ['HeavyRx', 'TieHighTx', 'TieLowTx'],
  );
  assert.deepEqual(
    sortDevices(rows, { view: 'tech', key: 'usage', dir: 'asc' }, now).map((d) => d.name),
    ['TieLowTx', 'TieHighTx', 'HeavyRx'],
  );
});

test('rejects a connection sort key while the tech view is on', () => {
  assert.throws(() => parseSortRequest('tech', 'lastConnection', 'desc'), /Unknown sort key/);
  assert.throws(() => parseSortRequest('tech', 'ip', 'asc'), /Unknown sort key/);
  assert.throws(() => parseSortRequest('connection', 'rssi', 'desc'), /Unknown sort key/);
  assert.throws(() => parseSortRequest('connection', 'usage', 'desc'), /Unknown sort key/);
});

test('sorts whitelist members first', () => {
  assert.deepEqual(
    sortDevices(devices, { view: 'connection', key: 'whitelist', dir: 'desc' }).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:01', 'AA:BB:CC:DD:EE:03', 'AA:BB:CC:DD:EE:02'],
  );
});

test('puts non-whitelisted devices first in whitelist mode, then keeps the default order', () => {
  const rows = [
    { mac: 'AA:BB:CC:DD:EE:11', active: true, associatedSeconds: 90, lastConnectedAt: '2026-12-25T18:00:00.000Z', whitelisted: true },
    { mac: 'AA:BB:CC:DD:EE:12', active: true, associatedSeconds: 30, lastConnectedAt: '2026-12-25T18:00:00.000Z', whitelisted: false },
    { mac: 'AA:BB:CC:DD:EE:13', active: false, associatedSeconds: null, lastConnectedAt: '2026-12-20T00:00:00.000Z', whitelisted: false },
    { mac: 'AA:BB:CC:DD:EE:14', active: true, associatedSeconds: 60, lastConnectedAt: '2026-12-25T18:00:00.000Z', whitelisted: true },
  ];
  assert.deepEqual(
    defaultSortDevices(rows, true).map((d) => d.mac),
    [
      'AA:BB:CC:DD:EE:12',
      'AA:BB:CC:DD:EE:13',
      'AA:BB:CC:DD:EE:14',
      'AA:BB:CC:DD:EE:11',
    ],
  );
});

test('keeps whitelist as the first key when sorting by another column in whitelist mode', () => {
  assert.deepEqual(
    sortDevices(devices, { view: 'connection', key: 'name', dir: 'asc' }, now, true).map((d) => d.name),
    ['Phone', 'Kitchen tablet', 'Laptop'],
  );
});

test('defaults to online devices shortest connection first, then offline by recency', () => {
  const rows = [
    { mac: 'AA:BB:CC:DD:EE:10', active: false, associatedSeconds: null, lastConnectedAt: '2026-12-20T00:00:00.000Z', whitelisted: false },
    { mac: 'AA:BB:CC:DD:EE:11', active: true, associatedSeconds: 30, lastConnectedAt: '2026-12-25T18:00:00.000Z', whitelisted: true },
    { mac: 'AA:BB:CC:DD:EE:12', active: true, associatedSeconds: 60, lastConnectedAt: '2026-12-25T18:00:00.000Z', whitelisted: false },
    { mac: 'AA:BB:CC:DD:EE:13', active: true, associatedSeconds: 10, lastConnectedAt: '2026-12-25T18:00:00.000Z', whitelisted: true },
    { mac: 'AA:BB:CC:DD:EE:14', active: true, associatedSeconds: 90, lastConnectedAt: '2026-12-25T18:00:00.000Z', whitelisted: false },
    { mac: 'AA:BB:CC:DD:EE:16', active: true, associatedSeconds: 20, lastConnectedAt: '2026-12-25T18:00:00.000Z', whitelisted: true },
    { mac: 'AA:BB:CC:DD:EE:15', active: false, associatedSeconds: null, lastConnectedAt: '2026-12-24T00:00:00.000Z', whitelisted: true },
    { mac: 'AA:BB:CC:DD:EE:18', active: false, associatedSeconds: null, lastConnectedAt: null, whitelisted: false },
    { mac: 'AA:BB:CC:DD:EE:17', active: false, associatedSeconds: null, lastConnectedAt: '2026-12-24T12:00:00.000Z', whitelisted: true },
  ];
  assert.deepEqual(
    defaultSortDevices(rows, false).map((d) => d.mac),
    [
      'AA:BB:CC:DD:EE:13',
      'AA:BB:CC:DD:EE:16',
      'AA:BB:CC:DD:EE:11',
      'AA:BB:CC:DD:EE:12',
      'AA:BB:CC:DD:EE:14',
      'AA:BB:CC:DD:EE:17',
      'AA:BB:CC:DD:EE:15',
      'AA:BB:CC:DD:EE:10',
      'AA:BB:CC:DD:EE:18',
    ],
  );
});
