import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify, type KeyObject } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir, ensureDir } from './config.ts';
import { RouterError } from './errors.ts';

export interface StoredCredential {
  id: string;
  publicKey: string;
  counter: number;
}

export interface AssertionInput {
  id: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

export interface RegistrationInput {
  id: string;
  clientDataJSON: string;
  attestationObject: string;
}

type ChallengePurpose = 'register' | 'mutate';

const challenges = new Map<string, { purpose: ChallengePurpose; expires: number }>();
const CHALLENGE_MS = 120_000;

export function createChallenge(): string {
  return randomBytes(32).toString('base64url');
}

export function rememberChallenge(challenge: string, purpose: ChallengePurpose): void {
  challenges.set(challenge, { purpose, expires: Date.now() + CHALLENGE_MS });
}

export function takeChallenge(challenge: string, purpose: ChallengePurpose): boolean {
  const row = challenges.get(challenge);
  challenges.delete(challenge);
  return !!row && row.purpose === purpose && row.expires >= Date.now();
}

function credentialFile(): string {
  return join(configDir(), 'webauthn.json');
}

export function loadCredential(): StoredCredential | null {
  const file = credentialFile();
  if (!existsSync(file)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch {
    throw new RouterError(`Cannot read ${file}.`);
  }
  if (typeof raw !== 'object' || raw === null) throw new RouterError(`Cannot read ${file}.`);
  const row = raw as Partial<StoredCredential>;
  if (typeof row.id !== 'string' || typeof row.publicKey !== 'string' || typeof row.counter !== 'number') {
    throw new RouterError(`Cannot read ${file}.`);
  }
  return { id: row.id, publicKey: row.publicKey, counter: row.counter };
}

export function saveCredential(credential: StoredCredential): void {
  const file = join(ensureDir(), 'webauthn.json');
  writeFileSync(file, JSON.stringify(credential, null, 2) + '\n', { mode: 0o600 });
  chmodSync(file, 0o600);
}

function decode(value: string): Buffer {
  return Buffer.from(value, 'base64url');
}

export function challengeFromClientData(clientDataJSON: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decode(clientDataJSON).toString('utf8')) as unknown;
  } catch {
    throw new RouterError('The unlock response was not valid.');
  }
  if (typeof parsed !== 'object' || parsed === null) throw new RouterError('The unlock response was not valid.');
  const challenge = (parsed as { challenge?: unknown }).challenge;
  if (typeof challenge !== 'string' || challenge === '') throw new RouterError('The unlock challenge did not match.');
  return challenge;
}

function equalBytes(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

function readClientData(raw: Buffer, expected: { type: string; challenge: string; origin: string }): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new RouterError('The unlock response was not valid.');
  }
  if (typeof parsed !== 'object' || parsed === null) throw new RouterError('The unlock response was not valid.');
  const data = parsed as Record<string, unknown>;
  if (data.type !== expected.type) throw new RouterError('The unlock response was not valid.');
  if (data.origin !== expected.origin) throw new RouterError('The unlock response came from the wrong page.');
  if (data.challenge !== expected.challenge) throw new RouterError('The unlock challenge did not match.');
}

function requireUserVerification(flags: number): void {
  if ((flags & 0x01) === 0) throw new RouterError('The authenticator did not confirm the user.');
  if ((flags & 0x04) === 0) throw new RouterError('Touch ID or Face ID user verification is required.');
}

function cosePublicKey(cose: Buffer): KeyObject {
  const decoded = decodeCbor(cose);
  if (!(decoded instanceof Map)) throw new RouterError('The saved unlock key is not usable.');
  const kty = decoded.get(1);
  const alg = decoded.get(3);
  if (kty === 2 && alg === -7) {
    const x = decoded.get(-2);
    const y = decoded.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y)) throw new RouterError('The saved unlock key is not usable.');
    return createPublicKey({
      key: { kty: 'EC', crv: 'P-256', x: x.toString('base64url'), y: y.toString('base64url') },
      format: 'jwk',
    });
  }
  if (kty === 3 && alg === -257) {
    const n = decoded.get(-1);
    const e = decoded.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) throw new RouterError('The saved unlock key is not usable.');
    return createPublicKey({
      key: { kty: 'RSA', n: n.toString('base64url'), e: e.toString('base64url') },
      format: 'jwk',
    });
  }
  throw new RouterError('The saved unlock key is not usable.');
}

