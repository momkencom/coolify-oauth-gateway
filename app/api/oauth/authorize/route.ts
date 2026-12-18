import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { isValidRedirectUri, AVAILABLE_SCOPES } from '@/lib/client-utils';
import { extractBearerToken } from '@/lib/gateway-utils';
import { getCanonicalMcpResource, resolveMcpResource } from '@/lib/oauth-crypto';
import { evaluateClientLifecycle } from '@/lib/security-policy';

function getPublicOrigin(req: NextRequest): string {
  const configuredUrl = process.env.APP_URL?.trim();
  if (configuredUrl) {
    try {
      const parsed = new URL(configuredUrl);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return parsed.origin;
      }
    } catch {
      // Fall back to the request origin when APP_URL is malformed.
    }
  }
  return req.nextUrl.origin;
}

const supportedScopes = new Set<string>(AVAILABLE_SCOPES.map((scope) => scope.id));

function parseRequestedScopes(value: string | null, allowedScopes: string[]): string[] | null {
  const requested = (value || 'coolify:read mcp:execute').split(/\s+/).filter(Boolean);
  if (!requested.length || requested.some((scope) => !supportedScopes.has(scope) || !allowedScopes.includes(scope))) {
    return null;
  }
  return [...new Set(requested)];
}

function isValidS256Challenge(challenge: string | null, method: string | null): boolean {
  return method === 'S256' && Boolean(challenge && /^[A-Za-z0-9_-]{43}$/.test(challenge));
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const clientId = searchParams.get('client_id');
  const redirectUri = searchParams.get('redirect_uri');
  const responseType = searchParams.get('response_type') || 'code';
  const resourceValues = searchParams.getAll('resource');
  const expectedResource = getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL);
  const resource = resourceValues.length <= 1 ? resolveMcpResource(resourceValues[0] ?? null, expectedResource) : null;

  if (!oauthStore.isGatewayConfigured()) {
    return NextResponse.json({
      error: 'gateway_not_configured',
      error_description: 'Coolify upstream URL and API token must be configured before authorizing OAuth2 clients.',
    }, { status: 503 });
  }

  if (responseType !== 'code' || !clientId || !redirectUri || !isValidRedirectUri(redirectUri)) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'Invalid response_type, client_id, or redirect_uri.' }, { status: 400 });
  }

  if (!resource) {
    return NextResponse.json({ error: 'invalid_target', error_description: 'The requested resource is not supported by this authorization server.' }, { status: 400 });
  }

  const knownClient = oauthStore.getClientByClientId(clientId);
  if (!knownClient || !knownClient.grants.includes('authorization_code')) {
    return NextResponse.json({ error: 'unauthorized_client', error_description: 'Unknown client or authorization_code grant is not enabled.' }, { status: 400 });
  }
  const lifecycle = evaluateClientLifecycle(knownClient);
  if (!lifecycle.allowed) {
    return NextResponse.json({ error: lifecycle.code || 'access_denied', error_description: lifecycle.reason }, { status: 403 });
  }
  if (!knownClient.redirectUris.includes(redirectUri)) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'redirect_uri is not registered for this client_id.' }, { status: 400 });
  }

  const scopes = parseRequestedScopes(searchParams.get('scope'), knownClient.scopes);
  if (!scopes) {
    return NextResponse.json({ error: 'invalid_scope', error_description: 'Requested scope is not allowed for this client.' }, { status: 400 });
  }

  if (!isValidS256Challenge(searchParams.get('code_challenge'), searchParams.get('code_challenge_method'))) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'PKCE with code_challenge_method=S256 is required.' }, { status: 400 });
  }

  const consentUrl = new URL('/oauth/authorize', getPublicOrigin(req));
  searchParams.forEach((value, key) => consentUrl.searchParams.set(key, value));
  consentUrl.searchParams.set('resource', resource);
  return NextResponse.redirect(consentUrl.toString());
}

