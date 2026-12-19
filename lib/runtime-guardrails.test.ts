import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRateLimitWindow,
  buildRateLimitHeaders,
  normalizeCorsOrigins,
  getCorsHeaders,
  pruneExpiredJwksKeys,
  formatWebhookTargetDisplay,
  clampGraceHours,
  RateLimitWindowBucket,
} from './runtime-guardrails';

test('checkRateLimitWindow allows requests up to limit and resets after 60s window', () => {
  const buckets = new Map<string, RateLimitWindowBucket>();
  const t0 = 1_700_000_000_000;

  assert.equal(checkRateLimitWindow(buckets, 'c1', 0, t0).allowed, true);

  const r1 = checkRateLimitWindow(buckets, 'c1', 2, t0);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);

  const r2 = checkRateLimitWindow(buckets, 'c1', 2, t0 + 1000);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);

  const r3 = checkRateLimitWindow(buckets, 'c1', 2, t0 + 2000);
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
  assert.ok(r3.resetSeconds > 0);
  assert.equal(buildRateLimitHeaders(r3)['Retry-After'], String(r3.resetSeconds));

  // Separate client bucket unaffected
  assert.equal(checkRateLimitWindow(buckets, 'c2', 2, t0 + 2000).allowed, true);

  // After 60 seconds, window resets
  const r4 = checkRateLimitWindow(buckets, 'c1', 2, t0 + 60_001);
  assert.equal(r4.allowed, true);
  assert.equal(r4.remaining, 1);
});

test('normalizeCorsOrigins validates HTTPS and localhost origins and rejects wildcards', () => {
  const ok = normalizeCorsOrigins(
    'https://chatgpt.com/\nhttps://claude.ai/chat, http://localhost:3000, https://chatgpt.com'
  );
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.origins, [
    'https://chatgpt.com',
    'https://claude.ai',
    'http://localhost:3000',
  ]);

  const badWildcard = normalizeCorsOrigins('*');
  assert.equal(badWildcard.valid, false);
  assert.ok(badWildcard.invalidEntries[0].includes('wildcard'));

  const badHttp = normalizeCorsOrigins('http://example.com');
  assert.equal(badHttp.valid, false);
  assert.ok(badHttp.invalidEntries[0].includes('https://'));

  const badCreds = normalizeCorsOrigins('https://user:pass@example.com');
  assert.equal(badCreds.valid, false);
});

test('getCorsHeaders returns matching origin headers only when allowlisted', () => {
  const allowed = ['https://chatgpt.com', 'http://localhost:3000'];

  const hit = getCorsHeaders('https://chatgpt.com', allowed, 'POST, OPTIONS');
  assert.equal(hit['Access-Control-Allow-Origin'], 'https://chatgpt.com');
  assert.equal(hit['Vary'], 'Origin');
  assert.equal(hit['Access-Control-Allow-Methods'], 'POST, OPTIONS');

  const miss = getCorsHeaders('https://evil.example', allowed);
  assert.deepEqual(miss, {});
});

test('pruneExpiredJwksKeys retains only unexpired retired public keys', () => {
  const now = Date.parse('2026-12-18T12:00:00.000Z');
  const keys = [
    {
      kid: 'expired',
      publicKeyPem: 'PEM1',
      retiredAt: '2026-12-17T00:00:00.000Z',
      expiresAt: '2026-12-18T11:59:59.000Z',
    },
    {
      kid: 'active-grace',
      publicKeyPem: 'PEM2',
      retiredAt: '2026-12-18T00:00:00.000Z',
      expiresAt: '2026-12-19T00:00:00.000Z',
    },
  ];
  const kept = pruneExpiredJwksKeys(keys, now);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].kid, 'active-grace');
});

test('formatWebhookTargetDisplay masks sensitive path suffixes and query strings', () => {
  const masked = formatWebhookTargetDisplay(
    'https://hooks.slack.com/services/T000/secret_webhook_token_12345?sig=abc'
  );
  assert.ok(masked.startsWith('https://hooks.slack.com/services/T000/secr'));
  assert.ok(masked.includes('…'));
  assert.ok(!masked.includes('sig=abc'));
  assert.ok(!masked.includes('webhook_token'));
});

test('clampGraceHours clamps between 1 and 168 hours', () => {
  assert.equal(clampGraceHours(0), 1);
  assert.equal(clampGraceHours(24), 24);
  assert.equal(clampGraceHours(500), 168);
  assert.equal(clampGraceHours('bad', 12), 12);
});
