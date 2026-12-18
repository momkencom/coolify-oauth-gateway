import crypto from 'crypto';
import { readPersistentState, writePersistentState } from '@/lib/sqlite-state';
import { OAuthClient, OAuthToken, CoolifyServer, CoolifyApplication, AuditLog, GatewaySecuritySettings } from '@/types/coolify';
import {
  isSafeUpstreamUrl,
  resolveUpstreamEndpoints,
  UpstreamConfigPublic,
  UpstreamTargetType,
} from '@/lib/gateway-utils';
import { maskSecret, migrateChatGptConnectorClient } from '@/lib/client-utils';
import {
  hashApprovalKey,
  isValidEightDigitKey,
  SignedAdminPayload,
  SignedCodePayload,
  SignedTokenPayload,
  signStatelessPayload,
  verifyApprovalKeyHash,
  verifyStatelessPayload,
} from '@/lib/oauth-crypto';
import {
  ApprovalLockoutState,
  ApprovalLockoutStatus,
  buildWebhookPayload,
  checkApprovalLockout,
  createInitialLockoutState,
  getDefaultSecuritySettings,
  MAX_APPROVAL_KEY_FAILURES,
  normalizeClientStatus,
  recordApprovalFailure,
  shouldDispatchWebhook,
} from '@/lib/security-policy';

interface PersistentOAuthState {
  clients: OAuthClient[];
  tokens: OAuthToken[];
  consumedAuthCodeJtis: string[];
  revokedTokenJtis: string[];
  servers: CoolifyServer[];
  applications: CoolifyApplication[];
  auditLogs: AuditLog[];
  runtimeUpstreamConfig: { targetType: UpstreamTargetType; targetUrl: string; apiToken: string; updatedAt: string } | null;
  runtimeApprovalKeyHash: { salt: string; hash: string } | null;
  signingSecret: string;
  securitySettings?: GatewaySecuritySettings;
  approvalKeyLockout?: ApprovalLockoutState;
}

const initialClients: OAuthClient[] = [
  {
    id: 'client_chatgpt_connector',
    clientId: 'coolify_ai_9e18a52e8478',
    clientSecret: '',
    name: 'ChatGPT Connector',
    description: 'Public OAuth2 client using PKCE for the ChatGPT Coolify connector.',
    redirectUris: ['https://chatgpt.com/connector/oauth/m-QlyyhRXsrs'],
    grants: ['authorization_code', 'refresh_token'],
    scopes: ['coolify:read', 'coolify:write', 'coolify:deploy', 'servers:manage', 'databases:manage', 'mcp:execute', 'offline_access'],
    isTrusted: true,
    createdAt: '2026-12-17T00:00:00.000Z',
  },
  {
    id: 'client_chatgpt',
    clientId: 'coolify_gpt_client_849201',
    clientSecret: '',
    name: 'ChatGPT (OpenAI Custom GPT)',
    description: 'Secure connection for OpenAI ChatGPT custom actions to manage Coolify servers and deployments.',
    redirectUris: ['https://chatgpt.com/aip/auth/oauth_callback', 'https://chat.openai.com/aip/auth/oauth_callback'],
    grants: ['authorization_code', 'refresh_token'],
    scopes: ['coolify:read', 'coolify:write', 'coolify:deploy', 'servers:manage', 'mcp:execute'],
    isTrusted: true,
    createdAt: '2026-11-16T19:30:00.000Z',
  },
  {
    id: 'client_claude',
    clientId: 'coolify_claude_desktop_394821',
    clientSecret: '',
    name: 'Claude Desktop (MCP Client)',
    description: 'Model Context Protocol connector for Claude Desktop app to interact with Coolify infra via local MCP bridge.',
    redirectUris: ['http://localhost:3000/oauth/callback', 'http://127.0.0.1:8080/callback'],
    grants: ['authorization_code', 'refresh_token'],
    scopes: ['coolify:read', 'coolify:write', 'mcp:execute'],
    isTrusted: true,
    createdAt: '2026-12-01T19:30:00.000Z',
  },
  {
    id: 'client_cursor',
    clientId: 'coolify_cursor_ide_102938',
    clientSecret: '',
    name: 'Cursor AI IDE & Agent',
    description: 'AI code editor extension for provisioning preview environments and managing Coolify deployments directly.',
    redirectUris: ['vscode://coolify.cursor-extension/auth', 'https://cursor.com/auth/callback'],
    grants: ['authorization_code', 'refresh_token', 'client_credentials'],
    scopes: ['coolify:read', 'coolify:deploy', 'databases:manage'],
    isTrusted: false,
    createdAt: '2026-12-11T19:30:00.000Z',
  }
];

