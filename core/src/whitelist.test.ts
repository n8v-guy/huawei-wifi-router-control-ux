import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMac } from './types.ts';
import { dropUnusedSelfEntries, ensureSelfWhitelisted, removeFromWhitelist } from './whitelist.ts';

const kitchen = parseMac('AA:BB:CC:DD:EE:01');
const laptop = parseMac('8A:0B:03:BC:E2:BA');
const adapter = parseMac('D2:55:43:E2:19:C3');

test('adds this machine to the whitelist using the MAC resolved from its LAN IP', () => {
  const next = ensureSelfWhitelisted({
    whitelist: [{ mac: kitchen, name: 'Kitchen tablet' }],
    selfMACs: new Set([laptop]),
    devices: [{ mac: laptop, ip: '192.168.3.57', name: 'MacBook' }],
  });
  assert.deepEqual(next, [
    { mac: kitchen, name: 'Kitchen tablet' },
    { mac: laptop, name: 'MacBook' },
  ]);
});

test('refuses to turn whitelist mode on when this machine cannot be resolved', () => {
  assert.throws(
    () =>
      ensureSelfWhitelisted({
        whitelist: [{ mac: kitchen, name: 'Kitchen tablet' }],
        selfMACs: new Set(),
        devices: [],
      }),
    /this machine/i,
  );
});

test('refuses to remove this machine from the whitelist while whitelist mode is on', () => {
  assert.throws(
    () =>
      removeFromWhitelist({
        whitelist: [
          { mac: laptop, name: 'MacBook' },
          { mac: kitchen, name: 'Kitchen tablet' },
        ],
        mac: laptop,
        selfMACs: new Set([laptop]),
        whitelistMode: true,
      }),
    /this machine/i,
  );
});

test('removes another device from the whitelist', () => {
  const next = removeFromWhitelist({
    whitelist: [
      { mac: laptop, name: 'MacBook' },
      { mac: kitchen, name: 'Kitchen tablet' },
    ],
    mac: kitchen,
    selfMACs: new Set([laptop]),
    whitelistMode: true,
  });
  assert.deepEqual(next, [{ mac: laptop, name: 'MacBook' }]);
});

test('drops unused adapter MACs that were stored as This machine', () => {
  const next = dropUnusedSelfEntries({
    whitelist: [
      { mac: laptop, name: 'MacBook' },
      { mac: adapter, name: 'This machine' },
      { mac: kitchen, name: 'Kitchen tablet' },
    ],
    selfMACs: new Set([laptop]),
    hostMACs: new Set([laptop, kitchen]),
  });
  assert.deepEqual(next, [
    { mac: laptop, name: 'MacBook' },
    { mac: kitchen, name: 'Kitchen tablet' },
  ]);
});
