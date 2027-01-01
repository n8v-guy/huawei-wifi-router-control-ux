import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RouterModel } from './model.ts';
import { parseMac } from './types.ts';

const MAC = parseMac('5A:AC:DC:5A:D1:2B');
const DEVICE_ID = 'InternetGatewayDevice.LANDevice.1.Hosts.Host.21.';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function host(actualName: string): Record<string, unknown> {
  return {
    MACAddress: MAC,
    ActualName: actualName,
    HostName: 'Watch',
    IPAddress: '192.168.3.40',
    InterfaceType: '5GHz',
    Active: true,
    ID: DEVICE_ID,
    RxKBytes: 3072,
    TxKBytes: 1536,
    rate: 780,
  };
}

test('shows the router ActualName as the device name', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/html/index.html')) {
      return new Response('<meta name="csrf_param" content="p"><meta name="csrf_token" content="t">', { status: 200 });
    }
    if (url.endsWith('/api/system/user_login_nonce')) {
      return json({ servernonce: 'n', salt: 'aa', iterations: 1, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/user_login_proof') || url.endsWith('/api/system/user_logout')) {
      return json({ err: 0, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/HostInfo')) return json([host('Watch, Ira')]);
    if (url.endsWith('/api/ntwk/wlanfilterenhance')) return json([]);
    return new Response(`unexpected ${url}`, { status: 500 });
  }) as typeof fetch;
  try {
    const model = new RouterModel({ routerAddress: '192.168.3.1', username: 'admin' }, 'secret');
    await model.refresh();
    const row = model.snapshot().devices.find((device) => device.mac === MAC);
    assert.equal(row?.name, 'Watch, Ira');
    assert.equal(row?.named, true);
    assert.equal(row?.rxKBytes, 3072);
    assert.equal(row?.txKBytes, 1536);
    assert.equal(row?.rate, 780);
  } finally {
    globalThis.fetch = original;
  }
});

test('writes a device name to the router and then reads it back', async () => {
  const original = globalThis.fetch;
  const calls: { url: string; body: string }[] = [];
  let actualName = 'Watch';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, body });
    if (url.endsWith('/html/index.html')) {
      return new Response('<meta name="csrf_param" content="p"><meta name="csrf_token" content="t">', { status: 200 });
    }
    if (url.endsWith('/api/system/user_login_nonce')) {
      return json({ servernonce: 'n', salt: 'aa', iterations: 1, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/user_login_proof') || url.endsWith('/api/system/user_logout')) {
      return json({ err: 0, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/changedevicename')) {
      actualName = 'Watch, Ira';
      return json({ err: 0, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/HostInfo')) return json([host(actualName)]);
    if (url.endsWith('/api/ntwk/wlanfilterenhance')) return json([]);
    return new Response(`unexpected ${url}`, { status: 500 });
  }) as typeof fetch;
  try {
    const model = new RouterModel({ routerAddress: '192.168.3.1', username: 'admin' }, 'secret');
    await model.refresh();
    await model.setDeviceName(MAC, 'Watch, Ira');
    const posted = calls.find((call) => call.url.endsWith('/api/system/changedevicename'));
    assert.ok(posted);
    assert.match(posted.body, /"ActualName":"Watch, Ira"/);
    assert.match(posted.body, /InternetGatewayDevice.LANDevice.1.Hosts.Host.21./);
    const row = model.snapshot().devices.find((device) => device.mac === MAC);
    assert.equal(row?.name, 'Watch, Ira');
  } finally {
    globalThis.fetch = original;
  }
});

test('refuses to rename a device the router did not list', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/html/index.html')) {
      return new Response('<meta name="csrf_param" content="p"><meta name="csrf_token" content="t">', { status: 200 });
    }
    if (url.endsWith('/api/system/user_login_nonce')) {
      return json({ servernonce: 'n', salt: 'aa', iterations: 1, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/user_login_proof') || url.endsWith('/api/system/user_logout')) {
      return json({ err: 0, csrf_param: 'p', csrf_token: 't' });
    }
    if (url.endsWith('/api/system/HostInfo')) return json([]);
    if (url.endsWith('/api/ntwk/wlanfilterenhance')) {
      return json([
        {
          FrequencyBand: '2.4GHz',
          ID: 'wifi-2g',
          MACAddressControlEnabled: false,
          MacFilterPolicy: 1,
          WMACAddresses: [{ MACAddress: MAC, HostName: 'Watch, Ira' }],
          BMACAddresses: [],
        },
      ]);
    }
    return new Response(`unexpected ${url}`, { status: 500 });
  }) as typeof fetch;
  try {
    const model = new RouterModel({ routerAddress: '192.168.3.1', username: 'admin' }, 'secret');
    await model.refresh();
    await assert.rejects(() => model.setDeviceName(MAC, 'Watch, Ira'), /not in the router device list/);
  } finally {
    globalThis.fetch = original;
  }
});
