import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UnlockSession } from './unlock.ts';

test('rejects mutations until a verification unlocks the session', () => {
  const session = new UnlockSession();
  assert.equal(session.allows(''), false);
  assert.equal(session.allows('token'), false);
});

test('allows later mutations with the unlock token from the last verification', () => {
  const session = new UnlockSession();
  const token = session.unlock();
  assert.equal(session.allows(token), true);
});

test('rejects the previous token after the page locks', () => {
  const session = new UnlockSession();
  const token = session.unlock();
  session.lock();
  assert.equal(session.allows(token), false);
});

test('replaces the unlock token on the next verification', () => {
  const session = new UnlockSession();
  const first = session.unlock();
  const second = session.unlock();
  assert.equal(session.allows(first), false);
  assert.equal(session.allows(second), true);
});
