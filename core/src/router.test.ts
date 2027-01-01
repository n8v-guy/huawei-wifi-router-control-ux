import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RouterClient } from './router.ts';

const HOST = {
  MACAddress: '50:8B:B9:62:99:F8',
  ActualName: 'Uplink',
  HostName: '',
  IPAddress: '192.168.3.3',
  InterfaceType: 'LAN',
  Active: true,
  RxKBytes: 2048,
  TxKBytes: '1024',
  rate: 1000,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('re-logs in when HostInfo returns the router’s empty 404 after the session expires', async () => {
  const original = globalThis.fetch;
  let hostCalls = 0;
  let logins = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/html/index.html')) {
      return new Response('<meta name="csrf_param" content="p"><meta name="csrf_token" content="t">', { status: 200 });
    }
    if (url.endsWith('/api/system/user_login_nonce')) {
      logins += 1;
      return json({ servernonce: 'n', salt: 'aa', iterations: 1, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/user_login_proof') || url.endsWith('/api/system/user_logout')) {
      return json({ err: 0, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/HostInfo')) {
      hostCalls += 1;
      if (hostCalls === 2) {
        return new Response('', { status: 404, headers: { 'Content-Type': 'text/plain' } });
      }
      return json([HOST]);
    }
    return new Response(`unexpected ${url}`, { status: 500 });
  }) as typeof fetch;
  try {
    const client = new RouterClient({ routerAddress: '192.168.3.1', username: 'admin', password: 'x' });
    const first = await client.fetchDevices();
    assert.equal(first.length, 1);
    assert.equal(first[0]?.rxKBytes, 2048);
    assert.equal(first[0]?.txKBytes, 1024);
    assert.equal(first[0]?.rate, 1000);
    const second = await client.fetchDevices();
    assert.equal(second.length, 1);
    assert.equal(second[0]?.mac, '50:8B:B9:62:99:F8');
    assert.equal(logins, 2);
  } finally {
    globalThis.fetch = original;
  }
});
