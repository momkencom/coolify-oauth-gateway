export type TokenAuthMethod = 'client_secret_post' | 'client_secret_basic' | 'none';

export interface AuthorizationUrlParams {
  origin: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  codeChallenge: string;
  resource?: string;
}

export interface ParsedAuthorizationRedirect {
  ok: boolean;
  code: string | null;
  state: string | null;
  stateMatched: boolean;
  error: string | null;
  errorDescription: string | null;
}

export interface TokenExchangeRequestSpec {
  headers: Record<string, string>;
  body: string;
  maskedHeaders: Record<string, string>;
  maskedBody: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toBase64(value: string): string {
  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  return Buffer.from(value, 'utf8').toString('base64');
}

export function generateOAuthState(byteLength = 16): string {
  const webCrypto = globalThis.crypto;
  if (!webCrypto?.getRandomValues) {
    throw new Error('Secure random generation requires Web Crypto.');
  }
  const bytes = new Uint8Array(byteLength);
  webCrypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export function buildAuthorizationRequestUrl(params: AuthorizationUrlParams): string {
  const base = params.origin.trim() || 'https://your-gateway-host';
  const url = new URL('/api/oauth/authorize', base);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId.trim());
  url.searchParams.set('redirect_uri', params.redirectUri.trim());
  if (params.scope.trim()) {
    url.searchParams.set('scope', params.scope.trim());
  }
  if (params.state.trim()) {
    url.searchParams.set('state', params.state.trim());
  }
  if (params.codeChallenge.trim()) {
    url.searchParams.set('code_challenge', params.codeChallenge.trim());
    url.searchParams.set('code_challenge_method', 'S256');
  }
  if (params.resource?.trim()) {
    url.searchParams.set('resource', params.resource.trim());
  }
  return url.toString();
}

export function parseAuthorizationRedirect(
  redirectTo: string,
  expectedState?: string
): ParsedAuthorizationRedirect {
  if (!redirectTo || typeof redirectTo !== 'string') {
    return {
      ok: false,
      code: null,
      state: null,
      stateMatched: false,
      error: 'invalid_redirect',
      errorDescription: 'No redirect URL was returned by the authorization endpoint.',
    };
  }

  try {
    const parsed = new URL(redirectTo, 'https://gateway.invalid');
    const code = parsed.searchParams.get('code');
    const state = parsed.searchParams.get('state');
    const error = parsed.searchParams.get('error');
    const errorDescription = parsed.searchParams.get('error_description');
    const stateMatched = !expectedState ? true : state === expectedState;

    return {
      ok: Boolean(code) && !error && stateMatched,
      code,
      state,
      stateMatched,
      error,
      errorDescription,
    };
  } catch {
    return {
      ok: false,
      code: null,
      state: null,
      stateMatched: false,
      error: 'invalid_redirect',
      errorDescription: 'Malformed redirect URL returned by the authorization endpoint.',
    };
  }
}

export function redactTokenValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

export function buildTokenExchangeRequest(params: {
  grantType: 'authorization_code' | 'refresh_token';
  clientId: string;
  clientSecret?: string | null;
  authMethod: TokenAuthMethod;
  code?: string;
  redirectUri?: string;
  codeVerifier?: string;
  refreshToken?: string;
  resource?: string;
}): TokenExchangeRequestSpec {
  const form = new URLSearchParams();
  const maskedForm = new URLSearchParams();

  form.set('grant_type', params.grantType);
  maskedForm.set('grant_type', params.grantType);

  form.set('client_id', params.clientId.trim());
  maskedForm.set('client_id', params.clientId.trim());

  if (params.grantType === 'authorization_code') {
    if (params.code?.trim()) {
      form.set('code', params.code.trim());
      maskedForm.set('code', redactTokenValue(params.code));
    }
    if (params.redirectUri?.trim()) {
      form.set('redirect_uri', params.redirectUri.trim());
      maskedForm.set('redirect_uri', params.redirectUri.trim());
    }
    if (params.codeVerifier?.trim()) {
      form.set('code_verifier', params.codeVerifier.trim());
      maskedForm.set('code_verifier', redactTokenValue(params.codeVerifier));
    }
  } else if (params.refreshToken?.trim()) {
    form.set('refresh_token', params.refreshToken.trim());
    maskedForm.set('refresh_token', redactTokenValue(params.refreshToken));
  }

  if (params.resource?.trim()) {
    form.set('resource', params.resource.trim());
    maskedForm.set('resource', params.resource.trim());
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  const maskedHeaders: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };

  const secret = params.clientSecret?.trim() || '';
  if (params.authMethod === 'client_secret_basic' && secret) {
    const basicCredentials = `${encodeURIComponent(params.clientId.trim())}:${encodeURIComponent(secret)}`;
    headers.Authorization = `Basic ${toBase64(basicCredentials)}`;
    maskedHeaders.Authorization = `Basic ${redactTokenValue(toBase64(basicCredentials))}`;
  } else if (params.authMethod === 'client_secret_post' && secret) {
    form.set('client_secret', secret);
    maskedForm.set('client_secret', redactTokenValue(secret));
  }

  return {
    headers,
    body: form.toString(),
    maskedHeaders,
    maskedBody: maskedForm.toString(),
  };
}

export function formatUtcTimestamp(unixSeconds?: number): string {
  if (typeof unixSeconds !== 'number' || !Number.isFinite(unixSeconds)) {
    return '—';
  }
  return new Date(unixSeconds * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function nowMs(): number {
  return performance.now();
}

export function elapsedMs(startedAtMs: number): number {
  return Math.max(1, Math.round(performance.now() - startedAtMs));
}

export function createTraceId(): string {
  return `trace_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createUtcClockLabel(): string {
  return `${new Date().toISOString().slice(11, 19)} UTC`;
}

export function nextRpcId(): number {
  return Date.now() + Math.floor(Math.random() * 1000);
}
