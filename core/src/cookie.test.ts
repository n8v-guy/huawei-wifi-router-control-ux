import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearPasswordCookieHeader,
  cookieAttributes,
  passwordCookieHeader,
  passwordForRequest,
  readPasswordCookie,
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
  const attrs = cookieAttributes(header);
  assert.equal(attrs.httponly, '');
  assert.equal(attrs.samesite, 'Strict');
  assert.equal(attrs.path, '/');
  assert.equal(attrs.domain, undefined);
  assert.equal(attrs.secure, undefined);
});

test('clears the router password cookie', () => {
  const header = clearPasswordCookieHeader();
  assert.equal(readPasswordCookie(`router_password=; ${header}`), '');
  const attrs = cookieAttributes(header);
  assert.equal(attrs['max-age'], '0');
  assert.equal(attrs.httponly, '');
  assert.equal(attrs.samesite, 'Strict');
  assert.equal(attrs.path, '/');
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