const initialServers: CoolifyServer[] = [
  {
    id: 'srv_production_01',
    name: 'Production US-East (Hetzner Dedicated)',
    ip: '116.202.180.45',
    status: 'online',
    version: '4.0.0-beta.326',
    cpuUsage: 24.5,
    memoryUsage: 62.1,
    diskUsage: 41.8,
    containersCount: 14,
  },
  {
    id: 'srv_staging_02',
    name: 'Staging EU-Central (DigitalOcean Droplet)',
    ip: '159.65.120.91',
    status: 'online',
    version: '4.0.0-beta.326',
    cpuUsage: 12.1,
    memoryUsage: 45.4,
    diskUsage: 28.0,
    containersCount: 8,
  }
];

const initialApplications: CoolifyApplication[] = [
  {
    id: 'app_saas_dashboard',
    name: 'SaaS Customer Portal',
    repository: 'coolifyio/saas-starter-kit',
    branch: 'main',
    status: 'running',
    serverId: 'srv_production_01',
    serverName: 'Production US-East (Hetzner Dedicated)',
    port: 3000,
    updatedAt: '2026-12-16T15:30:00.000Z',
  }
];

const initialAuditLogs: AuditLog[] = [];

export class OAuthStore {
  private clients: OAuthClient[] = [...initialClients];
  private tokens: OAuthToken[] = [];
  private consumedAuthCodeJtis = new Set<string>();
  private revokedTokenJtis = new Set<string>();
  private servers: CoolifyServer[] = [...initialServers];
  private applications: CoolifyApplication[] = [...initialApplications];
  private auditLogs: AuditLog[] = [...initialAuditLogs];

  private runtimeUpstreamConfig: {
    targetType: UpstreamTargetType;
    targetUrl: string;
    apiToken: string;
    updatedAt: string;
  } | null = null;

  private runtimeApprovalKeyHash: { salt: string; hash: string } | null = null;
  private signingSecret = '';
  private securitySettings: GatewaySecuritySettings = getDefaultSecuritySettings();
  private approvalKeyLockout: ApprovalLockoutState = createInitialLockoutState();

  constructor() {
    const saved = readPersistentState<PersistentOAuthState>();
    if (saved) {
      this.clients = (saved.clients ?? this.clients).map((client) => {
        const normalized: OAuthClient = {
          ...client,
          status: normalizeClientStatus(client.status),
          readOnlyMode: Boolean(client.readOnlyMode),
          allowedTools: Array.isArray(client.allowedTools) ? client.allowedTools : [],
        };
        // Remove legacy demo credentials that were committed in source code.
        if (['coolify_gpt_client_849201', 'coolify_claude_desktop_394821', 'coolify_cursor_ide_102938'].includes(normalized.clientId)) {
          return { ...normalized, clientSecret: '' };
        }
        return migrateChatGptConnectorClient(normalized);
      });
      this.tokens = saved.tokens ?? [];
      this.consumedAuthCodeJtis = new Set(saved.consumedAuthCodeJtis ?? []);
      this.revokedTokenJtis = new Set(saved.revokedTokenJtis ?? []);
      this.servers = saved.servers ?? this.servers;
      this.applications = saved.applications ?? this.applications;
      this.auditLogs = saved.auditLogs ?? [];
      this.runtimeUpstreamConfig = saved.runtimeUpstreamConfig ?? null;
      this.runtimeApprovalKeyHash = saved.runtimeApprovalKeyHash ?? null;
      this.signingSecret = saved.signingSecret ?? '';
      this.securitySettings = { ...getDefaultSecuritySettings(), ...(saved.securitySettings ?? {}) };
      this.approvalKeyLockout = saved.approvalKeyLockout ?? createInitialLockoutState();
    } else {
      const rawUrl = process.env.COOLIFY_URL?.trim() || '';
      const rawToken = process.env.COOLIFY_API_TOKEN?.trim() || '';
      const rawType = process.env.COOLIFY_UPSTREAM_TYPE?.trim() === 'mcp_server' ? 'mcp_server' : 'coolify_api';
      const safeUrl = rawUrl ? isSafeUpstreamUrl(rawUrl) : { valid: false };
      if (safeUrl.valid && safeUrl.normalized && rawToken.length >= 8) {
        this.runtimeUpstreamConfig = {
          targetType: rawType,
          targetUrl: safeUrl.normalized,
          apiToken: rawToken,
          updatedAt: new Date().toISOString(),
        };
      }
      const approvalKey = process.env.OAUTH_APPROVAL_KEY?.trim() || '';
      if (isValidEightDigitKey(approvalKey)) {
        this.runtimeApprovalKeyHash = hashApprovalKey(approvalKey);
      }
    }
    if (!this.signingSecret) this.signingSecret = crypto.randomBytes(32).toString('hex');
    process.env.OAUTH_SIGNING_SECRET = this.signingSecret;
    this.persist();
  }

