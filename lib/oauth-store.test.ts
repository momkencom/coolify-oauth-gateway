import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('OAuth client lookups refresh DCR registrations written by another runtime instance', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'coolify-oauth-store-'));
  const previousPath = process.env.SQLITE_PATH;
  const previousPhase = process.env.NEXT_PHASE;
  process.env.SQLITE_PATH = path.join(directory, 'oauth.sqlite');
  delete process.env.NEXT_PHASE;

  try {
    const [{ OAuthStore }, persistentState] = await Promise.all([
      import('./oauth-store'),
      import('./sqlite-state'),
    ]);
    const registrationRuntime = new OAuthStore();
    const authorizationRuntime = new OAuthStore();
    const clientId = 'dcr_' + crypto.randomBytes(24).toString('base64url');
    const redirectUri = 'https://chatgpt.com/connector/oauth/test-callback';

    registrationRuntime.addClient({
      id: 'client_test_dcr',
      clientId,
      clientSecret: '',
      name: 'ChatGPT DCR test client',
      description: 'Cross-runtime DCR persistence test.',
      redirectUris: [redirectUri],
      grants: ['authorization_code', 'refresh_token'],
      scopes: ['coolify:read', 'mcp:execute'],
      isTrusted: false,
      status: 'active',
      readOnlyMode: false,
      allowedTools: [],
      createdAt: new Date().toISOString(),
    });

    const resolved = authorizationRuntime.getClientByClientId(clientId);
    assert.ok(resolved, 'authorization runtime should reload the DCR client from SQLite');
    assert.equal(resolved.clientId, clientId);
    assert.deepEqual(resolved.redirectUris, [redirectUri]);
    assert.deepEqual(resolved.grants, ['authorization_code', 'refresh_token']);
  } finally {
    const state = await import('./sqlite-state');
    state.closePersistentStateForTests();
    if (previousPath === undefined) delete process.env.SQLITE_PATH;
    else process.env.SQLITE_PATH = previousPath;
    if (previousPhase === undefined) delete process.env.NEXT_PHASE;
    else process.env.NEXT_PHASE = previousPhase;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
