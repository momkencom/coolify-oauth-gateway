import crypto from 'crypto';
import { readPersistentState, writePersistentState } from '@/lib/sqlite-state';
import {
  OAuthClient,
  OAuthToken,
  CoolifyServer,
  CoolifyApplication,
  AuditLog,
  GatewaySecuritySettings,
  RetiredJwksKey,
  JwksStatus,
  WebhookDeliveryRecord,
} from '@/types/coolify';
import {
  isSafeUpstreamUrl,
  resolveUpstreamEndpoints,
  UpstreamConfigPublic,
  UpstreamTargetType,
} from '@/lib/gateway-utils';
import { maskSecret } from '@/lib/client-utils';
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
import {
  extractPublicRsaJwk,
  PublicRsaJwk,
  resolvePublicOrigin,
} from '@/lib/oauth-protocol';
import {
  extractUnverifiedJwtHeaderAndClaims,
  isJwtFormat,
  signRs256AccessJwt,
  verifyRs256AccessJwt,
} from '@/lib/oauth-jwt';
import {
  checkRateLimitWindow,
  clampGraceHours,
  formatWebhookTargetDisplay,
  pruneExpiredJwksKeys,
  RateLimitResult,
  RateLimitWindowBucket,
} from '@/lib/runtime-guardrails';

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
  jwksKid?: string;
  jwksPublicKeyPem?: string;
  jwksPrivateKeyPem?: string;
  previousJwksKeys?: RetiredJwksKey[];
  webhookDeliveries?: WebhookDeliveryRecord[];
  securitySettings?: GatewaySecuritySettings;
  approvalKeyLockout?: ApprovalLockoutState;
}

class OAuthStore {
  private clients: OAuthClient[] = [];
  private tokens: OAuthToken[] = [];
  private consumedAuthCodeJtis = new Set<string>();
  private revokedTokenJtis = new Set<string>();
  private servers: CoolifyServer[] = [];
  private applications: CoolifyApplication[] = [];
  private auditLogs: AuditLog[] = [];
  private rateLimitBuckets = new Map<string, RateLimitWindowBucket>();

  private runtimeUpstreamConfig: {
    targetType: UpstreamTargetType;
    targetUrl: string;
    apiToken: string;
    updatedAt: string;
  } | null = null;

  private runtimeApprovalKeyHash: { salt: string; hash: string } | null = null;
  private signingSecret = '';
  private jwksKid = '';
  private jwksPublicKeyPem = '';
  private jwksPrivateKeyPem = '';
  private previousJwksKeys: RetiredJwksKey[] = [];
  private webhookDeliveries: WebhookDeliveryRecord[] = [];
  private securitySettings: GatewaySecuritySettings = getDefaultSecuritySettings();
  private approvalKeyLockout: ApprovalLockoutState = createInitialLockoutState();

