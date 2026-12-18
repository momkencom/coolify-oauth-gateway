import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateOAuthState,
  buildAuthorizationRequestUrl,
  parseAuthorizationRedirect,
  buildTokenExchangeRequest,
  redactTokenValue,
  formatUtcTimestamp,
} from './oauth-simulator-utils';

test('generateOAuthState produces URL-safe random state strings', () => {
  const s1 = generateOAuthState();
  const s2 = generateOAuthState();
  assert.match(s1, /^[A-Za-z0-9_-]{16,}$/);
  assert.notEqual(s1, s2);
});

test('buildAuthorizationRequestUrl constructs RFC 6749 + PKCE + resource URL', () => {
  const url = buildAuthorizationRequestUrl({
    origin: 'https://gateway.example.com',
    clientId: 'coolify_ai_123',
    redirectUri: 'https://chatgpt.com/connector/oauth/cb',
    scope: 'coolify:read mcp:execute',
    state: 'state_abc',
    codeChallenge: 'challenge_xyz',
    resource: 'https://gateway.example.com/server/mcp',
  });

  const parsed = new URL(url);
  assert.equal(parsed.pathname, '/api/oauth/authorize');
  assert.equal(parsed.searchParams.get('response_type'), 'code');
  assert.equal(parsed.searchParams.get('client_id'), 'coolify_ai_123');
  assert.equal(parsed.searchParams.get('redirect_uri'), 'https://chatgpt.com/connector/oauth/cb');
  assert.equal(parsed.searchParams.get('scope'), 'coolify:read mcp:execute');
  assert.equal(parsed.searchParams.get('state'), 'state_abc');
  assert.equal(parsed.searchParams.get('code_challenge'), 'challenge_xyz');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('resource'), 'https://gateway.example.com/server/mcp');
});

test('parseAuthorizationRedirect extracts code, verifies state, and detects denials', () => {
  const approved = parseAuthorizationRedirect(
    'https://chatgpt.com/connector/oauth/cb?code=ac_123&state=st_1',
    'st_1'
  );
  assert.equal(approved.ok, true);
  assert.equal(approved.code, 'ac_123');
  assert.equal(approved.stateMatched, true);
  assert.equal(approved.error, null);

  const mismatchedState = parseAuthorizationRedirect(
    'https://chatgpt.com/connector/oauth/cb?code=ac_123&state=wrong',
    'st_1'
  );
  assert.equal(mismatchedState.ok, false);
  assert.equal(mismatchedState.stateMatched, false);

  const denied = parseAuthorizationRedirect(
    'https://chatgpt.com/connector/oauth/cb?error=access_denied&error_description=Denied&state=st_1',
    'st_1'
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'access_denied');
  assert.equal(denied.errorDescription, 'Denied');
  assert.equal(denied.stateMatched, true);
});

test('buildTokenExchangeRequest supports client_secret_post, client_secret_basic, and none', () => {
  const postSpec = buildTokenExchangeRequest({
    grantType: 'authorization_code',
    clientId: 'cid_1',
    clientSecret: 'cs_super_secret_value',
    authMethod: 'client_secret_post',
    code: 'code_1234567890',
    redirectUri: 'https://chatgpt.com/cb',
    codeVerifier: 'verifier_1234567890_abcdefghijklmnopqrstuvwxyz',
    resource: 'http://localhost:3000/server/mcp',
  });
  assert.equal(postSpec.headers.Authorization, undefined);
  assert.ok(postSpec.body.includes('client_secret=cs_super_secret_value'));
  assert.ok(!postSpec.maskedBody.includes('cs_super_secret_value'));

  const basicSpec = buildTokenExchangeRequest({
    grantType: 'refresh_token',
    clientId: 'cid_1',
    clientSecret: 'cs_super_secret_value',
    authMethod: 'client_secret_basic',
    refreshToken: 'rt_1234567890_abcdef',
    resource: 'http://localhost:3000/server/mcp',
  });
  assert.ok(basicSpec.headers.Authorization?.startsWith('Basic '));
  assert.ok(!basicSpec.body.includes('client_secret='));
  assert.ok(!basicSpec.maskedBody.includes('rt_1234567890_abcdef'));

  const publicSpec = buildTokenExchangeRequest({
    grantType: 'authorization_code',
    clientId: 'cid_pub',
    clientSecret: 'ignored_secret',
    authMethod: 'none',
    code: 'code_1234567890',
    redirectUri: 'http://localhost:3000/cb',
    codeVerifier: 'verifier_1234567890_abcdefghijklmnopqrstuvwxyz',
  });
  assert.equal(publicSpec.headers.Authorization, undefined);
  assert.ok(!publicSpec.body.includes('client_secret='));
});

test('redactTokenValue and formatUtcTimestamp format cleanly', () => {
  assert.equal(redactTokenValue('short'), '••••••••');
  assert.equal(redactTokenValue('at_live_secret_token_9988'), 'at_liv••••9988');
  assert.equal(formatUtcTimestamp(0), '1970-01-01 00:00:00 UTC');
  assert.equal(formatUtcTimestamp(undefined), '—');
});
