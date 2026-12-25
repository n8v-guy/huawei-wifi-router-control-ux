import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bandCliLabel, bandLabel } from './band.ts';
import { parseBand } from './types.ts';

test('labels an online 2.4 GHz device as 2.4', () => {
  assert.equal(bandLabel(parseBand('2.4GHz'), true), '2.4');
  assert.equal(bandLabel(parseBand('2.4G'), true), '2.4');
  assert.equal(bandCliLabel(parseBand('2.4GHz'), '2.4GHz'), '2.4 GHz');
});

test('labels an online 5 GHz device as 5', () => {
  assert.equal(bandLabel(parseBand('5GHz'), true), '5');
  assert.equal(bandLabel(parseBand('5G'), true), '5');
  assert.equal(bandCliLabel(parseBand('5GHz'), '5GHz'), '5 GHz');
});

test('returns no band label for a disconnected device', () => {
  assert.equal(bandLabel(parseBand('5GHz'), false), null);
  assert.equal(bandLabel(parseBand('2.4GHz'), false), null);
});