  constructor() {
    const saved = readPersistentState<PersistentOAuthState>();
    if (saved) {
      this.clients = (saved.clients ?? []).map((client) => ({
        ...client,
        status: normalizeClientStatus(client.status),
        readOnlyMode: Boolean(client.readOnlyMode),
        allowedTools: Array.isArray(client.allowedTools) ? client.allowedTools : [],
        rateLimitPerMinute:
          typeof client.rateLimitPerMinute === 'number' && client.rateLimitPerMinute > 0
            ? Math.round(client.rateLimitPerMinute)
            : 0,
      }));
      this.tokens = saved.tokens ?? [];
      this.consumedAuthCodeJtis = new Set(saved.consumedAuthCodeJtis ?? []);
      this.revokedTokenJtis = new Set(saved.revokedTokenJtis ?? []);
      this.servers = saved.servers ?? [];
      this.applications = saved.applications ?? [];
      this.auditLogs = saved.auditLogs ?? [];
      this.runtimeUpstreamConfig = saved.runtimeUpstreamConfig ?? null;
      this.runtimeApprovalKeyHash = saved.runtimeApprovalKeyHash ?? null;
      this.signingSecret = saved.signingSecret ?? '';
      this.jwksKid = saved.jwksKid ?? '';
      this.jwksPublicKeyPem = saved.jwksPublicKeyPem ?? '';
      this.jwksPrivateKeyPem = saved.jwksPrivateKeyPem ?? '';
      this.previousJwksKeys = pruneExpiredJwksKeys(saved.previousJwksKeys);
      this.webhookDeliveries = Array.isArray(saved.webhookDeliveries)
        ? saved.webhookDeliveries.slice(0, 50)
        : [];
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
    if (!this.jwksKid || !this.jwksPublicKeyPem || !this.jwksPrivateKeyPem) {
      const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      });
      this.jwksKid = 'coolify-gw-' + crypto.randomBytes(6).toString('hex');
      this.jwksPublicKeyPem = publicKey;
      this.jwksPrivateKeyPem = privateKey;
    }
    process.env.OAUTH_SIGNING_SECRET = this.signingSecret;
    this.persist();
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
      jwksKid: this.jwksKid,
      jwksPublicKeyPem: this.jwksPublicKeyPem,
      jwksPrivateKeyPem: this.jwksPrivateKeyPem,
      previousJwksKeys: pruneExpiredJwksKeys(this.previousJwksKeys),
      webhookDeliveries: this.webhookDeliveries.slice(0, 50),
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
    return {
      ...this.securitySettings,
      defaultRateLimitPerMinute: this.securitySettings.defaultRateLimitPerMinute ?? 0,
      allowedCorsOrigins: Array.isArray(this.securitySettings.allowedCorsOrigins)
        ? [...this.securitySettings.allowedCorsOrigins]
        : [],
    };
  }

  setSecuritySettings(next: GatewaySecuritySettings): GatewaySecuritySettings {
    this.securitySettings = {
      ...next,
      defaultRateLimitPerMinute: next.defaultRateLimitPerMinute ?? 0,
      allowedCorsOrigins: Array.isArray(next.allowedCorsOrigins)
        ? [...next.allowedCorsOrigins]
        : [],
    };
    this.persist();
    this.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: 'Gateway Admin',
      action: 'Security Policy Updated',
      endpoint: '/api/gateway/security',
      status: 'success',
      details: `Updated token TTL (${next.accessTokenTtlSeconds}s/${next.refreshTokenTtlSeconds}s), dynamic quarantine=${next.quarantineDynamicClients}, rateLimit=${next.defaultRateLimitPerMinute || 'unlimited'}/min, corsOrigins=${(next.allowedCorsOrigins ?? []).length}, webhook=${next.webhookUrl ? 'configured' : 'off'}.`,
    });
    return this.getSecuritySettings();
  }

  shouldQuarantineDynamicClients(): boolean {
    return Boolean(this.securitySettings.quarantineDynamicClients);
  }

  getAllowedCorsOrigins(): string[] {
    return Array.isArray(this.securitySettings.allowedCorsOrigins)
      ? [...this.securitySettings.allowedCorsOrigins]
      : [];
  }

  checkClientRateLimit(clientId: string, perClientLimit?: number): RateLimitResult {
    const effectiveLimit =
      typeof perClientLimit === 'number' && perClientLimit > 0
        ? Math.round(perClientLimit)
        : Math.max(0, Math.round(this.securitySettings.defaultRateLimitPerMinute ?? 0));
    return checkRateLimitWindow(this.rateLimitBuckets, clientId, effectiveLimit);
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
      defaultRateLimitPerMinute: this.securitySettings.defaultRateLimitPerMinute ?? 0,
      allowedCorsOrigins: Array.isArray(this.securitySettings.allowedCorsOrigins)
        ? [...this.securitySettings.allowedCorsOrigins]
        : [],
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
    return this.clients.map((c) => ({
      ...c,
      status: normalizeClientStatus(c.status),
      readOnlyMode: Boolean(c.readOnlyMode),
      allowedTools: Array.isArray(c.allowedTools) ? c.allowedTools : [],
      rateLimitPerMinute:
        typeof c.rateLimitPerMinute === 'number' && c.rateLimitPerMinute > 0
          ? Math.round(c.rateLimitPerMinute)
          : 0,
    }));
  }
  getClientById(id: string) {
    const found = this.clients.find(c => c.id === id);
    if (!found) return undefined;
    return {
      ...found,
      status: normalizeClientStatus(found.status),
      readOnlyMode: Boolean(found.readOnlyMode),
      allowedTools: Array.isArray(found.allowedTools) ? found.allowedTools : [],
      rateLimitPerMinute:
        typeof found.rateLimitPerMinute === 'number' && found.rateLimitPerMinute > 0
          ? Math.round(found.rateLimitPerMinute)
          : 0,
    };
  }
  getClientByClientId(clientId: string) {
    const found = this.clients.find(c => c.clientId === clientId);
    if (!found) return undefined;
    return {
      ...found,
      status: normalizeClientStatus(found.status),
      readOnlyMode: Boolean(found.readOnlyMode),
      allowedTools: Array.isArray(found.allowedTools) ? found.allowedTools : [],
      rateLimitPerMinute:
        typeof found.rateLimitPerMinute === 'number' && found.rateLimitPerMinute > 0
          ? Math.round(found.rateLimitPerMinute)
          : 0,
    };
  }
  addClient(client: OAuthClient) {
    const normalized: OAuthClient = {
      ...client,
      status: normalizeClientStatus(client.status),
      readOnlyMode: Boolean(client.readOnlyMode),
      allowedTools: Array.isArray(client.allowedTools) ? client.allowedTools : [],
      rateLimitPerMinute:
        typeof client.rateLimitPerMinute === 'number' && client.rateLimitPerMinute > 0
          ? Math.round(client.rateLimitPerMinute)
          : 0,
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
        'name' | 'description' | 'redirectUris' | 'scopes' | 'grants' | 'isTrusted' | 'status' | 'readOnlyMode' | 'allowedTools' | 'rateLimitPerMinute'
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

  issueStatelessTokenPair(
    clientId: string,
    clientName: string,
    scopes: string[],
    audience: string,
    issuer?: string
  ) {
    const now = Date.now();
    const accessJti = crypto.randomBytes(12).toString('hex');
    const refreshJti = crypto.randomBytes(12).toString('hex');
    const accessTtlSec = this.securitySettings.accessTokenTtlSeconds;
    const refreshTtlSec = this.securitySettings.refreshTokenTtlSeconds;
    const resolvedIssuer =
      issuer?.trim() ||
      resolvePublicOrigin(new URL(audience).origin, process.env.APP_URL);

    const accessToken = signRs256AccessJwt(
      {
        issuer: resolvedIssuer,
        audience,
        clientId,
        clientName,
        scopes,
        jti: accessJti,
        iatMs: now,
        expMs: now + accessTtlSec * 1000,
        kid: this.jwksKid,
      },
      this.jwksPrivateKeyPem
    );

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

  private pruneRetiredKeys(nowMs = Date.now()): RetiredJwksKey[] {
    const kept = pruneExpiredJwksKeys(this.previousJwksKeys, nowMs);
    if (kept.length !== this.previousJwksKeys.length) {
      this.previousJwksKeys = kept;
      this.persist();
    }
    return kept;
  }

  getPublicJwks(): { keys: PublicRsaJwk[] } {
    const active = extractPublicRsaJwk(this.jwksPublicKeyPem, this.jwksKid);
    const retired = this.pruneRetiredKeys().map((entry) =>
      extractPublicRsaJwk(entry.publicKeyPem, entry.kid)
    );
    return {
      keys: [active, ...retired],
    };
  }

  getJwksStatus(): JwksStatus {
    const retired = this.pruneRetiredKeys();
    return {
      activeKid: this.jwksKid,
      algorithm: 'RS256',
      previousKeys: retired.map((k) => ({
        kid: k.kid,
        retiredAt: k.retiredAt,
        expiresAt: k.expiresAt,
      })),
    };
  }

  rotateJwksKey(graceHours = 24): { jwksStatus: JwksStatus; publicJwks: { keys: PublicRsaJwk[] } } {
    const nowMs = Date.now();
    const hours = clampGraceHours(graceHours, 24);
    const retiredEntry: RetiredJwksKey = {
      kid: this.jwksKid,
      publicKeyPem: this.jwksPublicKeyPem,
      retiredAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + hours * 3600 * 1000).toISOString(),
    };

    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const previousKid = this.jwksKid;
    this.previousJwksKeys = [
      retiredEntry,
      ...pruneExpiredJwksKeys(this.previousJwksKeys, nowMs).filter((k) => k.kid !== previousKid),
    ].slice(0, 5);
    this.jwksKid = 'coolify-gw-' + crypto.randomBytes(6).toString('hex');
    this.jwksPublicKeyPem = publicKey;
    // Immediately drop the old private key so it can never sign new tokens.
    this.jwksPrivateKeyPem = privateKey;
    this.persist();

    this.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date(nowMs).toISOString(),
      clientName: 'Gateway Admin',
      action: 'RS256 JWKS Key Rotated',
      endpoint: '/api/gateway/jwks/rotate',
      status: 'success',
      details: `Rotated active signing key from ${previousKid} to ${this.jwksKid} (${hours}h grace window).`,
    });

    return {
      jwksStatus: this.getJwksStatus(),
      publicJwks: this.getPublicJwks(),
    };
  }

  private verifyAccessJwtAcrossKeyring(accessToken: string) {
    if (!isJwtFormat(accessToken)) return null;
    const unverified = extractUnverifiedJwtHeaderAndClaims(accessToken);
    const kid = typeof unverified?.header?.kid === 'string' ? unverified.header.kid : '';
    if (!kid) return null;

    if (kid === this.jwksKid) {
      return verifyRs256AccessJwt(accessToken, this.jwksPublicKeyPem, {
        expectedKid: this.jwksKid,
      });
    }

    const retired = this.pruneRetiredKeys().find((entry) => entry.kid === kid);
    if (!retired) return null;
    return verifyRs256AccessJwt(accessToken, retired.publicKeyPem, {
      expectedKid: retired.kid,
    });
  }

  signAndVerifyEphemeralJwtProbe(issuer: string, audience: string): {
    alg: string;
    kid: string;
    verified: boolean;
  } {
    const now = Date.now();
    const jwt = signRs256AccessJwt(
      {
        issuer,
        audience,
        clientId: 'conformance-probe',
        clientName: 'Conformance Probe',
        scopes: ['coolify:read'],
        jti: 'probe_' + crypto.randomBytes(6).toString('hex'),
        iatMs: now,
        expMs: now + 60_000,
        kid: this.jwksKid,
      },
      this.jwksPrivateKeyPem
    );
    const verified = verifyRs256AccessJwt(jwt, this.jwksPublicKeyPem, {
      expectedKid: this.jwksKid,
    });
    return {
      alg: 'RS256',
      kid: this.jwksKid,
      verified: Boolean(verified),
    };
  }

  issueStatelessClientCredentialsToken(
    clientId: string,
    clientName: string,
    scopes: string[],
    audience: string,
    issuer?: string
  ) {
    const now = Date.now();
    const accessJti = crypto.randomBytes(12).toString('hex');
    const accessTtlSec = this.securitySettings.accessTokenTtlSeconds;
    const resolvedIssuer =
      issuer?.trim() ||
      resolvePublicOrigin(new URL(audience).origin, process.env.APP_URL);

    const accessToken = signRs256AccessJwt(
      {
        issuer: resolvedIssuer,
        audience,
        clientId,
        clientName,
        scopes,
        jti: accessJti,
        iatMs: now,
        expMs: now + accessTtlSec * 1000,
        kid: this.jwksKid,
      },
      this.jwksPrivateKeyPem
    );

    const record: OAuthToken = {
      id: accessJti,
      clientId,
      clientName,
      accessToken,
      refreshToken: '',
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
    if (!accessToken) return null;

    if (isJwtFormat(accessToken)) {
      const verifiedJwt = this.verifyAccessJwtAcrossKeyring(accessToken);
      if (!verifiedJwt) return null;
      if (this.revokedTokenJtis.has(verifiedJwt.jti)) return null;
      return {
        typ: 'access',
        jti: verifiedJwt.jti,
        clientId: verifiedJwt.clientId,
        clientName: verifiedJwt.clientName,
        scopes: verifiedJwt.scopes,
        aud: verifiedJwt.aud,
        iat: verifiedJwt.iat,
        exp: verifiedJwt.exp,
      };
    }

    if (!accessToken.startsWith('at_')) return null;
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
    if (token.accessToken) {
      if (isJwtFormat(token.accessToken)) {
        const verifiedJwt = this.verifyAccessJwtAcrossKeyring(token.accessToken);
        if (verifiedJwt) this.revokedTokenJtis.add(verifiedJwt.jti);
      } else if (token.accessToken.startsWith('at_')) {
        const accessPayload = verifyStatelessPayload<SignedTokenPayload>(token.accessToken.slice(3), 'access');
        if (accessPayload) this.revokedTokenJtis.add(accessPayload.jti);
      }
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
    if (isJwtFormat(tokenStr)) {
      const verifiedJwt = this.verifyAccessJwtAcrossKeyring(tokenStr);
      if (verifiedJwt) {
        this.revokedTokenJtis.add(verifiedJwt.jti);
        matchedClientName = verifiedJwt.clientName;
      }
    } else if (tokenStr.startsWith('at_')) {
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

  getWebhookDeliveries(): WebhookDeliveryRecord[] {
    return this.webhookDeliveries.slice(0, 50);
  }

  private recordWebhookDelivery(entry: WebhookDeliveryRecord): void {
    this.webhookDeliveries.unshift(entry);
    if (this.webhookDeliveries.length > 50) {
      this.webhookDeliveries = this.webhookDeliveries.slice(0, 50);
    }
    this.persist();
  }

  private async dispatchWebhook(
    url: string,
    payload: unknown,
    eventAction: string
  ): Promise<{ ok: boolean; status?: number; attempts: number; error?: string }> {
    const safeCheck = isSafeUpstreamUrl(url);
    if (!safeCheck.valid || !safeCheck.normalized) {
      const error = safeCheck.reason || 'Webhook URL blocked by network safety policy.';
      this.recordWebhookDelivery({
        id: 'wh_' + crypto.randomBytes(6).toString('hex'),
        timestamp: new Date().toISOString(),
        eventAction,
        url: formatWebhookTargetDisplay(url),
        ok: false,
        attempts: 0,
        error,
      });
      return { ok: false, attempts: 0, error };
    }

    const maxAttempts = 2;
    let attemptsMade = 0;
    let lastStatus: number | undefined;
    let lastError: string | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      attemptsMade = attempt;
      try {
        const res = await fetch(safeCheck.normalized, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Coolify-OAuth2-Gateway/1.0',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(5000),
        });
        lastStatus = res.status;
        if (res.ok) {
          this.recordWebhookDelivery({
            id: 'wh_' + crypto.randomBytes(6).toString('hex'),
            timestamp: new Date().toISOString(),
            eventAction,
            url: formatWebhookTargetDisplay(safeCheck.normalized),
            ok: true,
            status: res.status,
            attempts: attempt,
          });
          return { ok: true, status: res.status, attempts: attempt };
        }
        lastError = `HTTP ${res.status}`;
        // Retry once only on transient server/rate-limit errors
        if (attempt < maxAttempts && (res.status >= 500 || res.status === 429)) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Webhook request failed';
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
      }
    }

    this.recordWebhookDelivery({
      id: 'wh_' + crypto.randomBytes(6).toString('hex'),
      timestamp: new Date().toISOString(),
      eventAction,
      url: formatWebhookTargetDisplay(safeCheck.normalized),
      ok: false,
      status: lastStatus,
      attempts: attemptsMade,
      error: lastError,
    });
    return { ok: false, status: lastStatus, attempts: attemptsMade, error: lastError };
  }

  async sendTestWebhook(): Promise<{ ok: boolean; status?: number; attempts?: number; error?: string }> {
    const url = this.securitySettings.webhookUrl?.trim();
    if (!url) {
      return { ok: false, attempts: 0, error: 'Configure and save a webhook URL first.' };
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
    return this.dispatchWebhook(url, buildWebhookPayload(sampleLog), sampleLog.action);
  }

  addAuditLog(log: AuditLog) {
    this.auditLogs.unshift(log);
    if (this.auditLogs.length > 100) this.auditLogs.pop();
    this.persist();
    if (shouldDispatchWebhook(this.securitySettings, log)) {
      void this.dispatchWebhook(
        this.securitySettings.webhookUrl,
        buildWebhookPayload(log),
        log.action
      );
    }
  }
}

const globalForOAuth = globalThis as unknown as { __coolifyOAuthStore?: OAuthStore };
export const oauthStore = globalForOAuth.__coolifyOAuthStore ?? (globalForOAuth.__coolifyOAuthStore = new OAuthStore());
