import crypto from 'crypto';
import { readPersistentState } from './sqlite-state';

export interface SignedCodePayload {
  typ: 'auth_code';
  jti: string;
  clientId: string;
  redirectUri: string;
  resource: string;
  scopes: string[];
  codeChallenge?: string;
  codeChallengeMethod?: string;
  exp: number;
}

export interface SignedTokenPayload {
  typ: 'access' | 'refresh';
  jti: string;
  clientId: string;
  clientName: string;
  scopes: string[];
  aud?: string;
  iat: number;
  exp: number;
}

export interface SignedAdminPayload {
  typ: 'admin';
  jti: string;
  iat: number;
  exp: number;
}

type AnySignedPayload = SignedCodePayload | SignedTokenPayload | SignedAdminPayload;

const globalCryptoState = globalThis as unknown as {
  __coolifyOAuthSigningKey?: Buffer;
};

function getSigningKey(): Buffer {
  const envSecret = process.env.OAUTH_SIGNING_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  try {
    const saved = readPersistentState<{ signingSecret?: string }>();
    if (saved?.signingSecret && saved.signingSecret.length >= 16) {
      process.env.OAUTH_SIGNING_SECRET = saved.signingSecret;
      return crypto.createHash('sha256').update(saved.signingSecret).digest();
    }
  } catch {
    // fallback
  }
  const envApprovalKey =
    process.env.OAUTH_APPROVAL_KEY?.trim() || process.env.APPROVAL_ACCESS_KEY?.trim();
  if (envApprovalKey && /^\d{8}$/.test(envApprovalKey)) {
    return crypto
      .createHmac('sha256', 'coolify-stateless-oauth2-gateway-v1')
      .update(envApprovalKey)
      .digest();
  }
  if (!globalCryptoState.__coolifyOAuthSigningKey) {
    globalCryptoState.__coolifyOAuthSigningKey = crypto.randomBytes(32);
  }
  return globalCryptoState.__coolifyOAuthSigningKey;
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

export function signStatelessPayload<T extends AnySignedPayload>(payload: T): string {
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyStatelessPayload<T extends AnySignedPayload>(
  token: string,
  expectedType: T['typ']
): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (parsed.typ !== expectedType) return null;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isValidEightDigitKey(key: string): boolean {
  return /^\d{8}$/.test(key.trim());
}

export function hashApprovalKey(key: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(key.trim(), salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyApprovalKeyHash(
  candidate: string,
  stored: { salt: string; hash: string }
): boolean {
  if (!isValidEightDigitKey(candidate)) return false;
  const derived = crypto.scryptSync(candidate.trim(), stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function verifyPlaintextApprovalKey(candidate: string, expectedKey: string): boolean {
  if (!isValidEightDigitKey(candidate) || !isValidEightDigitKey(expectedKey)) {
    return false;
  }
  const a = crypto.createHash('sha256').update(candidate.trim()).digest();
  const b = crypto.createHash('sha256').update(expectedKey.trim()).digest();
  return crypto.timingSafeEqual(a, b);
}

export function verifyPkceChallenge(
  codeVerifier: string,
  codeChallenge: string,
  method: string = 'S256'
): boolean {
  if (!codeVerifier || !codeChallenge) return false;
  if (method === 'S256') {
    const computed = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const a = Buffer.from(computed, 'utf8');
    const b = Buffer.from(codeChallenge, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (method === 'plain') {
    const a = Buffer.from(codeVerifier, 'utf8');
    const b = Buffer.from(codeChallenge, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}


export function getCanonicalMcpResource(requestOrigin: string, configuredAppUrl?: string): string {
  let origin = requestOrigin;
  if (configuredAppUrl?.trim()) {
    try {
      const configured = new URL(configuredAppUrl);
      if (configured.protocol === 'https:' || (configured.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(configured.hostname))) {
        origin = configured.origin;
      }
    } catch {
      // Fall back to the trusted request origin when APP_URL is malformed.
    }
  }

  const parsedOrigin = new URL(origin);
  if (parsedOrigin.protocol !== 'https:' && !(parsedOrigin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsedOrigin.hostname))) {
    throw new Error('The MCP resource origin must use HTTPS outside localhost.');
  }
  return new URL('/server/mcp', parsedOrigin.origin).toString();
}

export function resolveMcpResource(requested: string | null, expected: string): string | null {
  if (requested === null) return expected;
  if (typeof requested !== 'string' || !requested.trim()) return null;
  try {
    const resource = new URL(requested);
    const expectedUrl = new URL(expected);
    const secure = resource.protocol === 'https:' ||
      (resource.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(resource.hostname));
    if (!secure || resource.username || resource.password || resource.hash || resource.search) return null;
    if (resource.origin !== expectedUrl.origin) return null;
    const cleanPath = resource.pathname.replace(/\/+$/, '');
    const cleanExpected = expectedUrl.pathname.replace(/\/+$/, '');
    if (cleanPath === cleanExpected || cleanPath === '/server/mcp' || cleanPath === '/mcp') {
      return expectedUrl.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function hasMcpAudience(audience: string | undefined, expected: string): boolean {
  if (typeof audience !== 'string' || !audience.trim()) return false;
  if (audience === expected) return true;
  try {
    const audUrl = new URL(audience);
    const expUrl = new URL(expected);
    if (audUrl.origin !== expUrl.origin) return false;
    const audPath = audUrl.pathname.replace(/\/+$/, '');
    const expPath = expUrl.pathname.replace(/\/+$/, '');
    return (
      (audPath === '/server/mcp' || audPath === '/mcp') &&
      (expPath === '/server/mcp' || expPath === '/mcp')
    );
  } catch {
    return false;
  }
}
