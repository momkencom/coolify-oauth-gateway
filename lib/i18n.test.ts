import test from 'node:test';
import assert from 'node:assert/strict';
import { getLocaleDirection, isValidLocale, MESSAGES } from './i18n';

test('getLocaleDirection maps ar to rtl and en to ltr', () => {
  assert.equal(getLocaleDirection('ar'), 'rtl');
  assert.equal(getLocaleDirection('en'), 'ltr');
});

test('isValidLocale accepts only en and ar', () => {
  assert.equal(isValidLocale('en'), true);
  assert.equal(isValidLocale('ar'), true);
  assert.equal(isValidLocale('fr'), false);
  assert.equal(isValidLocale(null), false);
});

test('MESSAGES en and ar have identical non-empty keys', () => {
  const enKeys = Object.keys(MESSAGES.en).sort();
  const arKeys = Object.keys(MESSAGES.ar).sort();
  assert.deepEqual(enKeys, arKeys);

  for (const key of enKeys) {
    const k = key as keyof typeof MESSAGES.en;
    assert.ok(MESSAGES.en[k].trim().length > 0, `Missing EN text for ${key}`);
    assert.ok(MESSAGES.ar[k].trim().length > 0, `Missing AR text for ${key}`);
  }
});
