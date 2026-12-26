import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFilterPolicy } from './types.ts';

test('reads whitelist and blacklist policy codes', () => {
  assert.equal(parseFilterPolicy(1), 'whitelist');
  assert.equal(parseFilterPolicy(0), 'blacklist');
});

test('rejects a missing MAC filter policy', () => {
  assert.throws(() => parseFilterPolicy(null), /unknown MAC filter policy/);
});
