import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastConnectionAt, leftoverLastSeen } from './seen.ts';
import { parseMac } from './types.ts';

test('uses now as last connection time while a device is online', () => {
  const at = lastConnectionAt(
    { mac: parseMac('AA:BB:CC:DD:EE:01'), active: true, lastConnectedAt: '2026-12-20T10:00:00.000Z' },
    new Date('2026-12-25T18:00:00.000Z'),
  );
  assert.equal(at, '2026-12-25T18:00:00.000Z');
});

test('uses the router AccessRecord time for an offline device', () => {
  const at = lastConnectionAt(
    { mac: parseMac('AA:BB:CC:DD:EE:02'), active: false, lastConnectedAt: '2026-08-29T17:25:17.000Z' },
    new Date('2026-12-25T18:00:00.000Z'),
  );
  assert.equal(at, '2026-08-29T17:25:17.000Z');
});

test('keeps a stored time only for whitelist rows the host list no longer carries', () => {
  const next = leftoverLastSeen(
    { 'AA:BB:CC:DD:EE:02': '2026-12-24T09:00:00.000Z' },
    ['AA:BB:CC:DD:EE:01', 'AA:BB:CC:DD:EE:02'],
    new Set(['AA:BB:CC:DD:EE:01']),
    { 'AA:BB:CC:DD:EE:01': '2026-12-25T18:00:00.000Z' },
  );
  assert.deepEqual(next, { 'AA:BB:CC:DD:EE:02': '2026-12-24T09:00:00.000Z' });
});
