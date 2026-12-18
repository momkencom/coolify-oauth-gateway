import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { AVAILABLE_SCOPES, isValidRedirectUri } from '@/lib/client-utils';
import { OAuthClient } from '@/types/coolify';

export const runtime = 'nodejs';

const allowedScopes = new Set<string>(AVAILABLE_SCOPES.map((scope) => scope.id));
const registrationsByIp = new Map<string, { count: number; resetAt: number }>();
const MAX_REGISTRATIONS_PER_HOUR = 20;

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const current = registrationsByIp.get(ip);
  if (!current || current.resetAt <= now) {
    registrationsByIp.set(ip, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return false;
  }
  if (current.count >= MAX_REGISTRATIONS_PER_HOUR) return true;
  current.count += 1;
  return false;
}

function randomClientId(): string {
  return 'dcr_' + crypto.randomBytes(24).toString('base64url');
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || req.headers.get('x-real-ip')?.trim()
    || 'unknown';
  if (rateLimited(ip)) {
    return NextResponse.json(
      { error: 'rate_limited', error_description: 'Too many client registrations. Try again later.' },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '3600' } }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_client_metadata', error_description: 'A valid JSON registration request is required.' }, { status: 400 });
  }

  const redirectUris = body.redirect_uris;
  if (!Array.isArray(redirectUris) || redirectUris.length < 1 || redirectUris.length > 10
    || redirectUris.some((uri) => typeof uri !== 'string' || !isValidRedirectUri(uri))) {
    return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'Provide between 1 and 10 valid HTTPS or loopback redirect URIs.' }, { status: 400 });
  }
  const normalizedUris = [...new Set((redirectUris as string[]).map((uri) => uri.trim()))];
  if (normalizedUris.length !== redirectUris.length) {
    return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'Duplicate redirect URIs are not allowed.' }, { status: 400 });
  }

  const grantTypes = body.grant_types === undefined ? ['authorization_code', 'refresh_token'] : body.grant_types;
  const responseTypes = body.response_types === undefined ? ['code'] : body.response_types;
  if (!Array.isArray(grantTypes) || !grantTypes.includes('authorization_code')
    || grantTypes.some((grant) => grant !== 'authorization_code' && grant !== 'refresh_token')
    || new Set(grantTypes).size !== grantTypes.length
    || !Array.isArray(responseTypes) || responseTypes.length !== 1 || responseTypes[0] !== 'code') {
    return NextResponse.json({ error: 'invalid_client_metadata', error_description: 'Supported grants are authorization_code and optional refresh_token; response type must be code.' }, { status: 400 });
  }
  if (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== 'none') {
    return NextResponse.json({ error: 'invalid_client_metadata', error_description: 'Public clients must use token_endpoint_auth_method=none.' }, { status: 400 });
  }

  const requestedScopes = typeof body.scope === 'string'
    ? [...new Set(body.scope.split(/\s+/).filter(Boolean))]
    : ['coolify:read', 'mcp:execute', 'offline_access'];
  if (!requestedScopes.length || requestedScopes.some((scope) => !allowedScopes.has(scope))) {
    return NextResponse.json({ error: 'invalid_scope', error_description: 'One or more requested scopes are not supported.' }, { status: 400 });
  }

  const requestedName = typeof body.client_name === 'string' ? body.client_name.trim() : '';
  const name = (requestedName || 'MCP Client').slice(0, 80);
  const clientId = randomClientId();
  const isQuarantined = oauthStore.shouldQuarantineDynamicClients();
  const client: OAuthClient = {
    id: 'client_' + crypto.randomBytes(12).toString('hex'),
    clientId,
    clientSecret: '',
    name,
    description: 'Dynamically registered public OAuth client using Authorization Code with PKCE.',
    redirectUris: normalizedUris,
    grants: grantTypes as ('authorization_code' | 'refresh_token')[],
    scopes: requestedScopes,
    isTrusted: false,
    status: isQuarantined ? 'quarantined' : 'active',
    readOnlyMode: false,
    allowedTools: [],
    createdAt: new Date().toISOString(),
  };

  oauthStore.addClient(client);
  oauthStore.addAuditLog({
    id: 'log_' + crypto.randomBytes(8).toString('hex'),
    timestamp: new Date().toISOString(),
    clientName: client.name,
    action: isQuarantined ? 'Dynamic Client Quarantined' : 'Dynamic Client Registered',
    endpoint: '/api/oauth/register',
    status: isQuarantined ? 'unauthorized' : 'success',
    details: isQuarantined
      ? `Registered public PKCE client ${client.clientId} in quarantine awaiting admin approval (scopes: ${client.scopes.join(' ')}).`
      : `Registered public PKCE client ${client.clientId} with scopes: ${client.scopes.join(' ')}.`,
  });
  return NextResponse.json({
    client_id: client.clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: client.name,
    redirect_uris: client.redirectUris,
    grant_types: client.grants,
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: client.scopes.join(' '),
    client_status: client.status,
  }, {
    status: 201,
    headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
  });
}
