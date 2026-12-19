export type ClientLifecycleStatus = 'active' | 'paused' | 'quarantined';

export interface OAuthClient {
  id: string;
  clientId: string;
  clientSecret: string;
  name: string;
  description: string;
  redirectUris: string[];
  grants: ('authorization_code' | 'refresh_token' | 'client_credentials')[];
  scopes: string[];
  isTrusted: boolean;
  createdAt: string;
  status?: ClientLifecycleStatus;
  readOnlyMode?: boolean;
  allowedTools?: string[];
  rateLimitPerMinute?: number;
}

export interface OAuthToken {
  id: string;
  clientId: string;
  clientName: string;
  accessToken: string;
  refreshToken: string;
  scopes: string[];
  expiresAt: string;
  createdAt: string;
}

export interface AuthCode {
  code: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  codeChallenge?: string;
  codeChallengeMethod?: string;
  expiresAt: string;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: {
    type: string;
    properties: Record<string, any>;
    required?: string[];
  };
}

export interface CoolifyServer {
  id: string;
  name: string;
  ip: string;
  status: 'online' | 'offline' | 'degraded';
  version: string;
  cpuUsage: number;
  memoryUsage: number;
  diskUsage: number;
  containersCount: number;
}

export interface CoolifyApplication {
  id: string;
  name: string;
  repository: string;
  branch: string;
  status: 'running' | 'stopped' | 'building' | 'failed';
  serverId: string;
  serverName: string;
  port: number;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  clientName: string;
  action: string;
  endpoint: string;
  status: 'success' | 'unauthorized' | 'error';
  details: string;
}

export interface WebhookConfig {
  url: string;
  onDenied: boolean;
  onDeploy: boolean;
}

export interface GatewaySecuritySettings {
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  quarantineDynamicClients: boolean;
  webhookUrl: string;
  webhookOnDenied: boolean;
  webhookOnDeploy: boolean;
  defaultRateLimitPerMinute?: number;
  allowedCorsOrigins?: string[];
}

export interface RetiredJwksKey {
  kid: string;
  publicKeyPem: string;
  retiredAt: string;
  expiresAt: string;
}

export interface JwksStatus {
  activeKid: string;
  algorithm: 'RS256';
  previousKeys: Array<{
    kid: string;
    retiredAt: string;
    expiresAt: string;
  }>;
}

export interface WebhookDeliveryRecord {
  id: string;
  timestamp: string;
  eventAction: string;
  url: string;
  ok: boolean;
  status?: number;
  attempts: number;
  error?: string;
}

export interface ClientUsageStat {
  id: string;
  clientId: string;
  clientName: string;
  status: ClientLifecycleStatus;
  isTrusted: boolean;
  readOnlyMode: boolean;
  totalEvents: number;
  successCount: number;
  deniedCount: number;
  errorCount: number;
  activeTokens: number;
  lastEventAt: string | null;
}

export interface UpstreamHealthResult {
  configured: boolean;
  status: 'healthy' | 'degraded' | 'unreachable' | 'unconfigured';
  checkedAt: string;
  latencyMs: number | null;
  apiReachable: boolean;
  mcpReachable: boolean;
  apiStatus?: number;
  mcpStatus?: number;
  message: string;
}
