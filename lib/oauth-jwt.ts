import crypto from 'crypto';

export interface AccessJwtHeader {
  alg: 'RS256';
  typ: 'JWT';
  kid: string;
}

export interface AccessJwtClaims {
  iss: string;
  sub: string;
  aud: string;
  client_id: string;
  client_name: string;
  scope: string;
  jti: string;
  iat: number; // Unix seconds
  exp: number; // Unix seconds
  typ: 'access';
}

export interface VerifiedAccessJwt {
  typ: 'access';
  jti: string;
  clientId: string;
  clientName: string;
  scopes: string[];
  aud: string;
  iss: string;
  iat: number; // Epoch ms (matches SignedTokenPayload)
  exp: number; // Epoch ms (matches SignedTokenPayload)
  kid: string;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function isJwtFormat(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0 && /^[A-Za-z0-9_-]+$/.test(p));
}

export function signRs256AccessJwt(
  input: {
    issuer: string;
    audience: string;
    clientId: string;
    clientName: string;
    scopes: string[];
    jti: string;
    iatMs: number;
    expMs: number;
    kid: string;
  },
  privateKeyPem: string
): string {
  const header: AccessJwtHeader = {
    alg: 'RS256',
    typ: 'JWT',
    kid: input.kid,
  };
  const payload: AccessJwtClaims = {
    iss: input.issuer,
    sub: input.clientId,
    aud: input.audience,
    client_id: input.clientId,
    client_name: input.clientName,
    scope: input.scopes.join(' '),
    jti: input.jti,
    iat: Math.floor(input.iatMs / 1000),
    exp: Math.floor(input.expMs / 1000),
    typ: 'access',
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto.sign(
    'RSA-SHA256',
    Buffer.from(signingInput, 'utf8'),
    privateKeyPem
  );

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function verifyRs256AccessJwt(
  token: string,
  publicKeyPem: string,
  options: { nowMs?: number; expectedKid?: string } = {}
): VerifiedAccessJwt | null {
  if (!isJwtFormat(token)) return null;
  const parts = token.split('.');
  const [encodedHeader, encodedPayload, encodedSignature] = parts;

  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlDecode(encodedHeader)) as Record<string, unknown>;
    claims = JSON.parse(base64UrlDecode(encodedPayload)) as Record<string, unknown>;
  } catch {
    return null;
  }

  // Strict algorithm pinning — reject none, HS256, or any algorithm other than RS256.
  if (header.alg !== 'RS256' || header.typ !== 'JWT' || typeof header.kid !== 'string') {
    return null;
  }
  if (options.expectedKid && header.kid !== options.expectedKid) {
    return null;
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  let sigBytes: Buffer;
  try {
    sigBytes = Buffer.from(encodedSignature, 'base64url');
  } catch {
    return null;
  }

  let validSig = false;
  try {
    validSig = crypto.verify(
      'RSA-SHA256',
      Buffer.from(signingInput, 'utf8'),
      publicKeyPem,
      sigBytes
    );
  } catch {
    return null;
  }
  if (!validSig) return null;

  if (claims.typ !== 'access') return null;
  if (
    typeof claims.jti !== 'string' ||
    typeof claims.client_id !== 'string' ||
    typeof claims.aud !== 'string' ||
    typeof claims.iss !== 'string' ||
    typeof claims.iat !== 'number' ||
    typeof claims.exp !== 'number'
  ) {
    return null;
  }

  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (claims.exp <= nowSec) {
    return null;
  }

  const scopeStr = typeof claims.scope === 'string' ? claims.scope : '';
  const scopes = scopeStr.split(/\s+/).filter(Boolean);

  return {
    typ: 'access',
    jti: claims.jti,
    clientId: claims.client_id,
    clientName:
      typeof claims.client_name === 'string' ? claims.client_name : claims.client_id,
    scopes,
    aud: claims.aud,
    iss: claims.iss,
    iat: claims.iat * 1000,
    exp: claims.exp * 1000,
    kid: header.kid,
  };
}

export function extractUnverifiedJwtHeaderAndClaims(token: string): {
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
} | null {
  if (!isJwtFormat(token)) return null;
  const [encodedHeader, encodedPayload] = token.split('.');
  try {
    const header = JSON.parse(base64UrlDecode(encodedHeader)) as Record<string, unknown>;
    const claims = JSON.parse(base64UrlDecode(encodedPayload)) as Record<string, unknown>;
    return { header, claims };
  } catch {
    return null;
  }
}
