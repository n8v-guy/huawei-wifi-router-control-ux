import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RouterClient } from './router.ts';
import { assertRemovable } from './remove.ts';

test('posts the Huawei HostInfo delete envelope through the router client', async () => {
  const calls: { url: string; body: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, body });
    if (url.endsWith('/html/index.html')) {
      return new Response('<meta name="csrf_param" content="p"><meta name="csrf_token" content="t">', { status: 200 });
    }
    if (url.endsWith('/api/system/user_login_nonce')) {
      return new Response(JSON.stringify({ servernonce: 'n', salt: 'aa', iterations: 1, csrf_param: 'p', csrf_token: 't' }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ err: 0 }), { status: 200 });
  }) as typeof fetch;
  try {
    const client = new RouterClient({ routerAddress: '192.168.3.1', username: 'admin', password: 'x' });
    await client.deleteHost('InternetGatewayDevice.LANDevice.1.Hosts.Host.21.');
    const posted = calls.find((call) => call.url.endsWith('/api/system/HostInfo'));
    assert.ok(posted);
    assert.match(posted.body, /"action":"delete"/);
    assert.match(posted.body, /InternetGatewayDevice.LANDevice.1.Hosts.Host.21./);
  } finally {
    globalThis.fetch = original;
  }
});

test('posts the Huawei changedevicename envelope through the router client', async () => {
  const calls: { url: string; body: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, body });
    if (url.endsWith('/html/index.html')) {
      return new Response('<meta name="csrf_param" content="p"><meta name="csrf_token" content="t">', { status: 200 });
    }
    if (url.endsWith('/api/system/user_login_nonce')) {
      return new Response(JSON.stringify({ servernonce: 'n', salt: 'aa', iterations: 1, csrf_param: 'p', csrf_token: 't' }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ err: 0 }), { status: 200 });
  }) as typeof fetch;
  try {
    const client = new RouterClient({ routerAddress: '192.168.3.1', username: 'admin', password: 'x' });
    await client.setDeviceName('InternetGatewayDevice.LANDevice.1.Hosts.Host.21.', 'Watch, Ira');
    const posted = calls.find((call) => call.url.endsWith('/api/system/changedevicename'));
    assert.ok(posted);
    assert.match(posted.body, /"action":"update"/);
    assert.match(posted.body, /"ActualName":"Watch, Ira"/);
    assert.match(posted.body, /InternetGatewayDevice.LANDevice.1.Hosts.Host.21./);
  } finally {
    globalThis.fetch = original;
  }
});

test('allows forgetting an offline device that is not this machine', () => {
  assert.doesNotThrow(() =>
    assertRemovable({
      active: false,
      thisMachine: false,
      deviceId: 'InternetGatewayDevice.LANDevice.1.Hosts.Host.21.',
    }),
  );
});

test('refuses to forget a device that is still online', () => {
  assert.throws(
    () =>
      assertRemovable({
        active: true,
        thisMachine: false,
        deviceId: 'InternetGatewayDevice.LANDevice.1.Hosts.Host.4.',
      }),
    /offline/i,
  );
});

test('refuses to forget this machine', () => {
  assert.throws(
    () =>
      assertRemovable({
        active: false,
        thisMachine: true,
        deviceId: 'InternetGatewayDevice.LANDevice.1.Hosts.Host.2.',
      }),
    /this machine/i,
  );
});

test('refuses to forget a device when the router did not give a device id', () => {
  assert.throws(
    () =>
      assertRemovable({
        active: false,
        thisMachine: false,
        deviceId: null,
      }),
    /device id/i,
  );
});
