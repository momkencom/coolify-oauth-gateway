import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  signStatelessPayload,
  verifyStatelessPayload,
  isValidEightDigitKey,
  hashApprovalKey,
  verifyApprovalKeyHash,
  verifyPlaintextApprovalKey,
  verifyPkceChallenge,
  SignedTokenPayload,
} from './oauth-crypto';

test('isValidEightDigitKey enforces strictly 8 numeric digits', () => {
  assert.equal(isValidEightDigitKey('48291037'), true);
  assert.equal(isValidEightDigitKey('00000000'), true);
  assert.equal(isValidEightDigitKey('1234567'), false);
  assert.equal(isValidEightDigitKey('123456789'), false);
  assert.equal(isValidEightDigitKey('1234abcd'), false);
  assert.equal(isValidEightDigitKey(''), false);
});

test('scrypt approval key hashing and plaintext verification work with timing-safe equality', () => {
  const stored = hashApprovalKey('48291037');
  assert.equal(verifyApprovalKeyHash('48291037', stored), true);
  assert.equal(verifyApprovalKeyHash('00000000', stored), false);
  assert.equal(verifyApprovalKeyHash('invalid', stored), false);

  assert.equal(verifyPlaintextApprovalKey('48291037', '48291037'), true);
  assert.equal(verifyPlaintextApprovalKey('48291038', '48291037'), false);
});

test('signStatelessPayload and verifyStatelessPayload validate type, signature, and expiration', () => {
  const payload: SignedTokenPayload = {
    typ: 'access',
    jti: 'jti_123',
    clientId: 'coolify_gpt_client_849201',
    clientName: 'ChatGPT',
    scopes: ['coolify:read', 'mcp:execute'],
    iat: Date.now(),
    exp: Date.now() + 60_000,
  };

  const token = signStatelessPayload(payload);
  const verified = verifyStatelessPayload<SignedTokenPayload>(token, 'access');
  assert.ok(verified);
  assert.equal(verified?.clientId, 'coolify_gpt_client_849201');
  assert.deepEqual(verified?.scopes, ['coolify:read', 'mcp:execute']);

  // Wrong expected type
  assert.equal(verifyStatelessPayload(token, 'refresh'), null);

  // Tampered payload
  const [, sig] = token.split('.');
  const tampered = Buffer.from(JSON.stringify({ ...payload, clientId: 'attacker' })).toString('base64url');
  assert.equal(verifyStatelessPayload(`${tampered}.${sig}`, 'access'), null);

  // Expired token
  const expiredToken = signStatelessPayload({ ...payload, exp: Date.now() - 1000 });
  assert.equal(verifyStatelessPayload(expiredToken, 'access'), null);
});

test('verifyPkceChallenge verifies S256 and plain code challenges accurately', () => {
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const s256Challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

  assert.equal(verifyPkceChallenge(verifier, s256Challenge, 'S256'), true);
  assert.equal(verifyPkceChallenge('wrong-verifier', s256Challenge, 'S256'), false);
  assert.equal(verifyPkceChallenge(verifier, verifier, 'plain'), true);
});
