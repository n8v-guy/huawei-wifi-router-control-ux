import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accessRecordAt, connectionSeconds } from './duration.ts';

const now = new Date(2026, 11, 25, 20, 21, 39);

test('uses AssociatedTime when the router reports a positive duration', () => {
  assert.equal(
    connectionSeconds(
      { AssociatedTime: '90', LeaseTime: '84545', AccessRecord: '2026-12-25 19:50:12#1#1' },
      now,
    ),
    90,
  );
});

test('ignores remaining DHCP lease time', () => {
  assert.equal(
    connectionSeconds(
      { LeaseTime: '84545', AccessRecord: '2026-12-25 19:50:12#1#1' },
      now,
    ),
    1887,
  );
});

test('derives duration from AccessRecord when LeaseTime is zero', () => {
  assert.equal(
    connectionSeconds(
      { LeaseTime: '0', AccessRecord: '2026-12-25 20:00:39#1#1' },
      now,
    ),
    1260,
  );
});

test('reads the router AccessRecord timestamp used for offline connection time', () => {
  const at = accessRecordAt('2026-08-29 20:25:17#1#1');
  assert.ok(at);
  assert.equal(at.getFullYear(), 2026);
  assert.equal(at.getMonth(), 7);
  assert.equal(at.getDate(), 29);
  assert.equal(at.getHours(), 20);
  assert.equal(at.getMinutes(), 25);
});

test('returns null when neither AssociatedTime nor AccessRecord is usable', () => {
  assert.equal(connectionSeconds({ LeaseTime: '0', AccessRecord: '' }, now), null);
  assert.equal(connectionSeconds({ AssociatedTime: 0, LeaseTime: '84545' }, now), null);
});
