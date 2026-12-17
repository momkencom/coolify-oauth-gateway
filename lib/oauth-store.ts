import { OAuthClient, OAuthToken, AuthCode, CoolifyServer, CoolifyApplication, AuditLog } from '@/types/coolify';
import { UpstreamConfigPublic, UpstreamTargetType } from '@/lib/gateway-utils';
import { maskSecret } from '@/lib/client-utils';

const initialClients: OAuthClient[] = [
  {
    id: 'client_chatgpt',
    clientId: 'coolify_gpt_client_849201',
    clientSecret: 'cs_live_9f8e7d6c5b4a3z2y1w',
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
    clientSecret: 'cs_live_3a4b5c6d7e8f9g0h1i',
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
    clientSecret: 'cs_live_1z2y3x4w5v6u7t8s9r',
    name: 'Cursor AI IDE & Agent',
    description: 'AI code editor extension for provisioning preview environments and managing Coolify deployments directly.',
    redirectUris: ['vscode://coolify.cursor-extension/auth', 'https://cursor.com/auth/callback'],
    grants: ['authorization_code', 'refresh_token', 'client_credentials'],
    scopes: ['coolify:read', 'coolify:deploy', 'databases:manage'],
    isTrusted: false,
    createdAt: '2026-12-11T19:30:00.000Z',
  }
];

const initialTokens: OAuthToken[] = [
  {
    id: 'token_1',
    clientId: 'coolify_gpt_client_849201',
    clientName: 'ChatGPT (OpenAI Custom GPT)',
    accessToken: 'at_live_coolify_sec_9918273645',
    refreshToken: 'rt_live_coolify_sec_1122334455',
    scopes: ['coolify:read', 'coolify:write', 'coolify:deploy', 'servers:manage', 'mcp:execute'],
    expiresAt: '2027-01-16T19:30:00.000Z',
    createdAt: '2026-12-14T19:30:00.000Z',
  },
  {
    id: 'token_2',
    clientId: 'coolify_claude_desktop_394821',
    clientName: 'Claude Desktop (MCP Client)',
    accessToken: 'at_live_claude_mcp_5566778899',
    refreshToken: 'rt_live_claude_mcp_9988776655',
    scopes: ['coolify:read', 'coolify:write', 'mcp:execute'],
    expiresAt: '2027-01-16T19:30:00.000Z',
    createdAt: '2026-12-15T19:30:00.000Z',
  }
];

const initialAuthCodes: AuthCode[] = [];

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
  },
  {
    id: 'srv_gpu_03',
    name: 'AI Inference Node (Lambda Labs A100)',
    ip: '209.20.158.12',
    status: 'online',
    version: '4.0.0-beta.325',
    cpuUsage: 89.2,
    memoryUsage: 91.0,
    diskUsage: 78.5,
    containersCount: 3,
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
  },
  {
    id: 'app_ai_gateway',
    name: 'LLM Multi-Tenant Gateway',
    repository: 'coolifyio/ai-router-proxy',
    branch: 'main',
    status: 'running',
    serverId: 'srv_gpu_03',
    serverName: 'AI Inference Node (Lambda Labs A100)',
    port: 8080,
    updatedAt: '2026-12-16T07:30:00.000Z',
  },
  {
    id: 'app_docs_preview',
    name: 'Documentation & Knowledge Base',
    repository: 'coolifyio/docs-site',
    branch: 'staging',
    status: 'running',
    serverId: 'srv_staging_02',
    serverName: 'Staging EU-Central (DigitalOcean Droplet)',
    port: 4000,
    updatedAt: '2026-12-15T19:30:00.000Z',
  }
];

const initialAuditLogs: AuditLog[] = [
  {
    id: 'log_1',
    timestamp: '2026-12-16T19:30:00.000Z',
    clientName: 'ChatGPT (OpenAI Custom GPT)',
    action: 'MCP Tool Execution: list_servers',
    endpoint: '/api/mcp',
    status: 'success',
    details: 'Successfully retrieved 3 online Coolify servers for AI inspection.',
  },
  {
    id: 'log_2',
    timestamp: '2026-12-16T19:15:00.000Z',
    clientName: 'Claude Desktop (MCP Client)',
    action: 'Token Exchange (Authorization Code)',
    endpoint: '/api/oauth/token',
    status: 'success',
    details: 'Issued access token with scopes: coolify:read, coolify:write, mcp:execute.',
  },
  {
    id: 'log_3',
    timestamp: '2026-12-16T18:30:00.000Z',
    clientName: 'ChatGPT (OpenAI Custom GPT)',
    action: 'Token Introspection',
    endpoint: '/api/oauth/introspect',
    status: 'success',
    details: 'Token verified active for client coolify_gpt_client_849201.',
  }
];

