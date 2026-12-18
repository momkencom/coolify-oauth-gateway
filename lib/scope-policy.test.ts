import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMcpScope,
  evaluateRestScope,
  getScopeDescription,
} from './scope-policy';

test('evaluateRestScope enforces read, write, deploy, server, and database scopes by method and path', () => {
  assert.equal(evaluateRestScope('GET', ['v1', 'applications'], ['coolify:read']).allowed, true);
  assert.equal(evaluateRestScope('GET', ['v1', 'applications'], ['mcp:execute']).allowed, false);

  assert.equal(evaluateRestScope('POST', ['v1', 'deploy'], ['coolify:read', 'coolify:write']).allowed, false);
  assert.equal(evaluateRestScope('POST', ['v1', 'deploy'], ['coolify:deploy']).allowed, true);

  assert.equal(evaluateRestScope('POST', ['v1', 'applications', 'app_1', 'restart'], ['coolify:write']).allowed, false);
  assert.equal(evaluateRestScope('POST', ['v1', 'applications', 'app_1', 'restart'], ['coolify:deploy']).allowed, true);

  assert.equal(evaluateRestScope('PATCH', ['v1', 'applications', 'app_1', 'envs'], ['coolify:read']).allowed, false);
  assert.equal(evaluateRestScope('PATCH', ['v1', 'applications', 'app_1', 'envs'], ['coolify:write']).allowed, true);

  assert.equal(evaluateRestScope('POST', ['v1', 'servers', 'srv_1', 'restart'], ['coolify:write']).allowed, false);
  assert.equal(evaluateRestScope('POST', ['v1', 'servers', 'srv_1', 'restart'], ['servers:manage']).allowed, true);

  assert.equal(evaluateRestScope('DELETE', ['v1', 'databases', 'db_1'], ['coolify:write']).allowed, false);
  assert.equal(evaluateRestScope('DELETE', ['v1', 'databases', 'db_1'], ['databases:manage']).allowed, true);
});

test('evaluateMcpScope allows discovery with mcp:execute or coolify:read and gates mutation tools strictly', () => {
  assert.equal(evaluateMcpScope('initialize', undefined, ['mcp:execute']).allowed, true);
  assert.equal(evaluateMcpScope('tools/list', undefined, ['coolify:read']).allowed, true);
  assert.equal(evaluateMcpScope('tools/list', undefined, ['coolify:write']).allowed, false);

  assert.equal(evaluateMcpScope('resources/read', undefined, ['mcp:execute']).allowed, false);
  assert.equal(evaluateMcpScope('resources/read', undefined, ['coolify:read']).allowed, true);

  assert.equal(evaluateMcpScope('tools/call', 'list_servers', ['mcp:execute']).allowed, true);
  assert.equal(evaluateMcpScope('tools/call', 'deploy_application', ['mcp:execute', 'coolify:read']).allowed, false);
  assert.equal(evaluateMcpScope('tools/call', 'deploy_application', ['mcp:execute', 'coolify:deploy']).allowed, true);

  assert.equal(evaluateMcpScope('tools/call', 'restart_server_service', ['mcp:execute', 'coolify:read']).allowed, false);
  assert.equal(evaluateMcpScope('tools/call', 'restart_server_service', ['mcp:execute', 'servers:manage']).allowed, true);

  assert.equal(evaluateMcpScope('tools/call', 'backup_database', ['mcp:execute', 'coolify:write']).allowed, false);
  assert.equal(evaluateMcpScope('tools/call', 'backup_database', ['mcp:execute', 'databases:manage']).allowed, true);

  assert.equal(evaluateMcpScope('tools/call', 'update_env_vars', ['mcp:execute', 'coolify:read']).allowed, false);
  assert.equal(evaluateMcpScope('tools/call', 'update_env_vars', ['mcp:execute', 'coolify:write']).allowed, true);
});

test('getScopeDescription returns human-readable English and Arabic descriptions', () => {
  assert.match(getScopeDescription('coolify:read', 'en'), /servers/i);
  assert.ok(getScopeDescription('coolify:deploy', 'ar').length > 10);
  assert.equal(getScopeDescription('custom:scope', 'en'), 'custom:scope');
});
