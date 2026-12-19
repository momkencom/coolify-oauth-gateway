import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateJwksDocument,
  hasPrivateJwkMaterial,
  summarizeConformanceChecks,
} from './conformance-checker';

test('evaluateJwksDocument accepts public RSA JWKs and rejects leaked private fields', () => {
  const valid = evaluateJwksDocument({
    keys: [
      { kty: 'RSA', use: 'sig', alg: 'RS256', kid: 'gw-1', n: 'abc', e: 'AQAB' },
    ],
  });
  assert.equal(valid.status, 'pass');

  const leaked = evaluateJwksDocument({
    keys: [
      { kty: 'RSA', use: 'sig', alg: 'RS256', kid: 'gw-1', n: 'abc', e: 'AQAB', d: 'secret' },
    ],
  });
  assert.equal(leaked.status, 'fail');
  assert.equal(hasPrivateJwkMaterial({ d: 'secret' }), true);
  assert.equal(hasPrivateJwkMaterial({ n: 'abc', e: 'AQAB' }), false);

  assert.equal(evaluateJwksDocument({ keys: [] }).status, 'fail');
});

test('summarizeConformanceChecks computes overall status accurately', () => {
  const allPass = summarizeConformanceChecks([
    { id: '1', labelKey: 'confCheckAuthMeta', endpoint: '/', status: 'pass', detail: '', latencyMs: 1 },
    { id: '2', labelKey: 'confCheckJwks', endpoint: '/', status: 'pass', detail: '', latencyMs: 1 },
  ]);
  assert.equal(allPass.overall, 'pass');
  assert.equal(allPass.passed, 2);

  const withWarn = summarizeConformanceChecks([
    { id: '1', labelKey: 'confCheckAuthMeta', endpoint: '/', status: 'pass', detail: '', latencyMs: 1 },
    { id: '2', labelKey: 'confCheckUpstream', endpoint: '/', status: 'warn', detail: '', latencyMs: 1 },
  ]);
  assert.equal(withWarn.overall, 'warn');
  assert.equal(withWarn.warnings, 1);

  const withFail = summarizeConformanceChecks([
    { id: '1', labelKey: 'confCheckMcpGate', endpoint: '/', status: 'fail', detail: '', latencyMs: 1 },
    { id: '2', labelKey: 'confCheckUpstream', endpoint: '/', status: 'warn', detail: '', latencyMs: 1 },
  ]);
  assert.equal(withFail.overall, 'fail');
  assert.equal(withFail.failed, 1);
});
