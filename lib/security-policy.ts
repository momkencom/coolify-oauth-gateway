import {
  AuditLog,
  ClientLifecycleStatus,
  ClientUsageStat,
  GatewaySecuritySettings,
  OAuthClient,
} from '@/types/coolify';
import { ActiveTokenSummary } from './client-utils';
import { isSafeUpstreamUrl } from './gateway-utils';
import {
  MAX_RATE_LIMIT_PER_MINUTE,
  MIN_RATE_LIMIT_PER_MINUTE,
  normalizeCorsOrigins,
} from './runtime-guardrails';

export const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 30 * 24 * 3600; // 30 days
export const MIN_ACCESS_TOKEN_TTL_SECONDS = 300; // 5 minutes
export const MAX_ACCESS_TOKEN_TTL_SECONDS = 90 * 24 * 3600; // 90 days

export const DEFAULT_REFRESH_TOKEN_TTL_SECONDS = 90 * 24 * 3600; // 90 days
export const MIN_REFRESH_TOKEN_TTL_SECONDS = 3600; // 1 hour
export const MAX_REFRESH_TOKEN_TTL_SECONDS = 180 * 24 * 3600; // 180 days

export const MAX_APPROVAL_KEY_FAILURES = 5;
export const APPROVAL_KEY_WINDOW_MS = 15 * 60 * 1000;
export const APPROVAL_KEY_LOCKOUT_MS = 15 * 60 * 1000;

export interface ApprovalLockoutState {
  failedAttempts: number;
  windowStartedAt: number;
  lockedUntil: number;
}

export interface ApprovalLockoutStatus {
  locked: boolean;
  retryAfterSeconds: number;
  failedAttempts: number;
  attemptsRemaining: number;
}

export function createInitialLockoutState(): ApprovalLockoutState {
  return { failedAttempts: 0, windowStartedAt: 0, lockedUntil: 0 };
}

export function checkApprovalLockout(
  state: ApprovalLockoutState | null | undefined,
  nowMs = Date.now()
): ApprovalLockoutStatus {
  if (!state) {
    return {
      locked: false,
      retryAfterSeconds: 0,
      failedAttempts: 0,
      attemptsRemaining: MAX_APPROVAL_KEY_FAILURES,
    };
  }

  if (state.lockedUntil > nowMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((state.lockedUntil - nowMs) / 1000));
    return {
      locked: true,
      retryAfterSeconds,
      failedAttempts: state.failedAttempts,
      attemptsRemaining: 0,
    };
  }

  const windowExpired =
    state.windowStartedAt === 0 || nowMs - state.windowStartedAt > APPROVAL_KEY_WINDOW_MS;
  const activeAttempts = windowExpired ? 0 : state.failedAttempts;

  return {
    locked: false,
    retryAfterSeconds: 0,
    failedAttempts: activeAttempts,
    attemptsRemaining: Math.max(0, MAX_APPROVAL_KEY_FAILURES - activeAttempts),
  };
}

export function recordApprovalFailure(
  state: ApprovalLockoutState | null | undefined,
  nowMs = Date.now()
): { nextState: ApprovalLockoutState; status: ApprovalLockoutStatus } {
  const current = state ?? createInitialLockoutState();
  const windowExpired =
    current.windowStartedAt === 0 ||
    current.lockedUntil > 0 && current.lockedUntil <= nowMs ||
    nowMs - current.windowStartedAt > APPROVAL_KEY_WINDOW_MS;

  const failedAttempts = windowExpired ? 1 : current.failedAttempts + 1;
  const windowStartedAt = windowExpired ? nowMs : current.windowStartedAt;
  const shouldLock = failedAttempts >= MAX_APPROVAL_KEY_FAILURES;
  const lockedUntil = shouldLock ? nowMs + APPROVAL_KEY_LOCKOUT_MS : 0;

  const nextState: ApprovalLockoutState = {
    failedAttempts,
    windowStartedAt,
    lockedUntil,
  };

  return {
    nextState,
    status: checkApprovalLockout(nextState, nowMs),
  };
}

export function getDefaultSecuritySettings(): GatewaySecuritySettings {
  return {
    accessTokenTtlSeconds: DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
    quarantineDynamicClients: false,
    webhookUrl: '',
    webhookOnDenied: true,
    webhookOnDeploy: true,
    defaultRateLimitPerMinute: 0,
    allowedCorsOrigins: [],
  };
}

