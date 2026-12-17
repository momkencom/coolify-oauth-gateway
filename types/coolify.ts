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