  /**
   * Refresh the client registry from durable storage before OAuth lookups.
   * Next.js may execute route handlers in separate module runtimes; a process-local
   * singleton alone is therefore not a sufficient source of truth for DCR clients.
   */
  private refreshClientsFromPersistence(): void {
    const saved = readPersistentState<PersistentOAuthState>();
    if (!saved || !Array.isArray(saved.clients)) return;

    this.clients = saved.clients.map((client) => {
      const normalized: OAuthClient = {
        ...client,
        status: normalizeClientStatus(client.status),
        readOnlyMode: Boolean(client.readOnlyMode),
        allowedTools: Array.isArray(client.allowedTools) ? client.allowedTools : [],
      };
      if (['coolify_gpt_client_849201', 'coolify_claude_desktop_394821', 'coolify_cursor_ide_102938'].includes(normalized.clientId)) {
        return { ...normalized, clientSecret: '' };
      }
      return migrateChatGptConnectorClient(normalized);
    });
  }

  private persist(): void {
    const state: PersistentOAuthState = {
      clients: this.clients,
      tokens: this.tokens,
      consumedAuthCodeJtis: [...this.consumedAuthCodeJtis],
      revokedTokenJtis: [...this.revokedTokenJtis],
      servers: this.servers,
      applications: this.applications,
      auditLogs: this.auditLogs,
      runtimeUpstreamConfig: this.runtimeUpstreamConfig,
      runtimeApprovalKeyHash: this.runtimeApprovalKeyHash,
      signingSecret: this.signingSecret,
      securitySettings: this.securitySettings,
      approvalKeyLockout: this.approvalKeyLockout,
    };
    writePersistentState(state);
  }

  isApprovalKeyConfigured(): boolean {
    return this.runtimeApprovalKeyHash !== null;
  }

  isGatewayConfigured(): boolean {
    return this.getUpstreamConfigInternal() !== null;
  }

  needsBootstrap(): boolean {
    return !this.isGatewayConfigured() || !this.isApprovalKeyConfigured();
  }

  verifyApprovalKey(candidate: string): boolean {
    if (this.runtimeApprovalKeyHash) {
      return verifyApprovalKeyHash(candidate, this.runtimeApprovalKeyHash);
    }
    return false;
  }

  getApprovalLockoutStatus(): ApprovalLockoutStatus {
    return checkApprovalLockout(this.approvalKeyLockout);
  }

