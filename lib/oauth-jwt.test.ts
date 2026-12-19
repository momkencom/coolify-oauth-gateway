import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  extractUnverifiedJwtHeaderAndClaims,
  isJwtFormat,
  signRs256AccessJwt,
  verifyRs256AccessJwt,
} from './oauth-jwt';

function generateTestKeyPair() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

test('signRs256AccessJwt and verifyRs256AccessJwt validate signature, claims, and kid', () => {
  const { publicKey, privateKey } = generateTestKeyPair();
  const nowMs = Date.now();
  const token = signRs256AccessJwt(
    {
      issuer: 'https://gw.example.com',
      audience: 'https://gw.example.com/mcp',
      clientId: 'cid_123',
      clientName: 'ChatGPT Connector',
      scopes: ['coolify:read', 'mcp:execute'],
      jti: 'jti_abc',
      iatMs: nowMs,
      expMs: nowMs + 3600_000,
      kid: 'kid-001',
    },
    privateKey
  );

  assert.equal(isJwtFormat(token), true);
  assert.equal(isJwtFormat('at_legacy_token'), false);

  const inspected = extractUnverifiedJwtHeaderAndClaims(token);
  assert.ok(inspected);
  assert.equal(inspected.header.alg, 'RS256');
  assert.equal(inspected.header.typ, 'JWT');
  assert.equal(inspected.header.kid, 'kid-001');
  assert.equal(inspected.claims.sub, 'cid_123');
  assert.equal(inspected.claims.scope, 'coolify:read mcp:execute');

  const verified = verifyRs256AccessJwt(token, publicKey, {
    nowMs,
    expectedKid: 'kid-001',
  });
  assert.ok(verified);
  assert.equal(verified.clientId, 'cid_123');
  assert.deepEqual(verified.scopes, ['coolify:read', 'mcp:execute']);
  assert.equal(verified.jti, 'jti_abc');
});

test('verifyRs256AccessJwt rejects tampered payload, wrong key, wrong kid, and expired tokens', () => {
  const keyA = generateTestKeyPair();
  const keyB = generateTestKeyPair();
  const nowMs = Date.now();

  const token = signRs256AccessJwt(
    {
      issuer: 'https://gw.example.com',
      audience: 'https://gw.example.com/mcp',
      clientId: 'cid_123',
      clientName: 'ChatGPT Connector',
      scopes: ['coolify:read'],
      jti: 'jti_xyz',
      iatMs: nowMs,
      expMs: nowMs + 60_000,
      kid: 'kid-a',
    },
    keyA.privateKey
  );

  // Tampered payload
  const [h, , s] = token.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({
      iss: 'https://gw.example.com',
      sub: 'cid_admin',
      aud: 'https://gw.example.com/mcp',
      client_id: 'cid_admin',
      scope: 'coolify:deploy',
      jti: 'jti_xyz',
      iat: Math.floor(nowMs / 1000),
      exp: Math.floor(nowMs / 1000) + 3600,
      typ: 'access',
    })
  ).toString('base64url');
  assert.equal(verifyRs256AccessJwt(`${h}.${forgedPayload}.${s}`, keyA.publicKey), null);

  // Wrong public key
  assert.equal(verifyRs256AccessJwt(token, keyB.publicKey), null);

  // Wrong expected kid
  assert.equal(verifyRs256AccessJwt(token, keyA.publicKey, { expectedKid: 'kid-other' }), null);

  // Expired token
  assert.equal(
    verifyRs256AccessJwt(token, keyA.publicKey, { nowMs: nowMs + 120_000 }),
    null
  );

  // Algorithm none attack
  const noneHeader = Buffer.from(
    JSON.stringify({ alg: 'none', typ: 'JWT', kid: 'kid-a' })
  ).toString('base64url');
  assert.equal(
    verifyRs256AccessJwt(`${noneHeader}.${token.split('.')[1]}.${s}`, keyA.publicKey),
    null
  );
});
