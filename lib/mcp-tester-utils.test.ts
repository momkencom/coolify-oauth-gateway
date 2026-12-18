import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildJsonRpcRequest,
  buildJsonRpcNotification,
  parseJsonParams,
  buildDefaultToolArgs,
  coerceToolArgs,
  generatePkcePair,
  extractAuthorizationCode,
} from './mcp-tester-utils.ts';

test('buildJsonRpcRequest and buildJsonRpcNotification build valid JSON-RPC 2.0 envelopes', () => {
  const req = buildJsonRpcRequest('  tools/call ', { name: 'list_servers' }, 42);
  assert.deepEqual(req, {
    jsonrpc: '2.0',
    method: 'tools/call',
    params: { name: 'list_servers' },
    id: 42,
  });

  const notif = buildJsonRpcNotification(' notifications/initialized ');
  assert.deepEqual(notif, {
    jsonrpc: '2.0',
    method: 'notifications/initialized',
  });
});

test('generatePkcePair produces an RFC 7636 S256 verifier and matching challenge', async () => {
  const pkce = await generatePkcePair();
  assert.match(pkce.codeVerifier, /^[A-Za-z0-9_-]{43,128}$/);
  assert.match(pkce.codeChallenge, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(pkce.codeChallengeMethod, 'S256');
  assert.equal(
    pkce.codeChallenge,
    crypto.createHash('sha256').update(pkce.codeVerifier).digest('base64url')
  );
});

test('parseJsonParams validates JSON objects and rejects arrays or syntax errors', () => {
  assert.deepEqual(parseJsonParams(''), { ok: true, params: {} });
  assert.deepEqual(parseJsonParams('{"uri":"coolify://servers"}'), {
    ok: true,
    params: { uri: 'coolify://servers' },
  });

  const arrRes = parseJsonParams('[1, 2]');
  assert.equal(arrRes.ok, false);

  const badRes = parseJsonParams('{bad');
  assert.equal(badRes.ok, false);
});

test('buildDefaultToolArgs and coerceToolArgs handle required and optional schema properties', () => {
  const schema = {
    type: 'object',
    properties: {
      app_id: { type: 'string', description: 'App ID' },
      force_rebuild: { type: 'boolean', description: 'Force rebuild' },
      limit: { type: 'integer', description: 'Optional limit' },
    },
    required: ['app_id'],
  };

  const defaults = buildDefaultToolArgs(schema);
  assert.equal(defaults.app_id, 'app_saas_dashboard');
  assert.equal(defaults.force_rebuild, false);
  assert.equal(defaults.limit, '');

  const missing = coerceToolArgs(schema, { app_id: '  ', force_rebuild: true });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.missingRequired, ['app_id']);

  const valid = coerceToolArgs(schema, {
    app_id: 'app_saas_dashboard',
    force_rebuild: true,
    limit: '10',
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.args, {
    app_id: 'app_saas_dashboard',
    force_rebuild: true,
    limit: 10,
  });
});

test('extractAuthorizationCode supports direct code and redirectTo response formats', () => {
  assert.equal(extractAuthorizationCode({ code: 'ac_direct' }), 'ac_direct');
  assert.equal(
    extractAuthorizationCode({ redirectTo: 'https://client.example/callback?state=s1&code=ac_redirect' }),
    'ac_redirect'
  );
  assert.equal(extractAuthorizationCode({ redirectTo: '/callback?error=access_denied' }), null);
  assert.equal(extractAuthorizationCode({}), null);
});
