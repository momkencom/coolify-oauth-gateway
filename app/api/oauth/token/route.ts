import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';

export async function POST(req: NextRequest) {
  let clientId: string | null = null;
  let clientSecret: string | null = null;
  let code: string | null = null;
  let grantType: string | null = null;
  let refreshToken: string | null = null;

  const contentType = req.headers.get('content-type') || '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const formData = await req.formData();
    clientId = formData.get('client_id') as string;
    clientSecret = formData.get('client_secret') as string;
    code = formData.get('code') as string;
    grantType = formData.get('grant_type') as string;
    refreshToken = formData.get('refresh_token') as string;
  } else {
    try {
      const body = await req.json();
      clientId = body.client_id;
      clientSecret = body.client_secret;
      code = body.code;
      grantType = body.grant_type;
      refreshToken = body.refresh_token;
    } catch (e) {
      // fallback
    }
  }

  if (!grantType) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'Missing grant_type' }, { status: 400 });
  }

  const client = oauthStore.getClientByClientId(clientId || '');
  if (!client) {
    return NextResponse.json({ error: 'invalid_client', error_description: 'Client authentication failed' }, { status: 401 });
  }

  if (grantType === 'authorization_code') {
    if (!code) {
      return NextResponse.json({ error: 'invalid_grant', error_description: 'Missing authorization code' }, { status: 400 });
    }

    const authCodeObj = oauthStore.consumeAuthCode(code);
    if (!authCodeObj || authCodeObj.clientId !== client.clientId) {
      return NextResponse.json({ error: 'invalid_grant', error_description: 'Invalid or expired authorization code' }, { status: 400 });
    }

    const accessToken = 'at_live_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
    const refreshTokenNew = 'rt_live_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);

    const tokenRecord = {
      id: 'token_' + Math.random().toString(36).substr(2, 9),
      clientId: client.clientId,
      clientName: client.name,
      accessToken,
      refreshToken: refreshTokenNew,
      scopes: authCodeObj.scopes,
      expiresAt: new Date(Date.now() + 86400000 * 30).toISOString(),
      createdAt: new Date().toISOString(),
    };

    oauthStore.addToken(tokenRecord);

    return NextResponse.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 2592000,
      refresh_token: refreshTokenNew,
      scope: authCodeObj.scopes.join(' ')
    });
  }

  if (grantType === 'refresh_token') {
    if (!refreshToken) {
      return NextResponse.json({ error: 'invalid_grant', error_description: 'Missing refresh_token' }, { status: 400 });
    }

    const accessToken = 'at_live_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
    const tokenRecord = {
      id: 'token_' + Math.random().toString(36).substr(2, 9),
      clientId: client.clientId,
      clientName: client.name,
      accessToken,
      refreshToken,
      scopes: client.scopes,
      expiresAt: new Date(Date.now() + 86400000 * 30).toISOString(),
      createdAt: new Date().toISOString(),
    };

    oauthStore.addToken(tokenRecord);

    return NextResponse.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 2592000,
      refresh_token: refreshToken,
      scope: client.scopes.join(' ')
    });
  }

  return NextResponse.json({ error: 'unsupported_grant_type' }, { status: 400 });
}