export function validateSecuritySettingsInput(input: Partial<GatewaySecuritySettings>): {
  valid: boolean;
  errors: Record<string, string>;
  normalized: GatewaySecuritySettings;
} {
  const defaults = getDefaultSecuritySettings();
  const errors: Record<string, string> = {};

  const accessTtl = Number(input.accessTokenTtlSeconds ?? defaults.accessTokenTtlSeconds);
  if (
    !Number.isFinite(accessTtl) ||
    !Number.isInteger(accessTtl) ||
    accessTtl < MIN_ACCESS_TOKEN_TTL_SECONDS ||
    accessTtl > MAX_ACCESS_TOKEN_TTL_SECONDS
  ) {
    errors.accessTokenTtlSeconds = `Access token TTL must be an integer between ${MIN_ACCESS_TOKEN_TTL_SECONDS}s (5m) and ${MAX_ACCESS_TOKEN_TTL_SECONDS}s (90d).`;
  }

  const refreshTtl = Number(input.refreshTokenTtlSeconds ?? defaults.refreshTokenTtlSeconds);
  if (
    !Number.isFinite(refreshTtl) ||
    !Number.isInteger(refreshTtl) ||
    refreshTtl < MIN_REFRESH_TOKEN_TTL_SECONDS ||
    refreshTtl > MAX_REFRESH_TOKEN_TTL_SECONDS
  ) {
    errors.refreshTokenTtlSeconds = `Refresh token TTL must be an integer between ${MIN_REFRESH_TOKEN_TTL_SECONDS}s (1h) and ${MAX_REFRESH_TOKEN_TTL_SECONDS}s (180d).`;
  } else if (Number.isFinite(accessTtl) && refreshTtl < accessTtl) {
    errors.refreshTokenTtlSeconds = 'Refresh token lifetime must be greater than or equal to access token lifetime.';
  }

  const rawWebhook = typeof input.webhookUrl === 'string' ? input.webhookUrl.trim() : '';
  let normalizedWebhookUrl = '';
  if (rawWebhook) {
    const urlCheck = isSafeUpstreamUrl(rawWebhook);
    if (!urlCheck.valid || !urlCheck.normalized) {
      errors.webhookUrl = urlCheck.reason || 'Enter a valid public https:// or http:// webhook URL.';
    } else {
      normalizedWebhookUrl = urlCheck.normalized;
    }
  }

  const rawRateLimit =
    input.defaultRateLimitPerMinute === undefined ||
    input.defaultRateLimitPerMinute === null ||
    (input.defaultRateLimitPerMinute as unknown) === ''
      ? 0
      : Number(input.defaultRateLimitPerMinute);
  if (
    !Number.isFinite(rawRateLimit) ||
    !Number.isInteger(rawRateLimit) ||
    (rawRateLimit !== 0 &&
      (rawRateLimit < MIN_RATE_LIMIT_PER_MINUTE || rawRateLimit > MAX_RATE_LIMIT_PER_MINUTE))
  ) {
    errors.defaultRateLimitPerMinute = `Default rate limit must be 0 (unlimited) or an integer between ${MIN_RATE_LIMIT_PER_MINUTE} and ${MAX_RATE_LIMIT_PER_MINUTE} req/min.`;
  }

  const corsCheck = normalizeCorsOrigins(input.allowedCorsOrigins ?? []);
  if (!corsCheck.valid) {
    errors.allowedCorsOrigins = `Invalid CORS origin(s): ${corsCheck.invalidEntries.join('; ')}`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      accessTokenTtlSeconds: Math.round(accessTtl),
      refreshTokenTtlSeconds: Math.round(refreshTtl),
      quarantineDynamicClients: Boolean(input.quarantineDynamicClients),
      webhookUrl: normalizedWebhookUrl,
      webhookOnDenied: input.webhookOnDenied ?? true,
      webhookOnDeploy: input.webhookOnDeploy ?? true,
      defaultRateLimitPerMinute: Number.isFinite(rawRateLimit) ? Math.round(rawRateLimit) : 0,
      allowedCorsOrigins: corsCheck.origins,
    },
  };
}

export function normalizeClientStatus(status?: ClientLifecycleStatus): ClientLifecycleStatus {
  if (status === 'paused' || status === 'quarantined') return status;
  return 'active';
}

export interface GuardrailDecision {
  allowed: boolean;
  code?: 'client_paused' | 'client_quarantined' | 'read_only_mode' | 'tool_not_allowed';
  reason?: string;
}

export function evaluateClientLifecycle(client: OAuthClient | null | undefined): GuardrailDecision {
  if (!client) {
    return { allowed: false, code: 'client_paused', reason: 'OAuth2 client no longer exists.' };
  }
  const status = normalizeClientStatus(client.status);
  if (status === 'paused') {
    return {
      allowed: false,
      code: 'client_paused',
      reason: `Client "${client.name}" is currently paused by an administrator.`,
    };
  }
  if (status === 'quarantined') {
    return {
      allowed: false,
      code: 'client_quarantined',
      reason: `Client "${client.name}" is quarantined pending administrator approval.`,
    };
  }
  return { allowed: true };
}

export function evaluateClientRestGuardrail(
  client: OAuthClient | null | undefined,
  method: string
): GuardrailDecision {
  const lifecycle = evaluateClientLifecycle(client);
  if (!lifecycle.allowed) return lifecycle;

  if (client?.readOnlyMode) {
    const upper = method.toUpperCase();
    if (upper !== 'GET' && upper !== 'HEAD' && upper !== 'OPTIONS') {
      return {
        allowed: false,
        code: 'read_only_mode',
        reason: `Client "${client.name}" is restricted to read-only safety mode (${upper} blocked).`,
      };
    }
  }

  return { allowed: true };
}