  verifyApprovalKeyWithLockout(
    candidate: string,
    contextEndpoint = '/api/auth/unlock',
    actorName = 'Gateway Admin'
  ): { ok: boolean; locked: boolean; retryAfterSeconds: number; attemptsRemaining: number } {
    const current = checkApprovalLockout(this.approvalKeyLockout);
    if (current.locked) {
      return {
        ok: false,
        locked: true,
        retryAfterSeconds: current.retryAfterSeconds,
        attemptsRemaining: 0,
      };
    }

    if (this.verifyApprovalKey(candidate)) {
      if (this.approvalKeyLockout.failedAttempts > 0 || this.approvalKeyLockout.lockedUntil > 0) {
        this.approvalKeyLockout = createInitialLockoutState();
        this.persist();
      }
      return {
        ok: true,
        locked: false,
        retryAfterSeconds: 0,
        attemptsRemaining: MAX_APPROVAL_KEY_FAILURES,
      };
    }

    const { nextState, status } = recordApprovalFailure(this.approvalKeyLockout);
    this.approvalKeyLockout = nextState;
    this.persist();

    if (status.locked) {
      this.addAuditLog({
        id: 'log_' + crypto.randomBytes(8).toString('hex'),
        timestamp: new Date().toISOString(),
        clientName: actorName,
        action: 'Approval Key Lockout Triggered',
        endpoint: contextEndpoint,
        status: 'unauthorized',
        details: `Locked 8-digit approval key attempts for ${status.retryAfterSeconds}s after ${MAX_APPROVAL_KEY_FAILURES} consecutive failures.`,
      });
    }

    return {
      ok: false,
      locked: status.locked,
      retryAfterSeconds: status.retryAfterSeconds,
      attemptsRemaining: status.attemptsRemaining,
    };
  }

