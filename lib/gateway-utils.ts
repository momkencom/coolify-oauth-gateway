export type UpstreamTargetType = 'coolify_api' | 'mcp_server';

export interface UpstreamConfigInput {
  targetType: UpstreamTargetType;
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
  maskedToken: string | null;
  oauth2Only: boolean;
  updatedAt: string | null;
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
} {
  const errors: Record<string, string> = {};

  if (input.targetType !== 'coolify_api' && input.targetType !== 'mcp_server') {
    errors.targetType = 'Select either Coolify API URL or MCP Server URL.';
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

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedUrl: urlCheck.normalized,
  };
}

export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