const READ_ONLY_MCP_METHODS = new Set([
  '',
  'initialize',
  'notifications/initialized',
  'ping',
  'tools/list',
  'resources/list',
  'resources/read',
  'prompts/list',
]);

export function isReadOnlyMcpTool(toolName: string): boolean {
  const normalized = toolName.trim().toLowerCase();
  return /^(list|get|read|inspect|describe|search|check|fetch)_/.test(normalized) || normalized === 'status';
}

export function evaluateClientMcpGuardrail(
  client: OAuthClient | null | undefined,
  rpcMethod: string | undefined,
  toolName: string | undefined
): GuardrailDecision {
  const lifecycle = evaluateClientLifecycle(client);
  if (!lifecycle.allowed) return lifecycle;

  const normalizedMethod = (rpcMethod || '').trim().toLowerCase();
  const normalizedTool = (toolName || '').trim();

  if (normalizedMethod === 'tools/call') {
    const allowlist = Array.isArray(client?.allowedTools)
      ? client.allowedTools.map((t) => t.trim()).filter(Boolean)
      : [];

    if (allowlist.length > 0 && (!normalizedTool || !allowlist.includes(normalizedTool))) {
      return {
        allowed: false,
        code: 'tool_not_allowed',
        reason: `MCP tool "${normalizedTool || 'unknown'}" is not in the allowlist for "${client?.name}".`,
      };
    }

    if (client?.readOnlyMode && (!normalizedTool || !isReadOnlyMcpTool(normalizedTool))) {
      return {
        allowed: false,
        code: 'read_only_mode',
        reason: `Client "${client.name}" is in read-only safety mode (tool "${normalizedTool || 'unknown'}" blocked).`,
      };
    }
  } else if (client?.readOnlyMode && !READ_ONLY_MCP_METHODS.has(normalizedMethod)) {
    return {
      allowed: false,
      code: 'read_only_mode',
      reason: `Client "${client.name}" is in read-only safety mode (${rpcMethod || 'method'} blocked).`,
    };
  }

  return { allowed: true };
}

function escapeCsvCell(raw: string): string {
  const str = String(raw ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function auditLogsToCsv(logs: AuditLog[]): string {
  const headers = ['ID', 'Timestamp', 'Status', 'Client', 'Action', 'Endpoint', 'Details'];
  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const log of logs) {
    lines.push(
      [
        log.id,
        log.timestamp,
        log.status,
        log.clientName,
        log.action,
        log.endpoint,
        log.details,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\r\n');
}

export function summarizeClientUsage(
  clients: OAuthClient[],
  logs: AuditLog[],
  activeTokens: ActiveTokenSummary[]
): ClientUsageStat[] {
  const tokensByClient = new Map<string, number>();
  for (const tok of activeTokens) {
    tokensByClient.set(tok.clientId, (tokensByClient.get(tok.clientId) ?? 0) + 1);
  }

  return clients
    .map((client) => {
      const matchingLogs = logs.filter(
        (log) => log.clientName === client.name || log.details.includes(client.clientId)
      );

      let successCount = 0;
      let deniedCount = 0;
      let errorCount = 0;
      for (const log of matchingLogs) {
        if (log.status === 'success') successCount += 1;
        else if (log.status === 'unauthorized') deniedCount += 1;
        else errorCount += 1;
      }

      return {
        id: client.id,
        clientId: client.clientId,
        clientName: client.name,
        status: normalizeClientStatus(client.status),
        isTrusted: client.isTrusted,
        readOnlyMode: Boolean(client.readOnlyMode),
        totalEvents: matchingLogs.length,
        successCount,
        deniedCount,
        errorCount,
        activeTokens: tokensByClient.get(client.clientId) ?? 0,
        lastEventAt: matchingLogs[0]?.timestamp ?? null,
      };
    })
    .sort((a, b) => b.totalEvents - a.totalEvents || b.activeTokens - a.activeTokens);
}

export function isDeployAuditEvent(log: AuditLog): boolean {
  const combined = `${log.action} ${log.endpoint} ${log.details}`.toLowerCase();
  return (
    combined.includes('deploy') ||
    combined.includes('restart_server_service') ||
    combined.includes('/start') ||
    combined.includes('/stop') ||
    combined.includes('/restart')
  );
}

export function shouldDispatchWebhook(
  config: Pick<GatewaySecuritySettings, 'webhookUrl' | 'webhookOnDenied' | 'webhookOnDeploy'>,
  log: AuditLog
): boolean {
  if (!config.webhookUrl || !config.webhookUrl.trim()) return false;
  if (config.webhookOnDenied && log.status === 'unauthorized') return true;
  if (config.webhookOnDeploy && isDeployAuditEvent(log)) return true;
  return false;
}

export function buildWebhookPayload(log: AuditLog) {
  const eventType =
    log.status === 'unauthorized'
      ? 'security.access_denied'
      : isDeployAuditEvent(log)
      ? 'coolify.deploy_triggered'
      : 'gateway.audit_event';

  return {
    event: eventType,
    timestamp: log.timestamp,
    status: log.status,
    clientName: log.clientName,
    action: log.action,
    endpoint: log.endpoint,
    details: log.details,
    auditId: log.id,
  };
}