  rotateApprovalKey(
    currentKey: string,
    newKey: string
  ): { ok: boolean; error?: string; locked?: boolean; retryAfterSeconds?: number } {
    const check = this.verifyApprovalKeyWithLockout(currentKey, '/api/auth/rotate-key', 'Gateway Admin');
    if (check.locked) {
      return {
        ok: false,
        locked: true,
        retryAfterSeconds: check.retryAfterSeconds,
        error: `Too many failed key attempts. Try again in ${check.retryAfterSeconds} seconds.`,
      };
    }
    if (!check.ok) {
      this.addAuditLog({
        id: 'log_' + crypto.randomBytes(8).toString('hex'),
        timestamp: new Date().toISOString(),
        clientName: 'Gateway Admin',
        action: 'Rotate Approval Access Key',
        endpoint: '/api/auth/rotate-key',
        status: 'unauthorized',
        details: `Rejected approval key rotation (${check.attemptsRemaining} attempts remaining before lockout).`,
      });
      return { ok: false, error: `Current 8-digit approval access key is incorrect (${check.attemptsRemaining} attempts remaining).` };
    }
    if (!isValidEightDigitKey(newKey)) {
      return { ok: false, error: 'New approval access key must be exactly 8 numeric digits.' };
    }
    this.runtimeApprovalKeyHash = hashApprovalKey(newKey);
    this.persist();
    this.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: 'Gateway Admin',
      action: 'Rotate Approval Access Key',
      endpoint: '/api/auth/rotate-key',
      status: 'success',
      details: 'Rotated the 8-digit approval access key used for console unlock and OAuth2 consent.',
    });
    return { ok: true };
  }

  claimBootstrapConfig(
    targetType: UpstreamTargetType,
    targetUrl: string,
    apiToken: string,
    eightDigitKey?: string
  ): { ok: boolean; error?: string; config?: UpstreamConfigPublic } {
    if (!this.isApprovalKeyConfigured()) {
      if (!eightDigitKey || !isValidEightDigitKey(eightDigitKey)) {
        return { ok: false, error: 'Approval access key must be exactly 8 digits.' };
      }
      this.runtimeApprovalKeyHash = hashApprovalKey(eightDigitKey);
    }
    this.runtimeUpstreamConfig = {
      targetType,
      targetUrl,
      apiToken,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return { ok: true, config: this.getUpstreamConfigPublic() };
  }

  getUpstreamConfigInternal(): {
    targetType: UpstreamTargetType;
    targetUrl: string;
    apiToken: string;
    updatedAt: string;
    source: 'database';
  } | null {
    if (this.runtimeUpstreamConfig) {
      return { ...this.runtimeUpstreamConfig, source: 'database' };
    }
    return null;
  }

  getSecuritySettings(): GatewaySecuritySettings {
    return { ...this.securitySettings };
  }

  setSecuritySettings(next: GatewaySecuritySettings): GatewaySecuritySettings {
    this.securitySettings = { ...next };
    this.persist();
    this.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: 'Gateway Admin',
      action: 'Security Policy Updated',
      endpoint: '/api/gateway/security',
      status: 'success',
      details: `Updated token TTL (${next.accessTokenTtlSeconds}s/${next.refreshTokenTtlSeconds}s), dynamic quarantine=${next.quarantineDynamicClients}, webhook=${next.webhookUrl ? 'configured' : 'off'}.`,
    });
    return this.getSecuritySettings();
  }

  shouldQuarantineDynamicClients(): boolean {
    return Boolean(this.securitySettings.quarantineDynamicClients);
  }

  private getPublicSecuritySettings() {
    return {
      accessTokenTtlSeconds: this.securitySettings.accessTokenTtlSeconds,
      refreshTokenTtlSeconds: this.securitySettings.refreshTokenTtlSeconds,
      quarantineDynamicClients: this.securitySettings.quarantineDynamicClients,
      webhookConfigured: Boolean(this.securitySettings.webhookUrl),
      webhookUrl: this.securitySettings.webhookUrl,
      webhookOnDenied: this.securitySettings.webhookOnDenied,
      webhookOnDeploy: this.securitySettings.webhookOnDeploy,
    };
  }

  getUpstreamConfigPublic(): UpstreamConfigPublic {
    const active = this.getUpstreamConfigInternal();
    const approvalKeyConfigured = this.isApprovalKeyConfigured();
    if (!active) {
      return {
        configured: false,
        approvalKeyConfigured,
        bootstrapRequired: true,
        source: null,
        targetType: null,
        targetUrl: null,
        apiRootUrl: null,
        apiBaseUrl: null,
        mcpUrl: null,
        maskedToken: null,
        oauth2Only: true,
        updatedAt: null,
        securitySettings: this.getPublicSecuritySettings(),
      };
    }
    const endpoints = resolveUpstreamEndpoints(active.targetUrl, active.targetType);
    return {
      configured: true,
      approvalKeyConfigured,
      bootstrapRequired: !approvalKeyConfigured,
      source: active.source,
      targetType: active.targetType,
      targetUrl: active.targetUrl,
      apiRootUrl: endpoints.apiRootUrl,
      apiBaseUrl: endpoints.apiBaseUrl,
      mcpUrl: endpoints.mcpUrl,
      maskedToken: maskSecret(active.apiToken),
      oauth2Only: true,
      updatedAt: active.updatedAt,
      securitySettings: this.getPublicSecuritySettings(),
    };
  }

  setUpstreamConfig(targetType: UpstreamTargetType, targetUrl: string, apiToken: string): UpstreamConfigPublic {
    this.runtimeUpstreamConfig = {
      targetType,
      targetUrl,
      apiToken,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.getUpstreamConfigPublic();
  }

  clearUpstreamConfig(): UpstreamConfigPublic {
    this.runtimeUpstreamConfig = null;
    this.persist();
    return this.getUpstreamConfigPublic();
  }

  // --- Admin Session (Stateless HMAC Token held in JS memory) ---
  issueAdminSessionToken(): string {
    const now = Date.now();
    const payload: SignedAdminPayload = {
      typ: 'admin',
      jti: crypto.randomBytes(10).toString('hex'),
      iat: now,
      exp: now + 8 * 3600 * 1000,
    };
    return 'adm_' + signStatelessPayload(payload);
  }

  verifyAdminSessionToken(token: string | null): boolean {
    if (!token || !token.startsWith('adm_')) return false;
    return verifyStatelessPayload<SignedAdminPayload>(token.slice(4), 'admin') !== null;
  }

  // --- Clients ---
  getClients() {
    this.refreshClientsFromPersistence();
    return this.clients.map((c) => ({
      ...c,
      status: normalizeClientStatus(c.status),
      readOnlyMode: Boolean(c.readOnlyMode),
      allowedTools: Array.isArray(c.allowedTools) ? c.allowedTools : [],
    }));
  }
  getClientById(id: string) {
    this.refreshClientsFromPersistence();
    const found = this.clients.find(c => c.id === id);
    if (!found) return undefined;
    return {
      ...found,
      status: normalizeClientStatus(found.status),
      readOnlyMode: Boolean(found.readOnlyMode),
      allowedTools: Array.isArray(found.allowedTools) ? found.allowedTools : [],
    };
  }
  getClientByClientId(clientId: string) {
    this.refreshClientsFromPersistence();
    const found = this.clients.find(c => c.clientId === clientId);
    if (!found) return undefined;
    return {
      ...found,
      status: normalizeClientStatus(found.status),
      readOnlyMode: Boolean(found.readOnlyMode),
      allowedTools: Array.isArray(found.allowedTools) ? found.allowedTools : [],
    };
  }
  addClient(client: OAuthClient) {
    const normalized: OAuthClient = {
      ...client,
      status: normalizeClientStatus(client.status),
      readOnlyMode: Boolean(client.readOnlyMode),
      allowedTools: Array.isArray(client.allowedTools) ? client.allowedTools : [],
    };
    this.clients.unshift(normalized);
    this.persist();
    return normalized;
  }
  updateClient(
    id: string,
    patch: Partial<
      Pick<
        OAuthClient,
        'name' | 'description' | 'redirectUris' | 'scopes' | 'grants' | 'isTrusted' | 'status' | 'readOnlyMode' | 'allowedTools'
      >
    >
  ) {
    const idx = this.clients.findIndex(c => c.id === id);
    if (idx === -1) return null;
    this.clients[idx] = { ...this.clients[idx], ...patch };
    this.persist();
    return this.getClientById(id) ?? this.clients[idx];
  }
  rotateClientSecret(id: string) {
    const idx = this.clients.findIndex(c => c.id === id);
    if (idx === -1) return null;
    const newSecret = 'cs_live_' + crypto.randomBytes(12).toString('hex');
    this.clients[idx] = { ...this.clients[idx], clientSecret: newSecret };
    this.persist();
    return this.clients[idx];
  }
  deleteClient(id: string) {
    const existing = this.clients.find(c => c.id === id);
    if (!existing) return false;
    const clientTokens = this.tokens.filter(t => t.clientId === existing.clientId);
    for (const token of clientTokens) {
      this.markTokenRecordRevoked(token);
    }
    this.clients = this.clients.filter(c => c.id !== id);
    this.tokens = this.tokens.filter(t => t.clientId !== existing.clientId);
    this.persist();
    return true;
  }

  // --- Stateless OAuth2 Authorization Codes & Tokens ---
  issueStatelessAuthCode(params: {
    clientId: string;
    redirectUri: string;
    resource: string;
    scopes: string[];
    codeChallenge?: string;
    codeChallengeMethod?: string;
  }): string {
    const payload: SignedCodePayload = {
      typ: 'auth_code',
      jti: crypto.randomBytes(10).toString('hex'),
      clientId: params.clientId,
      redirectUri: params.redirectUri,
      resource: params.resource,
      scopes: params.scopes,
      codeChallenge: params.codeChallenge,
      codeChallengeMethod: params.codeChallengeMethod,
      exp: Date.now() + 10 * 60 * 1000,
    };
    return 'ac_' + signStatelessPayload(payload);
  }

  consumeStatelessAuthCode(codeStr: string): SignedCodePayload | null {
    if (!codeStr || !codeStr.startsWith('ac_')) return null;
    const payload = verifyStatelessPayload<SignedCodePayload>(codeStr.slice(3), 'auth_code');
    if (!payload) return null;
    if (this.consumedAuthCodeJtis.has(payload.jti)) return null;
    this.consumedAuthCodeJtis.add(payload.jti);
    if (this.consumedAuthCodeJtis.size > 5000) {
      this.consumedAuthCodeJtis.clear();
    }
    this.persist();
    return payload;
  }

  issueStatelessTokenPair(clientId: string, clientName: string, scopes: string[], audience: string) {
    const now = Date.now();
    const accessJti = crypto.randomBytes(12).toString('hex');
    const refreshJti = crypto.randomBytes(12).toString('hex');
    const accessTtlSec = this.securitySettings.accessTokenTtlSeconds;
    const refreshTtlSec = this.securitySettings.refreshTokenTtlSeconds;

    const accessToken =
      'at_' +
      signStatelessPayload<SignedTokenPayload>({
        typ: 'access',
        jti: accessJti,
        clientId,
        clientName,
        scopes,
        aud: audience,
        iat: now,
        exp: now + accessTtlSec * 1000,
      });

    const refreshToken =
      'rt_' +
      signStatelessPayload<SignedTokenPayload>({
        typ: 'refresh',
        jti: refreshJti,
        clientId,
        clientName,
        scopes,
        aud: audience,
        iat: now,
        exp: now + refreshTtlSec * 1000,
      });

    const record: OAuthToken = {
      id: accessJti,
      clientId,
      clientName,
      accessToken,
      refreshToken,
      scopes,
      expiresAt: new Date(now + accessTtlSec * 1000).toISOString(),
      createdAt: new Date(now).toISOString(),
    };
    this.tokens.unshift(record);
    if (this.tokens.length > 200) this.tokens.pop();
    this.persist();

    return {
      ...record,
      expiresInSeconds: accessTtlSec,
    };
  }

  verifyStatelessAccessToken(accessToken: string): SignedTokenPayload | null {
    if (!accessToken || !accessToken.startsWith('at_')) return null;
    const payload = verifyStatelessPayload<SignedTokenPayload>(accessToken.slice(3), 'access');
    if (!payload) return null;
    if (this.revokedTokenJtis.has(payload.jti)) return null;
    return payload;
  }

  verifyStatelessRefreshToken(refreshToken: string): SignedTokenPayload | null {
    if (!refreshToken || !refreshToken.startsWith('rt_')) return null;
    const payload = verifyStatelessPayload<SignedTokenPayload>(refreshToken.slice(3), 'refresh');
    if (!payload) return null;
    if (this.revokedTokenJtis.has(payload.jti)) return null;
    return payload;
  }

  private markTokenRecordRevoked(token: OAuthToken): void {
    this.revokedTokenJtis.add(token.id);
    if (token.accessToken?.startsWith('at_')) {
      const accessPayload = verifyStatelessPayload<SignedTokenPayload>(token.accessToken.slice(3), 'access');
      if (accessPayload) this.revokedTokenJtis.add(accessPayload.jti);
    }
    if (token.refreshToken?.startsWith('rt_')) {
      const refreshPayload = verifyStatelessPayload<SignedTokenPayload>(token.refreshToken.slice(3), 'refresh');
      if (refreshPayload) this.revokedTokenJtis.add(refreshPayload.jti);
    }
    if (this.revokedTokenJtis.size > 5000) {
      this.revokedTokenJtis.clear();
    }
  }

  revokeStatelessToken(tokenStr: string) {
    let matchedClientName = 'OAuth2 Client';
    if (tokenStr.startsWith('at_')) {
      const p = verifyStatelessPayload<SignedTokenPayload>(tokenStr.slice(3), 'access');
      if (p) {
        this.revokedTokenJtis.add(p.jti);
        matchedClientName = p.clientName;
      }
    } else if (tokenStr.startsWith('rt_')) {
      const p = verifyStatelessPayload<SignedTokenPayload>(tokenStr.slice(3), 'refresh');
      if (p) {
        this.revokedTokenJtis.add(p.jti);
        matchedClientName = p.clientName;
      }
    }
    const matchingRecords = this.tokens.filter(
      (t) => t.accessToken === tokenStr || t.refreshToken === tokenStr
    );
    for (const record of matchingRecords) {
      matchedClientName = record.clientName;
      this.markTokenRecordRevoked(record);
    }
    this.tokens = this.tokens.filter((t) => t.accessToken !== tokenStr && t.refreshToken !== tokenStr);
    this.persist();
    this.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: matchedClientName,
      action: 'Token Revoked',
      endpoint: '/api/oauth/revoke',
      status: 'success',
      details: `Revoked token ${maskSecret(tokenStr)} via RFC 7009 revocation.`,
    });
  }

  getActiveTokens(clientId?: string) {
    const now = Date.now();
    return this.tokens
      .filter((t) => {
        if (clientId && t.clientId !== clientId) return false;
        if (this.revokedTokenJtis.has(t.id)) return false;
        const expMs = Date.parse(t.expiresAt);
        return Number.isNaN(expMs) || expMs > now;
      })
      .map((t) => ({
        id: t.id,
        clientId: t.clientId,
        clientName: t.clientName,
        scopes: t.scopes,
        createdAt: t.createdAt,
        expiresAt: t.expiresAt,
        maskedAccessToken: maskSecret(t.accessToken),
        maskedRefreshToken: t.refreshToken ? maskSecret(t.refreshToken) : null,
      }));
  }

  revokeTokenById(tokenId: string): boolean {
    const target = this.tokens.find((t) => t.id === tokenId);
    if (!target) return false;
    this.markTokenRecordRevoked(target);
    this.tokens = this.tokens.filter((t) => t.id !== tokenId);
    this.persist();
    this.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: target.clientName,
      action: 'Admin Revoked Token',
      endpoint: '/api/tokens/revoke',
      status: 'success',
      details: `Revoked active session ${maskSecret(target.accessToken)} (${target.scopes.join(' ')}).`,
    });
    return true;
  }

  revokeAllTokensForClient(clientId: string): number {
    const matching = this.tokens.filter((t) => t.clientId === clientId);
    if (matching.length === 0) return 0;
    const clientName = matching[0].clientName;
    for (const token of matching) {
      this.markTokenRecordRevoked(token);
    }
    this.tokens = this.tokens.filter((t) => t.clientId !== clientId);
    this.persist();
    this.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName,
      action: 'Revoked All Client Tokens',
      endpoint: '/api/tokens/revoke',
      status: 'success',
      details: `Revoked ${matching.length} active session${matching.length === 1 ? '' : 's'} for ${clientId}.`,
    });
    return matching.length;
  }

  getActiveTokensCountForClient(clientId: string) {
    return this.getActiveTokens(clientId).length;
  }

  // Coolify Data & MCP fallback
  getServers() { return this.servers; }
  getApplications() { return this.applications; }

  deployApplication(appId: string) {
    const app = this.applications.find(a => a.id === appId);
    if (app) {
      app.status = 'building';
      app.updatedAt = new Date().toISOString();
    }
    this.persist();
    return app;
  }

  restartService(serverId: string) {
    const srv = this.servers.find(s => s.id === serverId);
    if (srv) {
      srv.status = 'degraded';
    }
    this.persist();
    return srv;
  }

  getAuditLogs() { return this.auditLogs; }

  private async dispatchWebhook(url: string, payload: unknown): Promise<{ ok: boolean; status?: number; error?: string }> {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Coolify-OAuth2-Gateway/1.0',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });
      return { ok: res.ok, status: res.status };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Webhook request failed' };
    }
  }

  async sendTestWebhook(): Promise<{ ok: boolean; status?: number; error?: string }> {
    const url = this.securitySettings.webhookUrl?.trim();
    if (!url) {
      return { ok: false, error: 'Configure and save a webhook URL first.' };
    }
    const sampleLog: AuditLog = {
      id: 'log_test_' + crypto.randomBytes(4).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: 'Gateway Admin',
      action: 'Webhook Test Ping',
      endpoint: '/api/gateway/security',
      status: 'success',
      details: 'Test security alert triggered from Coolify Enterprise Gateway settings.',
    };
    return this.dispatchWebhook(url, buildWebhookPayload(sampleLog));
  }

  addAuditLog(log: AuditLog) {
    this.auditLogs.unshift(log);
    if (this.auditLogs.length > 100) this.auditLogs.pop();
    this.persist();
    if (shouldDispatchWebhook(this.securitySettings, log)) {
      void this.dispatchWebhook(this.securitySettings.webhookUrl, buildWebhookPayload(log));
    }
  }
}

const globalForOAuth = globalThis as unknown as { __coolifyOAuthStore?: OAuthStore };
export const oauthStore = globalForOAuth.__coolifyOAuthStore ?? (globalForOAuth.__coolifyOAuthStore = new OAuthStore());