export async function POST(req: NextRequest) {
  if (!oauthStore.isGatewayConfigured()) {
    return NextResponse.json({ error: 'gateway_not_configured', error_description: 'Coolify upstream URL and API token must be configured first.' }, { status: 503 });
  }

  try {
    const body = await req.json();
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
    const redirectUri = typeof body.redirectUri === 'string' ? body.redirectUri.trim() : '';
    const scope = typeof body.scope === 'string' ? body.scope.trim() : 'coolify:read mcp:execute';
    const state = typeof body.state === 'string' ? body.state : '';
    const codeChallenge = typeof body.codeChallenge === 'string' ? body.codeChallenge : null;
    const codeChallengeMethod = typeof body.codeChallengeMethod === 'string' ? body.codeChallengeMethod : null;
    const requestedResource = body.resource === undefined ? null : typeof body.resource === 'string' ? body.resource : '';
    const resource = resolveMcpResource(requestedResource, getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL));
    const approvalKey = typeof body.approvalKey === 'string' ? body.approvalKey.trim() : '';
    const action = body.action === 'deny' ? 'deny' : 'approve';

    if (!resource) {
      return NextResponse.json({ error: 'invalid_target', error_description: 'The requested resource is not supported by this authorization server.' }, { status: 400 });
    }

    if (!clientId || !redirectUri || !isValidRedirectUri(redirectUri)) {
      return NextResponse.json({ error: 'invalid_request', error_description: 'Valid clientId and redirectUri are required.' }, { status: 400 });
    }

    const knownClient = oauthStore.getClientByClientId(clientId);
    if (!knownClient || !knownClient.grants.includes('authorization_code') || !knownClient.redirectUris.includes(redirectUri)) {
      return NextResponse.json({ error: 'unauthorized_client', error_description: 'Client or redirect URI is not registered.' }, { status: 400 });
    }
    const postLifecycle = evaluateClientLifecycle(knownClient);
    if (!postLifecycle.allowed && action !== 'deny') {
      return NextResponse.json({ error: postLifecycle.code || 'access_denied', error_description: postLifecycle.reason }, { status: 403 });
    }

    const requestedScopes = parseRequestedScopes(scope, knownClient.scopes);
    if (!requestedScopes) {
      return NextResponse.json({ error: 'invalid_scope', error_description: 'Requested scope is not allowed for this client.' }, { status: 400 });
    }
    if (!isValidS256Challenge(codeChallenge, codeChallengeMethod)) {
      return NextResponse.json({ error: 'invalid_request', error_description: 'PKCE with S256 is required.' }, { status: 400 });
    }

    if (action === 'deny') {
      const deniedRedirect = new URL(redirectUri);
      deniedRedirect.searchParams.set('error', 'access_denied');
      deniedRedirect.searchParams.set('error_description', 'The resource owner denied the authorization request.');
      if (state) deniedRedirect.searchParams.set('state', state);
      oauthStore.addAuditLog({
        id: 'log_' + crypto.randomBytes(8).toString('hex'),
        timestamp: new Date().toISOString(),
        clientName: knownClient.name,
        action: 'Authorization Denied',
        endpoint: '/api/oauth/authorize',
        status: 'unauthorized',
        details: `User denied authorization request for ${knownClient.clientId}.`,
      });
      return NextResponse.json({ success: true, denied: true, redirectTo: deniedRedirect.toString() }, {
        headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
      });
    }

    const adminToken = extractBearerToken(req.headers.get('authorization'));
    const hasAdminSession = oauthStore.verifyAdminSessionToken(adminToken);
    if (!hasAdminSession) {
      const keyCheck = approvalKey
        ? oauthStore.verifyApprovalKeyWithLockout(approvalKey, '/api/oauth/authorize', knownClient.name)
        : { ok: false, locked: oauthStore.getApprovalLockoutStatus().locked, retryAfterSeconds: oauthStore.getApprovalLockoutStatus().retryAfterSeconds, attemptsRemaining: oauthStore.getApprovalLockoutStatus().attemptsRemaining };

      if (keyCheck.locked) {
        return NextResponse.json(
          {
            error: 'too_many_requests',
            error_description: `Too many failed approval key attempts. Try again in ${keyCheck.retryAfterSeconds} seconds.`,
            retryAfterSeconds: keyCheck.retryAfterSeconds,
          },
          { status: 429, headers: { 'Retry-After': String(keyCheck.retryAfterSeconds) } }
        );
      }

      if (!keyCheck.ok) {
        oauthStore.addAuditLog({
          id: 'log_' + crypto.randomBytes(8).toString('hex'),
          timestamp: new Date().toISOString(),
          clientName: knownClient.name,
          action: 'Authorization Key Rejected',
          endpoint: '/api/oauth/authorize',
          status: 'unauthorized',
          details: `Rejected invalid 8-digit approval key attempt for ${knownClient.clientId} (${keyCheck.attemptsRemaining} attempts remaining).`,
        });
        return NextResponse.json(
          {
            error: 'access_denied',
            error_description: `Invalid approval access key (${keyCheck.attemptsRemaining} attempts remaining before lockout).`,
          },
          { status: 401 }
        );
      }
    }

    const code = oauthStore.issueStatelessAuthCode({
      clientId,
      redirectUri,
      resource,
      scopes: requestedScopes,
      codeChallenge,
      codeChallengeMethod,
    });

    oauthStore.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: knownClient.name,
      action: 'Authorization Approved',
      endpoint: '/api/oauth/authorize',
      status: 'success',
      details: `Issued PKCE authorization code for scopes: ${requestedScopes.join(' ')}.`,
    });

    const targetRedirect = new URL(redirectUri);
    targetRedirect.searchParams.set('code', code);
    if (state) targetRedirect.searchParams.set('state', state);

    return NextResponse.json({ success: true, redirectTo: targetRedirect.toString() });
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
}
