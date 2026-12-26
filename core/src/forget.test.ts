import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forgetAction } from './forget.ts';

test('forgets an offline device that the router still lists', () => {
  assert.equal(
    forgetAction({
      inDeviceList: true,
      inWhitelist: true,
      active: false,
      thisMachine: false,
      deviceId: 'InternetGatewayDevice.LANDevice.1.Hosts.Host.21.',
    }),
    'delete-device',
  );
});

test('forgets a whitelist leftover that the router no longer lists as a device', () => {
  assert.equal(
    forgetAction({
      inDeviceList: false,
      inWhitelist: true,
      active: false,
      thisMachine: false,
      deviceId: null,
    }),
    'drop-whitelist',
  );
});

test('refuses to forget a device that is neither listed nor whitelisted', () => {
  assert.throws(
    () =>
      forgetAction({
        inDeviceList: false,
        inWhitelist: false,
        active: false,
        thisMachine: false,
        deviceId: null,
      }),
    /not in the router/i,
  );
});
