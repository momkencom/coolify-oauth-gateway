import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { AVAILABLE_SCOPES } from '@/lib/client-utils';
import { verifyPkceChallenge, getCanonicalMcpResource, resolveMcpResource } from '@/lib/oauth-crypto';
import { evaluateClientLifecycle } from '@/lib/security-policy';
import {
  normalizeClientCredentialsScopes,
  resolvePublicOrigin,
  timingSafeStringEqual,
} from '@/lib/oauth-protocol';
import { getCorsHeaders } from '@/lib/runtime-guardrails';

function tokenCorsHeaders(req: NextRequest): Record<string, string> {
  return getCorsHeaders(
    req.headers.get('origin'),
    oauthStore.getAllowedCorsOrigins(),
    'POST, OPTIONS'
  );
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: tokenCorsHeaders(req) });
}

const supportedScopes = new Set<string>(AVAILABLE_SCOPES.map((s) => s.id));

function tokenError(error: string, description: string, status = 400, corsHeaders: Record<string, string> = {}) {
  return NextResponse.json(
    { error, error_description: description },
    { status, headers: { ...corsHeaders, 'Cache-Control': 'no-store', Pragma: 'no-cache' } }
  );
}

export async function POST(req: NextRequest) {
  const corsHeaders = tokenCorsHeaders(req);
  if (!oauthStore.isGatewayConfigured()) {
    return tokenError('gateway_not_configured', 'Coolify upstream URL and API token are not configured.', 503, corsHeaders);
  }

  let clientId: string | null = null;
  let clientSecret: string | null = null;
  let code: string | null = null;
  let grantType: string | null = null;
  let refreshToken: string | null = null;
  let codeVerifier: string | null = null;
  let redirectUri: string | null = null;
  let requestedScope: string | null = null;
  let requestedResource: string | null = null;

  const contentType = req.headers.get('content-type') || '';
  try {
    if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      clientId = formData.get('client_id') as string | null;
      clientSecret = formData.get('client_secret') as string | null;
      code = formData.get('code') as string | null;
      grantType = formData.get('grant_type') as string | null;
      refreshToken = formData.get('refresh_token') as string | null;
      codeVerifier = formData.get('code_verifier') as string | null;
      redirectUri = formData.get('redirect_uri') as string | null;
      requestedScope = formData.get('scope') as string | null;
      const resourceValue = formData.get('resource');
      requestedResource = typeof resourceValue === 'string' ? resourceValue : resourceValue === null ? null : '';
    } else {
      const body = await req.json();
      clientId = typeof body.client_id === 'string' ? body.client_id : null;
      clientSecret = typeof body.client_secret === 'string' ? body.client_secret : null;
      code = typeof body.code === 'string' ? body.code : null;
      grantType = typeof body.grant_type === 'string' ? body.grant_type : null;
      refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token : null;
      codeVerifier = typeof body.code_verifier === 'string' ? body.code_verifier : null;
      redirectUri = typeof body.redirect_uri === 'string' ? body.redirect_uri : null;
      requestedScope = typeof body.scope === 'string' ? body.scope : null;
      requestedResource = body.resource === undefined ? null : typeof body.resource === 'string' ? body.resource : '';
    }
  } catch {
    return tokenError('invalid_request', 'Request body must be valid form data or JSON.', 400, corsHeaders);
  }

  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Basic ')) {
    try {
      const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
      const colonIdx = decoded.indexOf(':');
      if (colonIdx > 0) {
        clientId = clientId || decodeURIComponent(decoded.slice(0, colonIdx));
        clientSecret = clientSecret || decodeURIComponent(decoded.slice(colonIdx + 1));
      }
    } catch {
      return tokenError('invalid_client', 'Malformed client authentication.', 401, corsHeaders);
    }
  }

  if (!grantType || !clientId) {
    return tokenError('invalid_request', 'grant_type and client_id are required.', 400, corsHeaders);
  }

  const client = oauthStore.getClientByClientId(clientId);
  if (!client) return tokenError('invalid_client', 'Client authentication failed.', 401, corsHeaders);

  const lifecycle = evaluateClientLifecycle(client);
  if (!lifecycle.allowed) {
    return tokenError(lifecycle.code || 'access_denied', lifecycle.reason || 'Client is not active.', 403, corsHeaders);
  }

  const issuerOrigin = resolvePublicOrigin(req.nextUrl.origin, process.env.APP_URL);
  const expectedResource = getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL);
  const resource = resolveMcpResource(requestedResource, expectedResource);
  if (!resource) return tokenError('invalid_target', 'The requested resource is not supported by this authorization server.', 400, corsHeaders);

  if (grantType === 'authorization_code') {
    if (!client.grants.includes('authorization_code') || !code || !redirectUri || !codeVerifier) {
      return tokenError('invalid_request', 'authorization_code grant requires code, redirect_uri, and code_verifier.', 400, corsHeaders);
    }
    if (client.clientSecret && (!clientSecret || !timingSafeStringEqual(clientSecret, client.clientSecret))) {
      return tokenError('invalid_client', 'Client authentication failed.', 401, corsHeaders);
    }
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
      return tokenError('invalid_grant', 'Invalid PKCE code_verifier.', 400, corsHeaders);
    }

    const authCodeObj = oauthStore.consumeStatelessAuthCode(code);
    if (
      !authCodeObj ||
      authCodeObj.clientId !== clientId ||
      authCodeObj.redirectUri !== redirectUri ||
      !authCodeObj.resource ||
      authCodeObj.resource !== resource ||
      !authCodeObj.codeChallenge ||
      authCodeObj.codeChallengeMethod !== 'S256' ||
      !verifyPkceChallenge(codeVerifier, authCodeObj.codeChallenge, 'S256')
    ) {
      oauthStore.addAuditLog({
        id: 'log_' + crypto.randomBytes(8).toString('hex'),
        timestamp: new Date().toISOString(),
        clientName: client.name,
        action: 'Token Exchange Failed',
        endpoint: '/api/oauth/token',
        status: 'unauthorized',
        details: 'PKCE verification, code binding, or redirect URI check failed.',
      });
      return tokenError('invalid_grant', 'Authorization code, redirect URI, client binding, or PKCE verification failed.', 400, corsHeaders);
    }

    const tokenRecord = oauthStore.issueStatelessTokenPair(client.clientId, client.name, authCodeObj.scopes, authCodeObj.resource, issuerOrigin);
    oauthStore.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: client.name,
      action: 'Token Exchange (authorization_code)',
      endpoint: '/api/oauth/token',
      status: 'success',
      details: `Issued Bearer & refresh tokens for scopes: ${authCodeObj.scopes.join(' ')}.`,
    });
    return NextResponse.json({
      access_token: tokenRecord.accessToken,
      token_type: 'Bearer',
      expires_in: tokenRecord.expiresInSeconds,
      refresh_token: tokenRecord.refreshToken,
      scope: authCodeObj.scopes.join(' '),
    }, { headers: { ...corsHeaders, 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
  }

  if (grantType === 'refresh_token') {
    if (!client.grants.includes('refresh_token') || !refreshToken) {
      return tokenError('invalid_request', 'refresh_token grant is not enabled or refresh_token is missing.', 400, corsHeaders);
    }
    if (client.clientSecret && (!clientSecret || !timingSafeStringEqual(clientSecret, client.clientSecret))) {
      return tokenError('invalid_client', 'Client authentication failed.', 401, corsHeaders);
    }
    const verifiedRefresh = oauthStore.verifyStatelessRefreshToken(refreshToken);
    if (!verifiedRefresh || verifiedRefresh.clientId !== clientId || !verifiedRefresh.aud || verifiedRefresh.aud !== resource) {
      oauthStore.addAuditLog({
        id: 'log_' + crypto.randomBytes(8).toString('hex'),
        timestamp: new Date().toISOString(),
        clientName: client.name,
        action: 'Refresh Token Rejected',
        endpoint: '/api/oauth/token',
        status: 'unauthorized',
        details: 'Invalid, expired, revoked, or resource-mismatched refresh token.',
      });
      return tokenError('invalid_grant', 'Invalid, expired, or resource-mismatched refresh_token.', 400, corsHeaders);
    }

    oauthStore.revokeStatelessToken(refreshToken);
    const tokenRecord = oauthStore.issueStatelessTokenPair(client.clientId, client.name, verifiedRefresh.scopes, verifiedRefresh.aud, issuerOrigin);
    oauthStore.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: client.name,
      action: 'Token Refreshed (refresh_token)',
      endpoint: '/api/oauth/token',
      status: 'success',
      details: `Rotated token pair for scopes: ${verifiedRefresh.scopes.join(' ')}.`,
    });
    return NextResponse.json({
      access_token: tokenRecord.accessToken,
      token_type: 'Bearer',
      expires_in: tokenRecord.expiresInSeconds,
      refresh_token: tokenRecord.refreshToken,
      scope: verifiedRefresh.scopes.join(' '),
    }, { headers: { ...corsHeaders, 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
  }

  if (grantType === 'client_credentials') {
    if (!client.grants.includes('client_credentials')) {
      return tokenError('unauthorized_client', 'client_credentials grant is not enabled for this client.', 403, corsHeaders);
    }
    if (!client.clientSecret || !clientSecret || !timingSafeStringEqual(clientSecret, client.clientSecret)) {
      oauthStore.addAuditLog({
        id: 'log_' + crypto.randomBytes(8).toString('hex'),
        timestamp: new Date().toISOString(),
        clientName: client.name,
        action: 'Client Credentials Rejected',
        endpoint: '/api/oauth/token',
        status: 'unauthorized',
        details: 'Confidential client authentication failed for client_credentials grant.',
      });
      return tokenError('invalid_client', 'Confidential client authentication is required for client_credentials.', 401, corsHeaders);
    }
    const grantedScopes = normalizeClientCredentialsScopes(
      requestedScope,
      client.scopes,
      supportedScopes
    );
    if (!grantedScopes) {
      return tokenError('invalid_scope', 'Requested scope is not allowed for this client.', 400, corsHeaders);
    }

    const tokenRecord = oauthStore.issueStatelessClientCredentialsToken(
      client.clientId,
      client.name,
      grantedScopes,
      resource,
      issuerOrigin
    );
    oauthStore.addAuditLog({
      id: 'log_' + crypto.randomBytes(8).toString('hex'),
      timestamp: new Date().toISOString(),
      clientName: client.name,
      action: 'Token Issued (client_credentials)',
      endpoint: '/api/oauth/token',
      status: 'success',
      details: `Issued service-to-service Bearer token for scopes: ${grantedScopes.join(' ')}.`,
    });
    return NextResponse.json({
      access_token: tokenRecord.accessToken,
      token_type: 'Bearer',
      expires_in: tokenRecord.expiresInSeconds,
      scope: grantedScopes.join(' '),
    }, { headers: { ...corsHeaders, 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
  }

  return tokenError('unsupported_grant_type', 'Only authorization_code, refresh_token, and client_credentials are supported.', 400, corsHeaders);
}
