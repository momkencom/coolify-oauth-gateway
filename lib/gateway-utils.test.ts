import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafeUpstreamUrl,
  validateUpstreamConfig,
  extractBearerToken,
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

test('validateUpstreamConfig validates targetType, URL, and API token', () => {
  const empty = validateUpstreamConfig({
    targetType: 'coolify_api',
    targetUrl: '',
    apiToken: '',
  });
  assert.equal(empty.valid, false);
  assert.ok(empty.errors.targetUrl);
  assert.ok(empty.errors.apiToken);

  const shortToken = validateUpstreamConfig({
    targetType: 'mcp_server',
    targetUrl: 'https://mcp.coolify.example.com/mcp',
    apiToken: '1234',
  });
  assert.equal(shortToken.valid, false);
  assert.ok(shortToken.errors.apiToken);

  const ok = validateUpstreamConfig({
    targetType: 'coolify_api',
    targetUrl: 'https://app.coolify.io/api/v1/',
    apiToken: '1|coolify_secret_token_987654',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedUrl, 'https://app.coolify.io/api/v1');
});

test('extractBearerToken parses Bearer header case-insensitively and rejects non-Bearer schemes', () => {
  assert.equal(extractBearerToken('Bearer at_live_abc123'), 'at_live_abc123');
  assert.equal(extractBearerToken('bearer   at_live_xyz '), 'at_live_xyz');
  assert.equal(extractBearerToken('Basic dXNlcjpwYXNz'), null);
  assert.equal(extractBearerToken(null), null);
});
