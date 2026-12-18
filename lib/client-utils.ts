import { OAuthClient } from '@/types/coolify';

export const AVAILABLE_SCOPES = [
  { id: 'offline_access', label: 'offline_access', summary: 'Maintain access by allowing refresh tokens' },
  { id: 'coolify:read', label: 'coolify:read', summary: 'Read servers, projects, and logs' },
  { id: 'coolify:write', label: 'coolify:write', summary: 'Modify environment variables and settings' },
  { id: 'coolify:deploy', label: 'coolify:deploy', summary: 'Trigger application deployments' },
  { id: 'servers:manage', label: 'servers:manage', summary: 'Restart services and inspect server nodes' },
  { id: 'databases:manage', label: 'databases:manage', summary: 'Inspect and back up managed databases' },
  { id: 'mcp:execute', label: 'mcp:execute', summary: 'Invoke Coolify Model Context Protocol tools' },
] as const;

/** Upgrade only the pre-registered ChatGPT connector to support durable OAuth sessions. */
export function migrateChatGptConnectorClient(client: OAuthClient): OAuthClient {
  if (client.clientId !== 'coolify_ai_9e18a52e8478') return client;

  const grants: OAuthClient['grants'] = Array.isArray(client.grants) ? client.grants : [];
  const scopes = Array.isArray(client.scopes) ? client.scopes : [];
  return {
    ...client,
    grants: [...new Set<OAuthClient['grants'][number]>([...grants, 'refresh_token'])],
    scopes: [...new Set([...scopes, 'offline_access'])],
  };
}

export interface ClientFormInput {
  name: string;
  description: string;
  redirectUrisText: string;
  scopes: string[];
  grants: ('authorization_code' | 'refresh_token' | 'client_credentials')[];
  isTrusted?: boolean;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  parsedRedirectUris: string[];
}

export function isValidRedirectUri(uri: string): boolean {
  const trimmed = uri.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const allowedProtocols = ['https:', 'http:', 'vscode:', 'cursor:'];
    if (!allowedProtocols.includes(parsed.protocol)) {
      return false;
    }
    if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function validateClientInput(input: ClientFormInput): ValidationResult {
  const errors: Record<string, string> = {};
  const trimmedName = input.name.trim();

  if (!trimmedName) {
    errors.name = 'Client name is required.';
  } else if (trimmedName.length < 2 || trimmedName.length > 80) {
    errors.name = 'Client name must be between 2 and 80 characters.';
  }

  const rawUris = input.redirectUrisText
    .split(/[\n,]+/)
    .map((u) => u.trim())
    .filter(Boolean);

  if (rawUris.length === 0) {
    errors.redirectUris = 'At least one OAuth2 redirect URI is required.';
  } else {
    const invalidUri = rawUris.find((u) => !isValidRedirectUri(u));
    if (invalidUri) {
      errors.redirectUris = `Invalid redirect URI "${invalidUri}". Use https://, localhost http://, or IDE scheme (vscode://, cursor://).`;
    }
  }

  if (!input.scopes || input.scopes.length === 0) {
    errors.scopes = 'Select at least one OAuth2 scope.';
  }

  if (!input.grants || input.grants.length === 0) {
    errors.grants = 'Select at least one OAuth2 grant type.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    parsedRedirectUris: rawUris,
  };
}

export function filterOAuthClients<T extends OAuthClient>(
  clients: T[],
  query: string,
  trustFilter: 'all' | 'verified' | 'custom'
): T[] {
  const q = query.trim().toLowerCase();
  return clients.filter((client) => {
    if (trustFilter === 'verified' && !client.isTrusted) return false;
    if (trustFilter === 'custom' && client.isTrusted) return false;

    if (!q) return true;
    const haystack = [
      client.name,
      client.description,
      client.clientId,
      ...client.scopes,
      ...client.redirectUris,
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(q);
  });
}

export function maskSecret(secret: string): string {
  if (!secret || secret.length <= 10) return '••••••••••••';
  return `${secret.slice(0, 8)}••••••••${secret.slice(-4)}`;
}

export function formatClientDate(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export interface ActiveTokenSummary {
  id: string;
  clientId: string;
  clientName: string;
  scopes: string[];
  createdAt: string;
  expiresAt: string;
  maskedAccessToken: string;
  maskedRefreshToken: string | null;
}

export function formatUtcTimestamp(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${month} ${day}, ${hh}:${mm}:${ss} UTC`;
}

