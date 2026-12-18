import test from 'node:test';
import assert from 'node:assert/strict';
import { getProtectedResourceMetadata } from './oauth-metadata';

test('protected resource metadata identifies the canonical MCP resource and authorization server', () => {
  assert.deepEqual(
    getProtectedResourceMetadata('https://coolify.dev.momken.com'),
    {
      resource: 'https://coolify.dev.momken.com/server/mcp',
      authorization_servers: ['https://coolify.dev.momken.com'],
      scopes_supported: [
        'coolify:read',
        'coolify:write',
        'coolify:deploy',
        'servers:manage',
        'databases:manage',
        'mcp:execute',
      ],
      bearer_methods_supported: ['header'],
    }
  );
});

test('configured public origin is used for protected resource metadata', () => {
  assert.equal(
    getProtectedResourceMetadata('http://internal:3000', 'https://coolify.dev.momken.com').resource,
    'https://coolify.dev.momken.com/server/mcp'
  );
});

test('remote insecure origins are rejected', () => {
  assert.throws(() => getProtectedResourceMetadata('http://coolify.dev.momken.com'));
});
