#!/usr/bin/env node
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, saveConfig } from './config.ts';
import {
  clearPasswordCookieHeader,
  clearUnlockCookieHeader,
  passwordCookieHeader,
  passwordForRequest,
  readPasswordCookie,
  readUnlockCookie,
  unlockCookieHeader,
} from './cookie.ts';
import { isAuthFailure, RouterError } from './errors.ts';
import { DEVICE_NAME_MAX, filterDevices, nameWordSuggestions } from './filter.ts';
import { parseJsonObject } from './json.ts';
import { defaultSortDevices, parseDeviceListView, parseSortRequest, sortDevices } from './sort.ts';
import { RouterModel } from './model.ts';
import { parseMac } from './types.ts';
import {
  challengeFromClientData,
  createChallenge,
  loadCredential,
  readRegistration,
  rememberChallenge,
  saveCredential,
  takeChallenge,
  verifyAssertion,
  type AssertionInput,
  type RegistrationInput,
} from './webauthn.ts';
import { UnlockSession, holdsVerificationAfterLogin } from './unlock.ts';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 8787);
const RP_ID = 'localhost';
const ORIGIN = `http://localhost:${PORT}`;
const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'web', 'index.html'));

const loadedConfig = loadConfig();
saveConfig(loadedConfig);
const model = new RouterModel(loadedConfig, '');
const unlockSession = new UnlockSession();
let blockedPassword = '';
let blockedMessage = '';
let blockedUntil = 0;
let loadedPassword = '';

function send(
  res: ServerResponse,
  httpStatus: number,
  body: unknown,
  type = 'application/json; charset=utf-8',
  extra: Record<string, string | string[]> = {},
): void {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(httpStatus, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    ...extra,
  });
  res.end(payload);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.trim() === '') return {};
  return parseJsonObject(raw, 'Expected a JSON object.');
}

function queryText(url: URL): { text: string } {
  return { text: url.searchParams.get('q') ?? '' };
}

function requestPassword(req: IncomingMessage, submitted = ''): string {
  return passwordForRequest(req.headers.cookie, submitted);
}

function authorize(req: IncomingMessage, submitted = ''): void {
  const password = requestPassword(req, submitted);
  if (password === '') throw new RouterError('Set the router address and password first.');
  model.setPassword(password);
}

function grantUnlock(): Record<string, string> {
  return { 'Set-Cookie': unlockCookieHeader(unlockSession.unlock()) };
}

function lockUnlock(): Record<string, string> {
  unlockSession.lock();
  return { 'Set-Cookie': clearUnlockCookieHeader() };
}

function requireFreshVerification(req: IncomingMessage, body: Record<string, unknown>): Record<string, string> {
  authorize(req);
  const credential = loadCredential();
  if (!credential) {
    if (body.registration === undefined) {
      throw new RouterError('Set up Touch ID or Face ID before changing the router.');
    }
    const registration = readRegistrationBody(body.registration);
    const challenge = challengeFromClientData(registration.clientDataJSON);
    if (!takeChallenge(challenge, 'register')) throw new RouterError('The unlock challenge did not match.');
    saveCredential(readRegistration({ registration, challenge, origin: ORIGIN, rpId: RP_ID }));
    return grantUnlock();
  }
  if (body.assertion === undefined && unlockSession.allows(readUnlockCookie(req.headers.cookie))) {
    return {};
  }
  const assertion = readAssertion(body.assertion);
  const challenge = challengeFromClientData(assertion.clientDataJSON);
  if (!takeChallenge(challenge, 'mutate')) throw new RouterError('Touch ID or Face ID user verification is required.');
  saveCredential(verifyAssertion({ assertion, credential, challenge, origin: ORIGIN, rpId: RP_ID }));
  return grantUnlock();
}

function readAssertion(value: unknown): AssertionInput {
  if (typeof value !== 'object' || value === null) throw new RouterError('Touch ID or Face ID user verification is required.');
  const row = value as Record<string, unknown>;
  if (
    typeof row.id !== 'string' ||
    typeof row.clientDataJSON !== 'string' ||
    typeof row.authenticatorData !== 'string' ||
    typeof row.signature !== 'string'
  ) {
    throw new RouterError('Touch ID or Face ID user verification is required.');
  }
  return {
    id: row.id,
    clientDataJSON: row.clientDataJSON,
    authenticatorData: row.authenticatorData,
    signature: row.signature,
  };
}

