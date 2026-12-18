import { getCanonicalMcpResource } from '@/lib/oauth-crypto';

export interface ProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  scopes_supported: string[];
  bearer_methods_supported: ['header'];
}

export function getProtectedResourceMetadata(
  requestOrigin: string,
  configuredAppUrl?: string
): ProtectedResourceMetadata {
  const resource = getCanonicalMcpResource(requestOrigin, configuredAppUrl);
  const authorizationServer = new URL(resource).origin;
  return {
    resource,
    authorization_servers: [authorizationServer],
    scopes_supported: [
      'coolify:read',
      'coolify:write',
      'coolify:deploy',
      'servers:manage',
      'databases:manage',
      'mcp:execute',
    ],
    bearer_methods_supported: ['header'],
  };
}
