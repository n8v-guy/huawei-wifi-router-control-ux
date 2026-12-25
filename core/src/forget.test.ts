import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forgetAction } from './forget.ts';

test('forgets an offline host that the router still lists', () => {
  assert.equal(
    forgetAction({
      inHostList: true,
      inWhitelist: true,
      active: false,
      thisMachine: false,
      hostId: 'InternetGatewayDevice.LANDevice.1.Hosts.Host.21.',
    }),
    'delete-host',
  );
});

test('forgets a whitelist leftover that the router no longer lists as a host', () => {
  assert.equal(
    forgetAction({
      inHostList: false,
      inWhitelist: true,
      active: false,
      thisMachine: false,
      hostId: '',
    }),
    'drop-whitelist',
  );
});

test('refuses to forget a device that is neither a host nor a whitelist entry', () => {
  assert.throws(
    () =>
      forgetAction({
        inHostList: false,
        inWhitelist: false,
        active: false,
        thisMachine: false,
        hostId: '',
      }),
    /not in the router/i,
  );
});