function readRegistrationBody(value: unknown): RegistrationInput {
  if (typeof value !== 'object' || value === null) throw new RouterError('The unlock registration was not valid.');
  const row = value as Record<string, unknown>;
  if (
    typeof row.id !== 'string' ||
    typeof row.clientDataJSON !== 'string' ||
    typeof row.attestationObject !== 'string'
  ) {
    throw new RouterError('The unlock registration was not valid.');
  }
  return { id: row.id, clientDataJSON: row.clientDataJSON, attestationObject: row.attestationObject };
}

function requestHost(req: IncomingMessage): string {
  return (req.headers.host ?? '').split(':')[0] ?? '';
}

async function refreshRouter(reconcile: boolean): Promise<void> {
  if (blockedPassword !== '' && model.password === blockedPassword) {
    if (blockedUntil === 0 || Date.now() < blockedUntil) {
      throw new RouterError(blockedMessage, blockedUntil === 0 ? 'auth' : 'temporary');
    }
  }
  try {
    await model.refresh();
    if (reconcile) await model.reconcile();
    loadedPassword = model.password;
    blockedPassword = '';
    blockedMessage = '';
    blockedUntil = 0;
  } catch (error) {
    if (error instanceof RouterError && (error.kind === 'auth' || error.kind === 'locked')) {
      blockedPassword = model.password;
      blockedMessage = error.message;
      blockedUntil = 0;
    } else if (error instanceof RouterError && error.kind === 'temporary') {
      blockedPassword = model.password;
      blockedMessage = error.message;
      blockedUntil = Date.now() + 60_000;
    }
    throw error;
  }
}

