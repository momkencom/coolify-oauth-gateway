import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  timingSafeStringEqual,
  normalizeAuthorizePostBody,
  normalizeClientCredentialsScopes,
  buildAuthorizationServerMetadata,
  buildOidcDiscoveryMetadata,
  extractPublicRsaJwk,
  SUPPORTED_OAUTH_SCOPES,
} from './oauth-protocol';

test('timingSafeStringEqual matches identical strings and rejects different values or lengths', () => {
  assert.equal(timingSafeStringEqual('secret_abc_123', 'secret_abc_123'), true);
  assert.equal(timingSafeStringEqual('secret_abc_123', 'secret_abc_124'), false);
  assert.equal(timingSafeStringEqual('short', 'much_longer_secret'), false);
  assert.equal(timingSafeStringEqual('', ''), true);
});

test('normalizeAuthorizePostBody accepts both snake_case and camelCase fields', () => {
  const snake = normalizeAuthorizePostBody({
    client_id: 'cid_snake',
    redirect_uri: 'https://chatgpt.com/connector/oauth/cb',
    response_type: 'code',
    scope: 'coolify:read mcp:execute',
    state: 'st_1',
    code_challenge: 'challenge_abc',
    code_challenge_method: 'S256',
    resource: 'https://coolify.dev.momken.com/mcp',
    approval_key: '12345678',
  });
  assert.equal(snake.clientId, 'cid_snake');
  assert.equal(snake.redirectUri, 'https://chatgpt.com/connector/oauth/cb');
  assert.equal(snake.codeChallenge, 'challenge_abc');
  assert.equal(snake.codeChallengeMethod, 'S256');
  assert.equal(snake.requestedResource, 'https://coolify.dev.momken.com/mcp');
  assert.equal(snake.approvalKey, '12345678');

  const camel = normalizeAuthorizePostBody({
    clientId: 'cid_camel',
    redirectUri: 'http://localhost:3000/cb',
    scope: 'coolify:read',
    codeChallenge: 'challenge_xyz',
    codeChallengeMethod: 'S256',
    approvalKey: '87654321',
    action: 'deny',
  });
  assert.equal(camel.clientId, 'cid_camel');
  assert.equal(camel.redirectUri, 'http://localhost:3000/cb');
  assert.equal(camel.codeChallenge, 'challenge_xyz');
  assert.equal(camel.codeChallengeMethod, 'S256');
  assert.equal(camel.approvalKey, '87654321');
  assert.equal(camel.action, 'deny');
  assert.equal(camel.requestedResource, null);
});

test('normalizeClientCredentialsScopes enforces client allowlist and defaults cleanly', () => {
  const supported = new Set<string>(SUPPORTED_OAUTH_SCOPES);
  assert.deepEqual(
    normalizeClientCredentialsScopes('', ['coolify:read', 'coolify:deploy'], supported),
    ['coolify:read']
  );
  assert.deepEqual(
    normalizeClientCredentialsScopes('coolify:read coolify:deploy', ['coolify:read', 'coolify:deploy'], supported),
    ['coolify:read', 'coolify:deploy']
  );
  assert.equal(
    normalizeClientCredentialsScopes('coolify:write', ['coolify:read'], supported),
    null
  );
  assert.equal(
    normalizeClientCredentialsScopes('unknown:scope', ['coolify:read'], supported),
    null
  );
});

test('authorization server and OIDC discovery metadata include client_credentials and JWKS URI', () => {
  const asMeta = buildAuthorizationServerMetadata('https://coolify.dev.momken.com');
  assert.equal(asMeta.issuer, 'https://coolify.dev.momken.com');
  assert.equal(asMeta.jwks_uri, 'https://coolify.dev.momken.com/.well-known/jwks.json');
  assert.ok(asMeta.grant_types_supported.includes('client_credentials'));

  const oidcMeta = buildOidcDiscoveryMetadata('https://coolify.dev.momken.com');
  assert.equal(oidcMeta.issuer, 'https://coolify.dev.momken.com');
  assert.deepEqual(oidcMeta.id_token_signing_alg_values_supported, ['RS256']);
  assert.deepEqual(oidcMeta.ui_locales_supported, ['en', 'ar']);
});

test('extractPublicRsaJwk exports only public RSA parameters without private fields', () => {
  const { publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const jwk = extractPublicRsaJwk(publicKey, 'test-kid-1');
  assert.equal(jwk.kty, 'RSA');
  assert.equal(jwk.use, 'sig');
  assert.equal(jwk.alg, 'RS256');
  assert.equal(jwk.kid, 'test-kid-1');
  assert.ok(jwk.n.length > 50);
  assert.ok(jwk.e.length > 0);
  assert.equal('d' in jwk, false);
  assert.equal('p' in jwk, false);
});