function generateSecret(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

class OAuthStore {
  private clients: OAuthClient[] = [...initialClients];
  private tokens: OAuthToken[] = [...initialTokens];
  private authCodes: AuthCode[] = [...initialAuthCodes];
  private servers: CoolifyServer[] = [...initialServers];
  private applications: CoolifyApplication[] = [...initialApplications];
  private auditLogs: AuditLog[] = [...initialAuditLogs];
  private upstreamConfig: {
    targetType: UpstreamTargetType;
    targetUrl: string;
    apiToken: string;
    updatedAt: string;
  } | null = null;

  // Upstream Gateway Config
  isGatewayConfigured(): boolean {
    return this.upstreamConfig !== null;
  }
  getUpstreamConfigPublic(): UpstreamConfigPublic {
    if (!this.upstreamConfig) {
      return {
        configured: false,
        targetType: null,
        targetUrl: null,
        maskedToken: null,
        oauth2Only: true,
        updatedAt: null,
      };
    }
    return {
      configured: true,
      targetType: this.upstreamConfig.targetType,
      targetUrl: this.upstreamConfig.targetUrl,
      maskedToken: maskSecret(this.upstreamConfig.apiToken),
      oauth2Only: true,
      updatedAt: this.upstreamConfig.updatedAt,
    };
  }
  getUpstreamConfigInternal() {
    return this.upstreamConfig;
  }
  setUpstreamConfig(targetType: UpstreamTargetType, targetUrl: string, apiToken: string): UpstreamConfigPublic {
    this.upstreamConfig = {
      targetType,
      targetUrl,
      apiToken,
      updatedAt: new Date().toISOString(),
    };
    this.addAuditLog({
      id: 'log_' + Math.random().toString(36).slice(2, 11),
      timestamp: new Date().toISOString(),
      clientName: 'Gateway Administrator',
      action: 'OAuth2-Only Gateway Activated',
      endpoint: '/api/gateway/config',
      status: 'success',
      details: `Connected upstream ${targetType === 'coolify_api' ? 'Coolify API' : 'MCP Server'} (${targetUrl}). Enforcing OAuth2-only access.`
    });
    return this.getUpstreamConfigPublic();
  }
  clearUpstreamConfig(): UpstreamConfigPublic {
    this.upstreamConfig = null;
    this.addAuditLog({
      id: 'log_' + Math.random().toString(36).slice(2, 11),
      timestamp: new Date().toISOString(),
      clientName: 'Gateway Administrator',
      action: 'Upstream Disconnected',
      endpoint: '/api/gateway/config',
      status: 'success',
      details: 'Disconnected upstream Coolify target and locked OAuth2 gateway.'
    });
    return this.getUpstreamConfigPublic();
  }

  // Clients
  getClients() { return this.clients; }
  getClientById(id: string) {
    return this.clients.find(c => c.id === id);
  }
  getClientByClientId(clientId: string) {
    return this.clients.find(c => c.clientId === clientId);
  }
  addClient(client: OAuthClient) {
    this.clients.unshift(client);
    this.addAuditLog({
      id: 'log_' + Math.random().toString(36).slice(2, 11),
      timestamp: new Date().toISOString(),
      clientName: client.name,
      action: 'OAuth2 Client Registered',
      endpoint: '/api/clients',
      status: 'success',
      details: `Registered client ${client.clientId} with scopes: ${client.scopes.join(', ')}`
    });
    return client;
  }
  updateClient(id: string, patch: Partial<Pick<OAuthClient, 'name' | 'description' | 'redirectUris' | 'scopes' | 'grants' | 'isTrusted'>>) {
    const idx = this.clients.findIndex(c => c.id === id);
    if (idx === -1) return null;
    this.clients[idx] = { ...this.clients[idx], ...patch };
    return this.clients[idx];
  }
  rotateClientSecret(id: string) {
    const idx = this.clients.findIndex(c => c.id === id);
    if (idx === -1) return null;
    const newSecret = generateSecret('cs_live_');
    this.clients[idx] = { ...this.clients[idx], clientSecret: newSecret };
    this.addAuditLog({
      id: 'log_' + Math.random().toString(36).slice(2, 11),
      timestamp: new Date().toISOString(),
      clientName: this.clients[idx].name,
      action: 'Client Secret Rotated',
      endpoint: `/api/clients/${id}`,
      status: 'success',
      details: `Rotated OAuth2 secret for ${this.clients[idx].clientId}`
    });
    return this.clients[idx];
  }
  deleteClient(id: string) {
    const existing = this.clients.find(c => c.id === id);
    if (!existing) return false;
    this.clients = this.clients.filter(c => c.id !== id);
    // Also revoke any tokens belonging to this client
    this.tokens = this.tokens.filter(t => t.clientId !== existing.clientId);
    this.addAuditLog({
      id: 'log_' + Math.random().toString(36).slice(2, 11),
      timestamp: new Date().toISOString(),
      clientName: existing.name,
      action: 'OAuth2 Client Revoked',
      endpoint: `/api/clients/${id}`,
      status: 'success',
      details: `Revoked client ${existing.clientId} and all issued tokens`
    });
    return true;
  }

  // Tokens
  getTokens() { return this.tokens; }
  getActiveTokensCountForClient(clientId: string) {
    return this.tokens.filter(t => t.clientId === clientId).length;
  }
  addToken(token: OAuthToken) {
    this.tokens.unshift(token);
    this.addAuditLog({
      id: 'log_' + Math.random().toString(36).slice(2, 11),
      timestamp: new Date().toISOString(),
      clientName: token.clientName,
      action: 'Access Token Issued',
      endpoint: '/api/oauth/token',
      status: 'success',
      details: `Issued token with scopes: ${token.scopes.join(', ')}`
    });
    return token;
  }
  revokeToken(tokenId: string) {
    const token = this.tokens.find(t => t.id === tokenId);
    if (token) {
      this.tokens = this.tokens.filter(t => t.id !== tokenId);
      this.addAuditLog({
        id: 'log_' + Math.random().toString(36).slice(2, 11),
        timestamp: new Date().toISOString(),
        clientName: token.clientName,
        action: 'Token Revoked',
        endpoint: '/api/oauth/revoke',
        status: 'success',
        details: `Revoked access token ${token.accessToken.substring(0, 10)}...`
      });
    }
  }
  getTokenByAccessToken(accessToken: string) {
    return this.tokens.find(t => t.accessToken === accessToken);
  }

  // Auth Codes
  createAuthCode(code: AuthCode) {
    this.authCodes.push(code);
    return code;
  }
  consumeAuthCode(codeStr: string) {
    const idx = this.authCodes.findIndex(c => c.code === codeStr);
    if (idx === -1) return null;
    const code = this.authCodes[idx];
    this.authCodes.splice(idx, 1);
    return code;
  }

  // Coolify Data & MCP
  getServers() { return this.servers; }
  getApplications() { return this.applications; }
  
  deployApplication(appId: string) {
    const app = this.applications.find(a => a.id === appId);
    if (app) {
      app.status = 'building';
      app.updatedAt = new Date().toISOString();
      setTimeout(() => {
        app.status = 'running';
        app.updatedAt = new Date().toISOString();
      }, 5000);
    }
    return app;
  }

  restartService(serverId: string) {
    const srv = this.servers.find(s => s.id === serverId);
    if (srv) {
      srv.status = 'degraded';
      setTimeout(() => {
        srv.status = 'online';
      }, 4000);
    }
    return srv;
  }

  // Audit Logs
  getAuditLogs() { return this.auditLogs; }
  addAuditLog(log: AuditLog) {
    this.auditLogs.unshift(log);
    if (this.auditLogs.length > 100) this.auditLogs.pop();
  }
}

const globalForOAuth = globalThis as unknown as { __coolifyOAuthStore?: OAuthStore };
export const oauthStore = globalForOAuth.__coolifyOAuthStore ?? (globalForOAuth.__coolifyOAuthStore = new OAuthStore());