async function state(url: URL, refresh: boolean): Promise<unknown> {
  if (model.configured() && (refresh || model.lastUpdated === null || loadedPassword !== model.password)) {
    await refreshRouter(false);
  }
  const snap = model.snapshot();
  const filtered = filterDevices(snap.devices, queryText(url));
  const view = parseDeviceListView(url.searchParams.get('tech'));
  const request = parseSortRequest(view, url.searchParams.get('sort'), url.searchParams.get('dir'));
  return {
    ...snap,
    devices: request ? sortDevices(filtered, request, Date.now(), snap.whitelistMode) : defaultSortDevices(filtered, snap.whitelistMode),
    suggestions: nameWordSuggestions(snap.devices.filter((device) => device.named).map((device) => device.name)),
    nameMax: DEVICE_NAME_MAX,
  };
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
  if (requestHost(req) === '127.0.0.1') {
    res.writeHead(302, { Location: `http://localhost:${PORT}${url.pathname}${url.search}`, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    send(res, 200, page, 'text/html; charset=utf-8');
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/session') {
    const passwordSet = readPasswordCookie(req.headers.cookie) !== '';
    send(res, 200, {
      passwordSet,
      enrolled: loadCredential() !== null,
      routerAddress: model.config.routerAddress,
      username: model.config.username,
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/webauthn/register/options') {
    authorize(req);
    const challenge = createChallenge();
    rememberChallenge(challenge, 'register');
    send(res, 200, {
      challenge,
      rp: { name: 'Router devices', id: RP_ID },
      user: { id: Buffer.from('router-local').toString('base64url'), name: 'router', displayName: 'Router' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/webauthn/register') {
    authorize(req);
    const body = await readJson(req);
    const registration = readRegistrationBody(body);
    const challenge = challengeFromClientData(registration.clientDataJSON);
    if (!takeChallenge(challenge, 'register')) throw new RouterError('The unlock challenge did not match.');
    saveCredential(readRegistration({ registration, challenge, origin: ORIGIN, rpId: RP_ID }));
    send(res, 200, { enrolled: true });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/webauthn/unlock/options') {
    authorize(req);
    const credential = loadCredential();
    if (!credential) throw new RouterError('Set up Touch ID or Face ID first.');
    const purpose = url.searchParams.get('purpose');
    if (purpose !== 'mutate') throw new RouterError('Unknown unlock purpose.');
    const challenge = createChallenge();
    rememberChallenge(challenge, 'mutate');
    send(res, 200, {
      challenge,
      rpId: RP_ID,
      timeout: 60000,
      userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: credential.id }],
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/webauthn/lock') {
    send(res, 200, { locked: true }, 'application/json; charset=utf-8', lockUnlock());
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/webauthn/hold') {
    const body = await readJson(req);
    const password = typeof body.password === 'string' ? body.password : '';
    const cookiePassword = readPasswordCookie(req.headers.cookie);
    if (!holdsVerificationAfterLogin(password) || password !== cookiePassword) {
      throw new RouterError('Enter the router password to skip verification after login.');
    }
    authorize(req);
    send(res, 200, { held: true }, 'application/json; charset=utf-8', grantUnlock());
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/state') {
    const password = requestPassword(req);
    if (password === '') {
      send(res, 200, model.signedOutSnapshot());
      return;
    }
    authorize(req);
    send(res, 200, await state(url, url.searchParams.get('refresh') === '1'));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/refresh') {
    authorize(req);
    await refreshRouter(true);
    send(res, 200, await state(url, false));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/logout') {
    model.setPassword('');
    await model.close();
    send(res, 200, model.signedOutSnapshot(), 'application/json; charset=utf-8', {
      'Set-Cookie': [clearPasswordCookieHeader(), clearUnlockCookieHeader()],
    });
    unlockSession.lock();
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/settings') {
    const body = await readJson(req);
    const password = typeof body.password === 'string' ? body.password : '';
    authorize(req, password);
    const routerAddress = typeof body.routerAddress === 'string' ? body.routerAddress : '';
    const username = typeof body.username === 'string' ? body.username : model.config.username;
    if (routerAddress.trim() === '') throw new RouterError('Give a router address.');
    model.applySettings({ routerAddress, username, password: model.password });
    const cookies: string[] = [];
    if (password !== '') cookies.push(passwordCookieHeader(password));
    try {
      await refreshRouter(true);
      if (holdsVerificationAfterLogin(password)) cookies.push(unlockCookieHeader(unlockSession.unlock()));
      send(res, 200, await state(url, false), 'application/json; charset=utf-8', { 'Set-Cookie': cookies });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const httpStatus = isAuthFailure(error) ? 401 : 400;
      send(res, httpStatus, { error: message }, 'application/json; charset=utf-8', cookies.length > 0 ? { 'Set-Cookie': cookies } : {});
    }
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/whitelist-mode') {
    const body = await readJson(req);
    if (typeof body.on !== 'boolean') throw new RouterError('Send { "on": true } or { "on": false }.');
    const extra = requireFreshVerification(req, body);
    await refreshRouter(true);
    await model.setWhitelistMode(body.on);
    send(res, 200, await state(url, false), 'application/json; charset=utf-8', extra);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/whitelist') {
    const body = await readJson(req);
    const mac = parseMac(typeof body.mac === 'string' ? body.mac : '');
    if (typeof body.whitelisted !== 'boolean') throw new RouterError('Send whitelisted true or false.');
    const extra = requireFreshVerification(req, body);
    await refreshRouter(true);
    await model.setWhitelisted(mac, body.whitelisted);
    send(res, 200, await state(url, false), 'application/json; charset=utf-8', extra);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/forget') {
    const body = await readJson(req);
    const mac = parseMac(typeof body.mac === 'string' ? body.mac : '');
    const extra = requireFreshVerification(req, body);
    await refreshRouter(true);
    await model.forgetDevice(mac);
    send(res, 200, await state(url, false), 'application/json; charset=utf-8', extra);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/device-name') {
    const body = await readJson(req);
    const mac = parseMac(typeof body.mac === 'string' ? body.mac : '');
    if (typeof body.name !== 'string') throw new RouterError('Send a device name.');
    const extra = requireFreshVerification(req, body);
    await refreshRouter(true);
    await model.setDeviceName(mac, body.name);
    send(res, 200, await state(url, false), 'application/json; charset=utf-8', extra);
    return;
  }
  send(res, 404, { error: 'Not found' });
}

let queue = Promise.resolve();

const server = createServer((req, res) => {
  const run = queue.then(() => handle(req, res));
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  run.catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    const httpStatus = isAuthFailure(error) ? 401 : 400;
    send(res, httpStatus, { error: message, locked: error instanceof RouterError && error.kind === 'locked' });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Router view: http://localhost:${PORT}`);
});
const loopback6 = createServer((req, res) => {
  server.emit('request', req, res);
});
loopback6.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
loopback6.listen(PORT, '::1');

async function shutdown(): Promise<void> {
  await model.close();
  server.close();
  loopback6.close();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
