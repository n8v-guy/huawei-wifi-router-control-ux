import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearPasswordCookieHeader,
  clearUnlockCookieHeader,
  passwordCookieHeader,
  passwordForRequest,
  readPasswordCookie,
  readUnlockCookie,
  unlockCookieHeader,
} from './cookie.ts';

test('reads the router password from the Cookie header', () => {
  assert.equal(readPasswordCookie('theme=dark; router_password=s3cret%21; other=1'), 's3cret!');
});

test('returns an empty password when the cookie is missing', () => {
  assert.equal(readPasswordCookie('theme=dark'), '');
  assert.equal(readPasswordCookie(undefined), '');
});

test('round-trips the password cookie and keeps host-only HttpOnly flags', () => {
  const header = passwordCookieHeader('s3cret!');
  assert.equal(readPasswordCookie(header), 's3cret!');
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Strict/);
  assert.match(header, /Path=\//);
  assert.doesNotMatch(header, /Domain=/);
  assert.doesNotMatch(header, /Secure/);
});

test('clears the router password cookie', () => {
  const header = clearPasswordCookieHeader();
  assert.equal(readPasswordCookie(`router_password=; ${header}`), '');
  assert.match(header, /Max-Age=0/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Strict/);
  assert.match(header, /Path=\//);
});

test('returns no password when a request has no cookie', () => {
  assert.equal(passwordForRequest(undefined), '');
  assert.equal(passwordForRequest('theme=dark'), '');
});

test('uses the cookie password when the request includes one', () => {
  assert.equal(passwordForRequest('router_password=from-cookie'), 'from-cookie');
});

test('uses a password submitted on this request when the cookie is not stored yet', () => {
  assert.equal(passwordForRequest(undefined, 'just-saved'), 'just-saved');
});

test('reads the unlock token from the Cookie header', () => {
  assert.equal(readUnlockCookie('router_password=s3cret; router_unlock=abc%2F123'), 'abc/123');
});

test('round-trips the unlock cookie as a host-only session cookie', () => {
  const header = unlockCookieHeader('tok+en');
  assert.equal(readUnlockCookie(header), 'tok+en');
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Strict/);
  assert.match(header, /Path=\//);
  assert.doesNotMatch(header, /Domain=/);
  assert.doesNotMatch(header, /Max-Age=/);
  assert.doesNotMatch(header, /Secure/);
});

test('clears the unlock cookie', () => {
  const header = clearUnlockCookieHeader();
  assert.equal(readUnlockCookie(`router_unlock=; ${header}`), '');
  assert.match(header, /Max-Age=0/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Strict/);
});
