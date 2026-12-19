import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mcpTools,
  mcpResources,
  handleMcpToolCall,
  handleMcpResourceRead,
} from './mcp-server.ts';

test('mcpTools and mcpResources expose Coolify tools and resources', () => {
  assert.ok(mcpTools.some((t) => t.name === 'list_servers'));
  assert.ok(mcpTools.some((t) => t.name === 'list_applications'));
  assert.ok(mcpResources.some((r) => r.uri === 'coolify://servers'));
  assert.ok(mcpResources.some((r) => r.uri === 'coolify://applications'));
  assert.ok(mcpResources.some((r) => r.uri === 'coolify://gateway/status'));
});

test('handleMcpToolCall executes list_servers and validates missing required params', () => {
  const serversRes = handleMcpToolCall('list_servers', {}, 'Test Client');
  assert.equal(serversRes.error, null);
  assert.ok(
    typeof serversRes.result === 'object' &&
      serversRes.result !== null &&
      'total' in serversRes.result
  );
  assert.equal((serversRes.result as { total: number }).total, 0);

  const missingRes = handleMcpToolCall('deploy_application', {}, 'Test Client');
  assert.match(missingRes.error || '', /Missing required argument: app_id/);
});

test('handleMcpResourceRead returns JSON payload for known resources and errors on unknown URIs', () => {
  const appsResource = handleMcpResourceRead('coolify://applications', 'Test Client');
  assert.equal(appsResource.error, undefined);
  assert.equal(appsResource.contents?.length, 1);
  assert.equal(appsResource.contents?.[0].mimeType, 'application/json');
  const parsed = JSON.parse(appsResource.contents?.[0].text || '{}');
  assert.ok(Array.isArray(parsed.applications));

  const unknownResource = handleMcpResourceRead('coolify://unknown/resource', 'Test Client');
  assert.match(unknownResource.error || '', /Unknown MCP resource URI/);
});
