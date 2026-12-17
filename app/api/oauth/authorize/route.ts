import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const responseType = searchParams.get('response_type');
  const clientId = searchParams.get('client_id');
  const redirectUri = searchParams.get('redirect_uri');
  const scope = searchParams.get('scope') || 'coolify:read';
  const state = searchParams.get('state') || '';
  const codeChallenge = searchParams.get('code_challenge');
  const codeChallengeMethod = searchParams.get('code_challenge_method');

  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: 'invalid_request', error_description: 'Missing client_id or redirect_uri' }, { status: 400 });
  }

  const client = oauthStore.getClientByClientId(clientId);
  if (!client) {
    return NextResponse.json({ error: 'invalid_client', error_description: 'Unknown client_id' }, { status: 400 });
  }

  // Generate auth code
  const code = 'ac_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
  const scopesArray = scope.split(' ');

  oauthStore.createAuthCode({
    code,
    clientId,
    redirectUri,
    scopes: scopesArray,
    codeChallenge: codeChallenge || undefined,
    codeChallengeMethod: codeChallengeMethod || undefined,
    expiresAt: new Date(Date.now() + 600000).toISOString(), // 10 mins
  });

  oauthStore.addAuditLog({
    id: 'log_' + Math.random().toString(36).substr(2, 9),
    timestamp: new Date().toISOString(),
    clientName: client.name,
    action: 'Authorization Code Granted',
    endpoint: '/api/oauth/authorize',
    status: 'success',
    details: `Issued auth code for scopes: ${scope}`
  });

  // Redirect back to client with code and state
  const redirectUrl = new URL(redirectUri);
  redirectUrl.searchParams.set('code', code);
  if (state) redirectUrl.searchParams.set('state', state);

  return NextResponse.redirect(redirectUrl.toString());
}

export async function POST(req: NextRequest) {
  // Support JSON payload for simulated OAuth requests
  try {
    const body = await req.json();
    const { clientId, redirectUri, scope = 'coolify:read' } = body;
    const client = oauthStore.getClientByClientId(clientId);
    if (!client) {
      return NextResponse.json({ error: 'invalid_client' }, { status: 400 });
    }

    const code = 'ac_' + Math.random().toString(36).substring(2, 15);
    oauthStore.createAuthCode({
      code,
      clientId,
      redirectUri: redirectUri || client.redirectUris[0],
      scopes: scope.split(' '),
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    });

    return NextResponse.json({ success: true, code, redirectUri: redirectUri || client.redirectUris[0] });
  } catch (e) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
}
