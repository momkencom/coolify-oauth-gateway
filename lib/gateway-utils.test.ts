import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafeUpstreamUrl,
  validateUpstreamConfig,
  extractBearerToken,
  inferUpstreamTargetType,
  isMcpServerTarget,
  resolveUpstreamEndpoints,
} from './gateway-utils';

test('isSafeUpstreamUrl accepts public https/http URLs and blocks loopback or private IPs', () => {
  assert.equal(isSafeUpstreamUrl('https://app.coolify.io/api/v1/').normalized, 'https://app.coolify.io/api/v1');
  assert.equal(isSafeUpstreamUrl('https://mcp.example.com/mcp').valid, true);
  assert.equal(isSafeUpstreamUrl('http://localhost:8000/api/v1').valid, false);
  assert.equal(isSafeUpstreamUrl('http://127.0.0.1:3000').valid, false);
  assert.equal(isSafeUpstreamUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(isSafeUpstreamUrl('http://192.168.1.50/api').valid, false);
  assert.equal(isSafeUpstreamUrl('ftp://coolify.io').valid, false);
});

test('validateUpstreamConfig validates URL and API token without requiring manual targetType selection', () => {
  const empty = validateUpstreamConfig({
    targetUrl: '',
    apiToken: '',
  });
  assert.equal(empty.valid, false);
  assert.ok(empty.errors.targetUrl);
  assert.ok(empty.errors.apiToken);

  const autoMcp = validateUpstreamConfig({
    targetUrl: 'https://deploy.momken.com/mcp/',
    apiToken: '1|coolify_secret_token_987654',
  });
  assert.equal(autoMcp.valid, true);
  assert.equal(autoMcp.resolvedTargetType, 'mcp_server');
  assert.equal(autoMcp.normalizedUrl, 'https://deploy.momken.com/mcp');

  const ok = validateUpstreamConfig({
    targetType: 'coolify_api',
    targetUrl: 'https://app.coolify.io/api/v1/',
    apiToken: '1|coolify_secret_token_987654',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedUrl, 'https://app.coolify.io/api/v1');
  assert.equal(ok.resolvedTargetType, 'coolify_api');
});

test('extractBearerToken parses Bearer header case-insensitively and rejects non-Bearer schemes', () => {
  assert.equal(extractBearerToken('Bearer at_live_abc123'), 'at_live_abc123');
  assert.equal(extractBearerToken('bearer   at_live_xyz '), 'at_live_xyz');
  assert.equal(extractBearerToken('Basic dXNlcjpwYXNz'), null);
  assert.equal(extractBearerToken(null), null);
});

test('inferUpstreamTargetType, isMcpServerTarget, and resolveUpstreamEndpoints derive both API and MCP URLs', () => {
  assert.equal(inferUpstreamTargetType('https://deploy.momken.com/mcp'), 'mcp_server');
  assert.equal(inferUpstreamTargetType('https://deploy.momken.com/mcp/'), 'mcp_server');
  assert.equal(inferUpstreamTargetType('https://deploy.momken.com/api/v1'), 'coolify_api');
  assert.equal(isMcpServerTarget('coolify_api', 'https://deploy.momken.com/mcp'), true);
  assert.equal(isMcpServerTarget('mcp_server', 'https://custom.example.com/rpc'), true);
  assert.equal(isMcpServerTarget('coolify_api', 'https://app.coolify.io/api/v1'), false);

  assert.deepEqual(resolveUpstreamEndpoints('https://deploy.momken.com'), {
    baseUrl: 'https://deploy.momken.com',
    apiRootUrl: 'https://deploy.momken.com/api',
    apiBaseUrl: 'https://deploy.momken.com/api/v1',
    mcpUrl: 'https://deploy.momken.com/mcp',
  });
  assert.deepEqual(resolveUpstreamEndpoints('https://deploy.momken.com/mcp'), {
    baseUrl: 'https://deploy.momken.com',
    apiRootUrl: 'https://deploy.momken.com/api',
    apiBaseUrl: 'https://deploy.momken.com/api/v1',
    mcpUrl: 'https://deploy.momken.com/mcp',
  });
  assert.deepEqual(resolveUpstreamEndpoints('https://deploy.momken.com/api/v1'), {
    baseUrl: 'https://deploy.momken.com',
    apiRootUrl: 'https://deploy.momken.com/api',
    apiBaseUrl: 'https://deploy.momken.com/api/v1',
    mcpUrl: 'https://deploy.momken.com/mcp',
  });
});
