import crypto from 'crypto';

export interface NormalizedAuthorizePostInput {
  clientId: string;
  redirectUri: string;
  responseType: string;
  scope: string;
  state: string;
  codeChallenge: string | null;
  codeChallengeMethod: string | null;
  requestedResource: string | null;
  approvalKey: string;
  action: 'approve' | 'deny';
}

function readStringField(
  body: Record<string, unknown>,
  keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = body[key];
    if (typeof val === 'string') return val;
  }
  return undefined;
}

/**
 * Constant-time equality comparison for secrets and credentials.
 * Both inputs are hashed to fixed 32-byte digests first so differing lengths
 * cannot leak information via early exit.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Accepts both OAuth2 standard snake_case (client_id, redirect_uri, ...) and
 * legacy camelCase (clientId, redirectUri, ...) keys on POST /api/oauth/authorize.
 */
export function normalizeAuthorizePostBody(
  body: Record<string, unknown>
): NormalizedAuthorizePostInput {
  const clientId = (readStringField(body, ['clientId', 'client_id']) ?? '').trim();
  const redirectUri = (readStringField(body, ['redirectUri', 'redirect_uri']) ?? '').trim();
  const responseType = (readStringField(body, ['responseType', 'response_type']) ?? 'code').trim();
  const scope = (readStringField(body, ['scope']) ?? 'coolify:read mcp:execute').trim();
  const state = readStringField(body, ['state']) ?? '';
  const codeChallengeRaw = readStringField(body, ['codeChallenge', 'code_challenge']);
  const codeChallenge = codeChallengeRaw !== undefined ? codeChallengeRaw.trim() : null;
  const codeChallengeMethodRaw = readStringField(body, [
    'codeChallengeMethod',
    'code_challenge_method',
  ]);
  const codeChallengeMethod =
    codeChallengeMethodRaw !== undefined ? codeChallengeMethodRaw.trim() : null;

  let requestedResource: string | null = null;
  if ('resource' in body && body.resource !== undefined) {
    requestedResource = typeof body.resource === 'string' ? body.resource : '';
  }

  const approvalKey = (readStringField(body, ['approvalKey', 'approval_key']) ?? '').trim();
  const rawAction = readStringField(body, ['action']);
  const action = rawAction === 'deny' ? 'deny' : 'approve';

  return {
    clientId,
    redirectUri,
    responseType,
    scope,
    state,
    codeChallenge,
    codeChallengeMethod,
    requestedResource,
    approvalKey,
    action,
  };
}

export function normalizeClientCredentialsScopes(
  requested: string | null | undefined,
  allowedScopes: string[],
  supportedScopes: Set<string>
): string[] | null {
  const fallback = allowedScopes.includes('coolify:read')
    ? ['coolify:read']
    : allowedScopes.slice(0, 1);
  const rawList =
    requested && requested.trim()
      ? requested.trim().split(/\s+/).filter(Boolean)
      : fallback;
  if (rawList.length === 0) return null;
  if (rawList.some((s) => !supportedScopes.has(s) || !allowedScopes.includes(s))) {
    return null;
  }
  return [...new Set(rawList)];
}

export function resolvePublicOrigin(
  requestOrigin: string,
  configuredAppUrl?: string
): string {
  const configured = configuredAppUrl?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (
        parsed.protocol === 'https:' ||
        (parsed.protocol === 'http:' &&
          (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall back to the request origin when APP_URL is invalid.
    }
  }
  return requestOrigin;
}

export const SUPPORTED_OAUTH_SCOPES = [
  'coolify:read',
  'coolify:write',
  'coolify:deploy',
  'servers:manage',
  'databases:manage',
  'mcp:execute',
] as const;

export function buildAuthorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    introspection_endpoint: `${origin}/api/oauth/introspect`,
    jwks_uri: `${origin}/.well-known/jwks.json`,
    scopes_supported: [...SUPPORTED_OAUTH_SCOPES],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token', 'client_credentials'],
    token_endpoint_auth_methods_supported: [
      'client_secret_post',
      'client_secret_basic',
      'none',
    ],
    code_challenge_methods_supported: ['S256'],
    resource_parameter_supported: true,
    introspection_endpoint_auth_methods_supported: [
      'client_secret_basic',
      'client_secret_post',
      'none',
    ],
    revocation_endpoint_auth_methods_supported: [
      'client_secret_basic',
      'client_secret_post',
      'none',
    ],
  };
}

export function buildOidcDiscoveryMetadata(origin: string) {
  return {
    ...buildAuthorizationServerMetadata(origin),
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'jti', 'client_id', 'scope'],
    ui_locales_supported: ['en', 'ar'],
  };
}

export interface PublicRsaJwk {
  kty: 'RSA';
  use: 'sig';
  alg: 'RS256';
  kid: string;
  n: string;
  e: string;
}

export function extractPublicRsaJwk(publicKeyPem: string, kid: string): PublicRsaJwk {
  const keyObj = crypto.createPublicKey(publicKeyPem);
  const exported = keyObj.export({ format: 'jwk' });
  if (exported.kty !== 'RSA' || !exported.n || !exported.e) {
    throw new Error('Expected an RSA public key for JWKS export.');
  }
  return {
    kty: 'RSA',
    use: 'sig',
    alg: 'RS256',
    kid,
    n: exported.n,
    e: exported.e,
  };
}
