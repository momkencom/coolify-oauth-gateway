export type UpstreamTargetType = 'coolify_api' | 'mcp_server';

export interface UpstreamConfigInput {
  targetType?: UpstreamTargetType | 'auto';
  targetUrl: string;
  apiToken: string;
}

export interface UpstreamConfigPublic {
  configured: boolean;
  approvalKeyConfigured: boolean;
  bootstrapRequired: boolean;
  source: 'database' | 'env' | 'runtime' | null;
  targetType: UpstreamTargetType | null;
  targetUrl: string | null;
  apiRootUrl?: string | null;
  apiBaseUrl?: string | null;
  mcpUrl?: string | null;
  maskedToken: string | null;
  oauth2Only: boolean;
  updatedAt: string | null;
  securitySettings?: {
    accessTokenTtlSeconds: number;
    refreshTokenTtlSeconds: number;
    quarantineDynamicClients: boolean;
    webhookConfigured: boolean;
    webhookUrl: string;
    webhookOnDenied: boolean;
    webhookOnDeploy: boolean;
    defaultRateLimitPerMinute?: number;
    allowedCorsOrigins?: string[];
  };
}

export interface ResolvedUpstreamEndpoints {
  baseUrl: string;
  apiRootUrl: string;
  apiBaseUrl: string;
  mcpUrl: string;
}

const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^169\.254\./,
  /^0\./,
];

export function isSafeUpstreamUrl(rawUrl: string): { valid: boolean; normalized?: string; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Upstream URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Enter a valid URL starting with https:// or http://.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Only https:// or http:// URLs are supported for upstream servers.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]' ||
    PRIVATE_IP_PATTERNS.some((re) => re.test(host))
  ) {
    return {
      valid: false,
      reason: 'Loopback and private network addresses are not permitted for upstream forwarding.',
    };
  }

  return { valid: true, normalized: parsed.toString().replace(/\/+$/, '') };
}

export function validateUpstreamConfig(input: UpstreamConfigInput): {
  valid: boolean;
  errors: Record<string, string>;
  normalizedUrl?: string;
  resolvedTargetType: UpstreamTargetType;
} {
  const errors: Record<string, string> = {};

  if (
    input.targetType !== undefined &&
    input.targetType !== 'auto' &&
    input.targetType !== 'coolify_api' &&
    input.targetType !== 'mcp_server'
  ) {
    errors.targetType = 'Invalid upstream service type.';
  }

  const urlCheck = isSafeUpstreamUrl(input.targetUrl);
  if (!urlCheck.valid) {
    errors.targetUrl = urlCheck.reason || 'Invalid upstream URL.';
  }

  const trimmedToken = input.apiToken.trim();
  if (!trimmedToken) {
    errors.apiToken = 'Coolify API token is required.';
  } else if (trimmedToken.length < 8) {
    errors.apiToken = 'API token must be at least 8 characters.';
  }

  const inferred = urlCheck.normalized
    ? inferUpstreamTargetType(urlCheck.normalized)
    : null;
  const resolvedTargetType: UpstreamTargetType =
    input.targetType === 'coolify_api' || input.targetType === 'mcp_server'
      ? input.targetType
      : inferred ?? 'coolify_api';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedUrl: urlCheck.normalized,
    resolvedTargetType,
  };
}

export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function inferUpstreamTargetType(rawUrl: string): UpstreamTargetType | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.toLowerCase().replace(/\/+$/, '');
    if (pathname === '/mcp' || pathname.endsWith('/mcp')) {
      return 'mcp_server';
    }
    if (pathname.includes('/api/')) {
      return 'coolify_api';
    }
    return null;
  } catch {
    return null;
  }
}

export function isMcpServerTarget(
  targetType: UpstreamTargetType | null | undefined,
  targetUrl: string | null | undefined
): boolean {
  if (targetType === 'mcp_server') return true;
  if (!targetUrl) return false;
  return inferUpstreamTargetType(targetUrl) === 'mcp_server';
}

export function resolveUpstreamEndpoints(
  rawUrl: string | null | undefined,
  targetType?: UpstreamTargetType | null
): ResolvedUpstreamEndpoints {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { baseUrl: '', apiRootUrl: '', apiBaseUrl: '', mcpUrl: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { baseUrl: trimmed, apiRootUrl: trimmed, apiBaseUrl: trimmed, mcpUrl: trimmed };
  }

  const origin = parsed.origin;
  const cleanPath = parsed.pathname.replace(/\/+$/, '');

  if (cleanPath.toLowerCase().endsWith('/mcp')) {
    const prefix = cleanPath.slice(0, -4);
    return {
      baseUrl: `${origin}${prefix}`,
      apiRootUrl: `${origin}${prefix}/api`,
      apiBaseUrl: `${origin}${prefix}/api/v1`,
      mcpUrl: `${origin}${cleanPath}`,
    };
  }

  const apiMatch = cleanPath.match(/^(.*)\/api(?:\/v\d+)?$/i);
  if (apiMatch) {
    const prefix = apiMatch[1] || '';
    const apiPath = cleanPath.toLowerCase().endsWith('/api') ? `${cleanPath}/v1` : cleanPath;
    return {
      baseUrl: `${origin}${prefix}`,
      apiRootUrl: `${origin}${prefix}/api`,
      apiBaseUrl: `${origin}${apiPath}`,
      mcpUrl: `${origin}${prefix}/mcp`,
    };
  }

  if (!cleanPath || cleanPath === '/') {
    return {
      baseUrl: origin,
      apiRootUrl: `${origin}/api`,
      apiBaseUrl: `${origin}/api/v1`,
      mcpUrl: `${origin}/mcp`,
    };
  }

  if (targetType === 'mcp_server') {
    return {
      baseUrl: origin,
      apiRootUrl: `${origin}/api`,
      apiBaseUrl: `${origin}/api/v1`,
      mcpUrl: `${origin}${cleanPath}`,
    };
  }

  return {
    baseUrl: `${origin}${cleanPath}`,
    apiRootUrl: `${origin}${cleanPath}/api`,
    apiBaseUrl: `${origin}${cleanPath}/api/v1`,
    mcpUrl: `${origin}${cleanPath}/mcp`,
  };
}
