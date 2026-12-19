import type { RetiredJwksKey } from '@/types/coolify';

export interface RateLimitWindowBucket {
  count: number;
  windowStartMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const MIN_RATE_LIMIT_PER_MINUTE = 10;
export const MAX_RATE_LIMIT_PER_MINUTE = 10_000;

export function checkRateLimitWindow(
  buckets: Map<string, RateLimitWindowBucket>,
  key: string,
  limitPerMinute: number,
  nowMs = Date.now()
): RateLimitResult {
  const normalizedLimit =
    Number.isFinite(limitPerMinute) && limitPerMinute > 0 ? Math.floor(limitPerMinute) : 0;

  if (normalizedLimit === 0) {
    return {
      allowed: true,
      limit: 0,
      remaining: 0,
      resetSeconds: 0,
    };
  }

  // Periodic lightweight cleanup to keep memory bounded.
  if (buckets.size > 2000) {
    for (const [entryKey, entry] of buckets.entries()) {
      if (nowMs - entry.windowStartMs >= RATE_LIMIT_WINDOW_MS) {
        buckets.delete(entryKey);
      }
    }
  }

  const existing = buckets.get(key);
  if (!existing || nowMs - existing.windowStartMs >= RATE_LIMIT_WINDOW_MS) {
    buckets.set(key, { count: 1, windowStartMs: nowMs });
    return {
      allowed: true,
      limit: normalizedLimit,
      remaining: Math.max(0, normalizedLimit - 1),
      resetSeconds: Math.ceil(RATE_LIMIT_WINDOW_MS / 1000),
    };
  }

  const elapsed = nowMs - existing.windowStartMs;
  const resetSeconds = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - elapsed) / 1000));

  if (existing.count >= normalizedLimit) {
    return {
      allowed: false,
      limit: normalizedLimit,
      remaining: 0,
      resetSeconds,
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    limit: normalizedLimit,
    remaining: Math.max(0, normalizedLimit - existing.count),
    resetSeconds,
  };
}

export function buildRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  if (!result.limit) return {};
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(result.resetSeconds),
  };
  if (!result.allowed) {
    headers['Retry-After'] = String(Math.max(1, result.resetSeconds));
  }
  return headers;
}

export function parseCorsOriginsText(raw: string | string[] | undefined | null): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : raw.split(/[\n,]+/);
  return items.map((entry) => entry.trim()).filter(Boolean);
}

export function normalizeCorsOrigins(raw: string | string[] | undefined | null): {
  valid: boolean;
  origins: string[];
  invalidEntries: string[];
} {
  const candidates = parseCorsOriginsText(raw);
  const origins: string[] = [];
  const invalidEntries: string[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    if (candidate === '*' || candidate.includes('*')) {
      invalidEntries.push(`${candidate} (wildcard origins are not allowed)`);
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      invalidEntries.push(`${candidate} (invalid origin URL)`);
      continue;
    }

    const host = parsed.hostname.toLowerCase();
    const isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    const isAllowedScheme =
      parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocalhost);

    if (!isAllowedScheme) {
      invalidEntries.push(`${candidate} (use https://, or http:// for localhost only)`);
      continue;
    }

    if (parsed.username || parsed.password) {
      invalidEntries.push(`${candidate} (credentials are not allowed in origins)`);
      continue;
    }

    const origin = parsed.origin;
    if (!seen.has(origin)) {
      seen.add(origin);
      origins.push(origin);
    }
  }

  return {
    valid: invalidEntries.length === 0,
    origins,
    invalidEntries,
  };
}

export function getCorsHeaders(
  requestOrigin: string | null | undefined,
  allowedOrigins: string[] | undefined | null,
  methods = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
): Record<string, string> {
  if (!requestOrigin || !Array.isArray(allowedOrigins) || allowedOrigins.length === 0) {
    return {};
  }

  const trimmed = requestOrigin.trim();
  if (!allowedOrigins.includes(trimmed)) {
    return {};
  }

  return {
    'Access-Control-Allow-Origin': trimmed,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version',
    'Access-Control-Expose-Headers':
      'Mcp-Session-Id, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After',
    'Access-Control-Max-Age': '600',
  };
}

export function pruneExpiredJwksKeys(
  keys: RetiredJwksKey[] | undefined | null,
  nowMs = Date.now()
): RetiredJwksKey[] {
  if (!Array.isArray(keys)) return [];
  return keys.filter((key) => {
    if (!key || !key.kid || !key.publicKeyPem || !key.expiresAt) return false;
    const expMs = Date.parse(key.expiresAt);
    return Number.isFinite(expMs) && expMs > nowMs;
  });
}

export function formatWebhookTargetDisplay(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '—';
  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const maskedPath =
      segments.length === 0
        ? ''
        : '/' +
          segments
            .map((seg, idx) => {
              if (idx === segments.length - 1 && seg.length >= 12) {
                return `${seg.slice(0, 4)}…${seg.slice(-4)}`;
              }
              return seg.length > 24 ? `${seg.slice(0, 8)}…` : seg;
            })
            .join('/');
    return `${parsed.origin}${maskedPath}${parsed.search ? '?…' : ''}`;
  } catch {
    return trimmed.slice(0, 32);
  }
}

export function clampGraceHours(raw: unknown, fallback = 24): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(168, Math.round(num)));
}
