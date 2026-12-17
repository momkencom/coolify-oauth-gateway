import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { verifyPkceChallenge } from '@/lib/oauth-crypto';

export async function POST(req: NextRequest) {
  if (!oauthStore.isGatewayConfigured()) {
    return NextResponse.json(
      {
        error: 'gateway_not_configured',
        error_description: 'Coolify upstream URL and API token are not configured.',
      },
      { status: 503 }
    );
  }

  let clientId: string | null = null;
  let clientSecret: string | null = null;
  let code: string | null = null;
  let grantType: string | null = null;
  let refreshToken: string | null = null;
  let codeVerifier: string | null = null;
  let redirectUri: string | null = null;

  const contentType = req.headers.get('content-type') || '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const formData = await req.formData();
    clientId = formData.get('client_id') as string;
    clientSecret = formData.get('client_secret') as string;
    code = formData.get('code') as string;
    grantType = formData.get('grant_type') as string;
    refreshToken = formData.get('refresh_token') as string;
    codeVerifier = formData.get('code_verifier') as string;
    redirectUri = formData.get('redirect_uri') as string;
  } else {
    try {
      const body = await req.json();
      clientId = body.client_id ?? null;
      clientSecret = body.client_secret ?? null;
      code = body.code ?? null;
      grantType = body.grant_type ?? null;
      refreshToken = body.refresh_token ?? null;
      codeVerifier = body.code_verifier ?? null;
      redirectUri = body.redirect_uri ?? null;
    } catch {
      // handled below
    }
  }

  // Also support HTTP Basic Auth for client_id:client_secret (used by ChatGPT & standard OAuth2 clients)
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Basic ')) {
    try {
      const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
      const colonIdx = decoded.indexOf(':');
      if (colonIdx !== -1) {
        clientId = clientId || decodeURIComponent(decoded.slice(0, colonIdx));
        clientSecret = clientSecret || decodeURIComponent(decoded.slice(colonIdx + 1));
      }
    } catch {
      // ignore malformed Basic header
    }
  }

  if (!grantType) {
    return NextResponse.json(
      { error: 'invalid_request', error_description: 'Missing grant_type' },
      { status: 400 }
    );
  }

  const registeredClient = clientId ? oauthStore.getClientByClientId(clientId) : undefined;
  const resolvedClientName = registeredClient?.name || clientId || 'OAuth2 Client';

  // If the client is registered with a secret and no PKCE verifier was used, verify client_secret
  if (registeredClient && registeredClient.clientSecret && clientSecret && registeredClient.clientSecret !== clientSecret) {
    return NextResponse.json(
      { error: 'invalid_client', error_description: 'Client authentication failed' },
      { status: 401 }
    );
  }

  if (grantType === 'authorization_code') {
    if (!code) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'Missing authorization code' },
        { status: 400 }
      );
    }

    const authCodeObj = oauthStore.consumeStatelessAuthCode(code);
    if (!authCodeObj || (clientId && authCodeObj.clientId !== clientId)) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'Invalid or expired authorization code' },
        { status: 400 }
      );
    }

    if (redirectUri && authCodeObj.redirectUri !== redirectUri) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'redirect_uri mismatch' },
        { status: 400 }
      );
    }

    if (authCodeObj.codeChallenge) {
      if (
        !codeVerifier ||
        !verifyPkceChallenge(
          codeVerifier,
          authCodeObj.codeChallenge,
          authCodeObj.codeChallengeMethod || 'S256'
        )
      ) {
        return NextResponse.json(
          { error: 'invalid_grant', error_description: 'PKCE code_verifier verification failed' },
          { status: 400 }
        );
      }
    } else if (registeredClient && clientSecret !== registeredClient.clientSecret) {
      return NextResponse.json(
        { error: 'invalid_client', error_description: 'Valid client_secret or PKCE code_verifier required' },
        { status: 401 }
      );
    }

    const tokenRecord = oauthStore.issueStatelessTokenPair(
      authCodeObj.clientId,
      resolvedClientName,
      authCodeObj.scopes
    );

    return NextResponse.json({
      access_token: tokenRecord.accessToken,
      token_type: 'Bearer',
      expires_in: 2592000,
      refresh_token: tokenRecord.refreshToken,
      scope: authCodeObj.scopes.join(' '),
    });
  }

  if (grantType === 'refresh_token') {
    if (!refreshToken) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'Missing refresh_token' },
        { status: 400 }
      );
    }

    const verifiedRefresh = oauthStore.verifyStatelessRefreshToken(refreshToken);
    if (!verifiedRefresh || (clientId && verifiedRefresh.clientId !== clientId)) {
      return NextResponse.json(
        { error: 'invalid_grant', error_description: 'Invalid or expired refresh_token' },
        { status: 400 }
      );
    }

    const tokenRecord = oauthStore.issueStatelessTokenPair(
      verifiedRefresh.clientId,
      verifiedRefresh.clientName,
      verifiedRefresh.scopes
    );

    return NextResponse.json({
      access_token: tokenRecord.accessToken,
      token_type: 'Bearer',
      expires_in: 2592000,
      refresh_token: tokenRecord.refreshToken,
      scope: verifiedRefresh.scopes.join(' '),
    });
  }

  return NextResponse.json({ error: 'unsupported_grant_type' }, { status: 400 });
}
