import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken } from '@/lib/gateway-utils';
import { evaluateClientLifecycle } from '@/lib/security-policy';
import { resolvePublicOrigin, timingSafeStringEqual } from '@/lib/oauth-protocol';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };

export async function POST(req: NextRequest) {
  let token: string | null = null;
  let tokenTypeHint: string | null = null;
  let clientId: string | null = null;
  let clientSecret: string | null = null;

  const contentType = req.headers.get('content-type') || '';
  if (
    contentType.includes('application/x-www-form-urlencoded') ||
    contentType.includes('multipart/form-data')
  ) {
    try {
      const formData = await req.formData();
      const rawToken = formData.get('token');
      const rawHint = formData.get('token_type_hint');
      const rawClientId = formData.get('client_id');
      const rawClientSecret = formData.get('client_secret');
      token = typeof rawToken === 'string' ? rawToken.trim() : null;
      tokenTypeHint = typeof rawHint === 'string' ? rawHint.trim() : null;
      clientId = typeof rawClientId === 'string' ? rawClientId.trim() : null;
      clientSecret = typeof rawClientSecret === 'string' ? rawClientSecret : null;
    } catch {
      return NextResponse.json({ active: false }, { status: 400, headers: NO_STORE_HEADERS });
    }
  } else {
    try {
      const body = (await req.json()) as Record<string, unknown>;
      token = typeof body.token === 'string' ? body.token.trim() : null;
      tokenTypeHint =
        typeof body.token_type_hint === 'string' ? body.token_type_hint.trim() : null;
      clientId = typeof body.client_id === 'string' ? body.client_id.trim() : null;
      clientSecret =
        typeof body.client_secret === 'string' ? body.client_secret : null;
    } catch {
      return NextResponse.json({ active: false }, { status: 400, headers: NO_STORE_HEADERS });
    }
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
      return NextResponse.json(
        { error: 'invalid_client', error_description: 'Malformed client authentication.' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
  }

  const adminToken = extractBearerToken(authHeader);
  const isAdminCaller = Boolean(adminToken && oauthStore.verifyAdminSessionToken(adminToken));

  const callerClient = clientId ? oauthStore.getClientByClientId(clientId) : undefined;
  const isConfidentialCallerAuthorized = Boolean(
    callerClient &&
      callerClient.clientSecret &&
      clientSecret &&
      timingSafeStringEqual(clientSecret, callerClient.clientSecret) &&
      evaluateClientLifecycle(callerClient).allowed
  );
  const isPublicCallerCandidate = Boolean(
    callerClient &&
      !callerClient.clientSecret &&
      evaluateClientLifecycle(callerClient).allowed
  );

  if (!isAdminCaller && !isConfidentialCallerAuthorized && !isPublicCallerCandidate) {
    return NextResponse.json(
      {
        error: 'invalid_client',
        error_description:
          'Introspection requires an authenticated admin session, valid confidential client credentials, or a registered public client_id.',
      },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (!token) {
    return NextResponse.json({ active: false }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const verified =
    tokenTypeHint === 'refresh_token'
      ? oauthStore.verifyStatelessRefreshToken(token) ||
        oauthStore.verifyStatelessAccessToken(token)
      : oauthStore.verifyStatelessAccessToken(token) ||
        oauthStore.verifyStatelessRefreshToken(token);

  if (!verified) {
    return NextResponse.json({ active: false }, { headers: NO_STORE_HEADERS });
  }

  // Public clients may only introspect tokens issued to their own client_id.
  if (!isAdminCaller && !isConfidentialCallerAuthorized && verified.clientId !== clientId) {
    return NextResponse.json({ active: false }, { headers: NO_STORE_HEADERS });
  }

  const tokenClient = oauthStore.getClientByClientId(verified.clientId);
  if (!evaluateClientLifecycle(tokenClient).allowed) {
    return NextResponse.json({ active: false }, { headers: NO_STORE_HEADERS });
  }

  const iss = resolvePublicOrigin(req.nextUrl.origin, process.env.APP_URL);
  return NextResponse.json(
    {
      active: true,
      token_type: verified.typ === 'refresh' ? 'refresh_token' : 'Bearer',
      client_id: verified.clientId,
      sub: verified.clientId,
      username: verified.clientName,
      scope: verified.scopes.join(' '),
      aud: verified.aud,
      iss,
      iat: Math.floor(verified.iat / 1000),
      exp: Math.floor(verified.exp / 1000),
      jti: verified.jti,
    },
    { headers: NO_STORE_HEADERS }
  );
}
