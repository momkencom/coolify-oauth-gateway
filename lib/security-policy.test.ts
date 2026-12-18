import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPROVAL_KEY_LOCKOUT_MS,
  auditLogsToCsv,
  buildWebhookPayload,
  checkApprovalLockout,
  createInitialLockoutState,
  evaluateClientMcpGuardrail,
  evaluateClientRestGuardrail,
  MAX_APPROVAL_KEY_FAILURES,
  recordApprovalFailure,
  shouldDispatchWebhook,
  summarizeClientUsage,
  validateSecuritySettingsInput,
} from './security-policy';
import { AuditLog, OAuthClient } from '@/types/coolify';

const sampleClient: OAuthClient = {
  id: 'c1',
  clientId: 'coolify_client_1',
  clientSecret: '',
  name: 'ChatGPT Connector',
  description: 'Test connector',
  redirectUris: ['https://chatgpt.com/aip/auth/oauth_callback'],
  grants: ['authorization_code'],
  scopes: ['coolify:read', 'coolify:deploy', 'mcp:execute'],
  isTrusted: true,
  createdAt: '2026-12-17T00:00:00.000Z',
  status: 'active',
  readOnlyMode: false,
  allowedTools: [],
};

test('brute-force lockout locks after max failures and resets after lockout duration', () => {
  let state = createInitialLockoutState();
  const baseTime = 1_700_000_000_000;

  for (let i = 1; i < MAX_APPROVAL_KEY_FAILURES; i += 1) {
    const res = recordApprovalFailure(state, baseTime + i * 1000);
    state = res.nextState;
    assert.equal(res.status.locked, false);
    assert.equal(res.status.attemptsRemaining, MAX_APPROVAL_KEY_FAILURES - i);
  }

  const finalFail = recordApprovalFailure(state, baseTime + 10_000);
  assert.equal(finalFail.status.locked, true);
  assert.equal(finalFail.status.attemptsRemaining, 0);
  assert.ok(finalFail.status.retryAfterSeconds > 0);

  const duringLockout = checkApprovalLockout(finalFail.nextState, baseTime + 60_000);
  assert.equal(duringLockout.locked, true);

  const afterLockout = checkApprovalLockout(
    finalFail.nextState,
    baseTime + 10_000 + APPROVAL_KEY_LOCKOUT_MS + 1000
  );
  assert.equal(afterLockout.locked, false);
});

test('validateSecuritySettingsInput validates TTLs and blocks private webhook URLs', () => {
  const valid = validateSecuritySettingsInput({
    accessTokenTtlSeconds: 3600,
    refreshTokenTtlSeconds: 86400,
    quarantineDynamicClients: true,
    webhookUrl: 'https://hooks.example.com/coolify',
    webhookOnDenied: true,
    webhookOnDeploy: false,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized.quarantineDynamicClients, true);

  const invalid = validateSecuritySettingsInput({
    accessTokenTtlSeconds: 60,
    refreshTokenTtlSeconds: 30,
    webhookUrl: 'http://127.0.0.1:9000/hook',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.accessTokenTtlSeconds);
  assert.ok(invalid.errors.refreshTokenTtlSeconds);
  assert.ok(invalid.errors.webhookUrl);
});

test('paused, quarantined, read-only, and tool-allowlist guardrails enforce access strictly', () => {
  assert.equal(evaluateClientRestGuardrail({ ...sampleClient, status: 'paused' }, 'GET').code, 'client_paused');
  assert.equal(
    evaluateClientMcpGuardrail({ ...sampleClient, status: 'quarantined' }, 'tools/list', undefined).code,
    'client_quarantined'
  );

  const readOnlyClient: OAuthClient = { ...sampleClient, readOnlyMode: true };
  assert.equal(evaluateClientRestGuardrail(readOnlyClient, 'GET').allowed, true);
  assert.equal(evaluateClientRestGuardrail(readOnlyClient, 'POST').code, 'read_only_mode');
  assert.equal(evaluateClientMcpGuardrail(readOnlyClient, 'tools/call', 'list_servers').allowed, true);
  assert.equal(evaluateClientMcpGuardrail(readOnlyClient, 'tools/call', 'deploy_application').code, 'read_only_mode');

  const allowlistClient: OAuthClient = { ...sampleClient, allowedTools: ['list_servers', 'get_system_metrics'] };
  assert.equal(evaluateClientMcpGuardrail(allowlistClient, 'tools/call', 'list_servers').allowed, true);
  assert.equal(evaluateClientMcpGuardrail(allowlistClient, 'tools/call', 'deploy_application').code, 'tool_not_allowed');
});

test('auditLogsToCsv neutralizes spreadsheet formulas and escapes quotes cleanly', () => {
  const csv = auditLogsToCsv([
    {
      id: 'log_1',
      timestamp: '2026-12-18T00:00:00.000Z',
      clientName: 'Test "Client"',
      action: '=CMD()',
      endpoint: '/server/mcp',
      status: 'unauthorized',
      details: 'Denied, missing scope',
    },
  ]);

  assert.ok(csv.includes('"Test ""Client"""'));
  assert.ok(csv.includes('"\'=CMD()"'));
});

test('summarizeClientUsage and webhook dispatcher aggregate metrics and match events', () => {
  const logs: AuditLog[] = [
    {
      id: '1',
      timestamp: '2026-12-18T02:00:00.000Z',
      clientName: 'ChatGPT Connector',
      action: 'MCP tools/call: deploy_application',
      endpoint: '/server/mcp',
      status: 'success',
      details: 'Forwarded deploy_application',
    },
    {
      id: '2',
      timestamp: '2026-12-18T01:00:00.000Z',
      clientName: 'ChatGPT Connector',
      action: 'REST DELETE Denied',
      endpoint: '/server/api/apps',
      status: 'unauthorized',
      details: 'Missing scope for coolify_client_1',
    },
  ];

  const stats = summarizeClientUsage([sampleClient], logs, [
    {
      id: 't1',
      clientId: 'coolify_client_1',
      clientName: 'ChatGPT Connector',
      scopes: ['coolify:read'],
      createdAt: '2026-12-18T00:00:00.000Z',
      expiresAt: '2026-12-19T00:00:00.000Z',
      maskedAccessToken: 'at_1234••••5678',
      maskedRefreshToken: null,
    },
  ]);

  assert.equal(stats[0].totalEvents, 2);
  assert.equal(stats[0].successCount, 1);
  assert.equal(stats[0].deniedCount, 1);
  assert.equal(stats[0].activeTokens, 1);

  assert.equal(
    shouldDispatchWebhook(
      { webhookUrl: 'https://hooks.example.com', webhookOnDenied: true, webhookOnDeploy: false },
      logs[1]
    ),
    true
  );
  assert.equal(
    shouldDispatchWebhook(
      { webhookUrl: 'https://hooks.example.com', webhookOnDenied: false, webhookOnDeploy: true },
      logs[0]
    ),
    true
  );
  assert.equal(buildWebhookPayload(logs[0]).event, 'coolify.deploy_triggered');
});
