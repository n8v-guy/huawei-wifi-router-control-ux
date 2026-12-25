import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import {
  challengeFromClientData,
  createChallenge,
  rememberChallenge,
  takeChallenge,
  verifyAssertion,
  type StoredCredential,
} from './webauthn.ts';

const RP_ID = 'localhost';
const ORIGIN = 'http://localhost:8787';

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function coseKey(x: Buffer, y: Buffer): Buffer {
  // Minimal COSE_Key map for ES256: {1:2, 3:-7, -1:1, -2:x, -3:y}
  return Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    x,
    Buffer.from([0x22, 0x58, 0x20]),
    y,
  ]);
}

function authData(flags: number, counter: number): Buffer {
  const out = Buffer.alloc(37);
  createHash('sha256').update(RP_ID).digest().copy(out, 0);
  out[32] = flags;
  out.writeUInt32BE(counter, 33);
  return out;
}

function clientData(challenge: string, type: string): Buffer {
  return Buffer.from(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }));
}

function signedAssertion(flags: number, challenge: string, counter = 1) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const credential: StoredCredential = {
    id: 'cred-1',
    publicKey: b64url(coseKey(Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url'))),
    counter: 0,
  };
  const authenticatorData = authData(flags, counter);
  const client = clientData(challenge, 'webauthn.get');
  const signature = sign('sha256', Buffer.concat([authenticatorData, createHash('sha256').update(client).digest()]), {
    key: privateKey,
    dsaEncoding: 'der',
  });
  return {
    credential,
    assertion: {
      id: credential.id,
      clientDataJSON: b64url(client),
      authenticatorData: b64url(authenticatorData),
      signature: b64url(signature),
    },
  };
}

test('accepts a platform assertion only when user verification succeeded', () => {
  const challenge = createChallenge();
  rememberChallenge(challenge, 'mutate');
  const { credential, assertion } = signedAssertion(0x05, challenge);
  const next = verifyAssertion({
    assertion,
    credential,
    challenge,
    origin: ORIGIN,
    rpId: RP_ID,
  });
  assert.equal(next.counter, 1);
});

test('rejects an assertion that skipped user verification', () => {
  const challenge = createChallenge();
  rememberChallenge(challenge, 'mutate');
  const { credential, assertion } = signedAssertion(0x01, challenge);
  assert.throws(
    () =>
      verifyAssertion({
        assertion,
        credential,
        challenge,
        origin: ORIGIN,
        rpId: RP_ID,
      }),
    /user verification/i,
  );
});

test('consumes a challenge once', () => {
  const challenge = createChallenge();
  rememberChallenge(challenge, 'mutate');
  assert.equal(takeChallenge(challenge, 'mutate'), true);
  assert.equal(takeChallenge(challenge, 'mutate'), false);
});

test('rejects client data that is not valid JSON', () => {
  assert.throws(() => challengeFromClientData('not-json'), /not valid/i);
});
