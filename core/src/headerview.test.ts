import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headerViewFromSearch, viewChangeNeedsVerification, whitelistModeNeedsVerification } from './headerview.ts';

test('reads Tech from the tech query flag', () => {
  assert.equal(headerViewFromSearch('1'), 'tech');
});

test('uses the default summary when tech is not requested', () => {
  assert.equal(headerViewFromSearch(null), '');
  assert.equal(headerViewFromSearch('0'), '');
});

test('ignores a leftover whitelist query flag when choosing the view', () => {
  assert.equal(headerViewFromSearch(null), '');
});

test('does not ask for verification when switching Tech or Default', () => {
  assert.equal(viewChangeNeedsVerification(), false);
});

test('asks for verification when changing whitelist mode', () => {
  assert.equal(whitelistModeNeedsVerification(), true);
});