export function verifyAssertion(input: {
  assertion: AssertionInput;
  credential: StoredCredential;
  challenge: string;
  origin: string;
  rpId: string;
}): StoredCredential {
  if (input.assertion.id !== input.credential.id) throw new RouterError('The unlock key did not match.');
  const client = decode(input.assertion.clientDataJSON);
  const authenticatorData = decode(input.assertion.authenticatorData);
  const signature = decode(input.assertion.signature);
  if (authenticatorData.length < 37) throw new RouterError('The unlock response was not valid.');
  readClientData(client, { type: 'webauthn.get', challenge: input.challenge, origin: input.origin });
  const rpHash = createHash('sha256').update(input.rpId).digest();
  if (!equalBytes(authenticatorData.subarray(0, 32), rpHash)) throw new RouterError('The unlock response was not valid.');
  requireUserVerification(authenticatorData[32] ?? 0);
  const counter = authenticatorData.readUInt32BE(33);
  if (input.credential.counter > 0 && counter > 0 && counter <= input.credential.counter) {
    throw new RouterError('The unlock response was already used.');
  }
  const key = cosePublicKey(decode(input.credential.publicKey));
  const signed = Buffer.concat([authenticatorData, createHash('sha256').update(client).digest()]);
  const ok = verify('sha256', signed, { key, dsaEncoding: 'der' }, signature);
  if (!ok) throw new RouterError('The unlock signature was not valid.');
  return { ...input.credential, counter: Math.max(input.credential.counter, counter) };
}

export function readRegistration(input: {
  registration: RegistrationInput;
  challenge: string;
  origin: string;
  rpId: string;
}): StoredCredential {
  const client = decode(input.registration.clientDataJSON);
  readClientData(client, { type: 'webauthn.create', challenge: input.challenge, origin: input.origin });
  const attestation = decodeCbor(decode(input.registration.attestationObject));
  if (!(attestation instanceof Map)) throw new RouterError('The unlock registration was not valid.');
  const authData = attestation.get('authData');
  if (!Buffer.isBuffer(authData) || authData.length < 55) throw new RouterError('The unlock registration was not valid.');
  const rpHash = createHash('sha256').update(input.rpId).digest();
  if (!equalBytes(authData.subarray(0, 32), rpHash)) throw new RouterError('The unlock registration was not valid.');
  const flags = authData[32] ?? 0;
  requireUserVerification(flags);
  if ((flags & 0x40) === 0) throw new RouterError('The unlock registration was not valid.');
  const counter = authData.readUInt32BE(33);
  const idLen = authData.readUInt16BE(53);
  const idStart = 55;
  const idEnd = idStart + idLen;
  if (authData.length < idEnd) throw new RouterError('The unlock registration was not valid.');
  const id = authData.subarray(idStart, idEnd).toString('base64url');
  if (id !== input.registration.id) throw new RouterError('The unlock registration was not valid.');
  const publicKey = authData.subarray(idEnd);
  cosePublicKey(publicKey);
  return { id, publicKey: publicKey.toString('base64url'), counter };
}

function decodeCbor(buf: Buffer): unknown {
  const state = { buf, offset: 0 };
  const value = readCbor(state);
  return value;
}

function readCbor(state: { buf: Buffer; offset: number }): unknown {
  if (state.offset >= state.buf.length) throw new RouterError('The unlock data was not valid.');
  const first = state.buf[state.offset++]!;
  const major = first >> 5;
  const additional = first & 31;
  const length = readLength(state, additional);
  if (major === 0) return length;
  if (major === 1) return -1 - length;
  if (major === 2) return readBytes(state, length);
  if (major === 3) return readBytes(state, length).toString('utf8');
  if (major === 4) {
    const items: unknown[] = [];
    for (let i = 0; i < length; i++) items.push(readCbor(state));
    return items;
  }
  if (major === 5) {
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < length; i++) map.set(readCbor(state), readCbor(state));
    return map;
  }
  if (major === 7 && additional === 20) return false;
  if (major === 7 && additional === 21) return true;
  if (major === 7 && additional === 22) return null;
  throw new RouterError('The unlock data was not valid.');
}

function readLength(state: { buf: Buffer; offset: number }, additional: number): number {
  if (additional < 24) return additional;
  if (additional === 24) return readBytes(state, 1)[0]!;
  if (additional === 25) return readBytes(state, 2).readUInt16BE(0);
  if (additional === 26) return readBytes(state, 4).readUInt32BE(0);
  throw new RouterError('The unlock data was not valid.');
}

function readBytes(state: { buf: Buffer; offset: number }, length: number): Buffer {
  const end = state.offset + length;
  if (end > state.buf.length) throw new RouterError('The unlock data was not valid.');
  const out = state.buf.subarray(state.offset, end);
  state.offset = end;
  return out;
}
