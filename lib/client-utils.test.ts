import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidRedirectUri,
  validateClientInput,
  filterOAuthClients,
  maskSecret,
  migrateChatGptConnectorClient,
} from './client-utils';
import { OAuthClient } from '../types/coolify';

test('isValidRedirectUri accepts https, localhost http, and IDE schemes, rejects insecure remote http', () => {
  assert.equal(isValidRedirectUri('https://chatgpt.com/aip/auth/oauth_callback'), true);
  assert.equal(isValidRedirectUri('http://localhost:3000/oauth/callback'), true);
  assert.equal(isValidRedirectUri('http://127.0.0.1:8080/callback'), true);
  assert.equal(isValidRedirectUri('vscode://coolify.cursor-extension/auth'), true);
  assert.equal(isValidRedirectUri('http://example.com/callback'), false);
  assert.equal(isValidRedirectUri('not-a-url'), false);
  assert.equal(isValidRedirectUri(''), false);
});

test('validateClientInput rejects missing required fields and parses multi-line redirect URIs', () => {
  const invalid = validateClientInput({
    name: '   ',
    description: '',
    redirectUrisText: '',
    scopes: [],
    grants: [],
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.name);
  assert.ok(invalid.errors.redirectUris);
  assert.ok(invalid.errors.scopes);
  assert.ok(invalid.errors.grants);

  const valid = validateClientInput({
    name: 'Gemini CLI Agent',
    description: 'Local MCP connector',
    redirectUrisText: 'http://localhost:8765/callback\nhttps://gemini.google.com/oauth',
    scopes: ['coolify:read', 'mcp:execute'],
    grants: ['authorization_code', 'refresh_token'],
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.parsedRedirectUris, [
    'http://localhost:8765/callback',
    'https://gemini.google.com/oauth',
  ]);
});

test('filterOAuthClients filters by trust status and search query across name, clientId, and scopes', () => {
  const sample: OAuthClient[] = [
    {
      id: '1',
      clientId: 'coolify_gpt_client_849201',
      clientSecret: 'cs_live_1234567890abcdef',
      name: 'ChatGPT (OpenAI Custom GPT)',
      description: 'OpenAI custom actions',
      redirectUris: ['https://chatgpt.com/aip/auth/oauth_callback'],
      grants: ['authorization_code'],
      scopes: ['coolify:read', 'mcp:execute'],
      isTrusted: true,
      createdAt: '2026-11-16T00:00:00.000Z',
    },
    {
      id: '2',
      clientId: 'coolify_cursor_ide_102938',
      clientSecret: 'cs_live_abcdef1234567890',
      name: 'Cursor AI IDE',
      description: 'IDE extension',
      redirectUris: ['vscode://coolify/auth'],
      grants: ['authorization_code'],
      scopes: ['databases:manage'],
      isTrusted: false,
      createdAt: '2026-12-11T00:00:00.000Z',
    },
  ];

  assert.equal(filterOAuthClients(sample, '', 'all').length, 2);
  assert.equal(filterOAuthClients(sample, '', 'verified').length, 1);
  assert.equal(filterOAuthClients(sample, '', 'custom').length, 1);
  assert.equal(filterOAuthClients(sample, 'databases:manage', 'all')[0].id, '2');
  assert.equal(filterOAuthClients(sample, '849201', 'all')[0].id, '1');
});

test('maskSecret preserves prefix and suffix while hiding middle characters', () => {
  const masked = maskSecret('cs_live_9f8e7d6c5b4a3z2y1w');
  assert.equal(masked, 'cs_live_••••••••2y1w');
});


test('ChatGPT connector migration enables refresh tokens and offline access without widening other clients', () => {
  const connector: OAuthClient = {
    id: 'chatgpt-connector',
    clientId: 'coolify_ai_9e18a52e8478',
    clientSecret: '',
    name: 'ChatGPT Connector',
    description: 'Public OAuth2 client using PKCE.',
    redirectUris: ['https://chatgpt.com/connector/oauth/m-QlyyhRXsrs'],
    grants: ['authorization_code'],
    scopes: ['coolify:read', 'mcp:execute'],
    isTrusted: true,
    createdAt: '2026-12-17T00:00:00.000Z',
  };
  const migrated = migrateChatGptConnectorClient(connector);
  assert.deepEqual(migrated.grants, ['authorization_code', 'refresh_token']);
  assert.deepEqual(migrated.scopes, ['coolify:read', 'mcp:execute', 'offline_access']);
  assert.deepEqual(migrateChatGptConnectorClient(migrated), migrated);

  const unrelated = { ...connector, clientId: 'another-client' };
  assert.equal(migrateChatGptConnectorClient(unrelated), unrelated);
});
