import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleBand } from './band.ts';
import { parseBand } from './types.ts';

test('keeps the band of an online 2.4 GHz device', () => {
  assert.equal(visibleBand(parseBand('2.4GHz'), true), '2.4');
  assert.equal(visibleBand(parseBand('2.4G'), true), '2.4');
});

test('keeps the band of an online 5 GHz device', () => {
  assert.equal(visibleBand(parseBand('5GHz'), true), '5');
  assert.equal(visibleBand(parseBand('5G'), true), '5');
});

test('hides the band of a disconnected device', () => {
  assert.equal(visibleBand(parseBand('5GHz'), false), null);
  assert.equal(visibleBand(parseBand('2.4GHz'), false), null);
});
