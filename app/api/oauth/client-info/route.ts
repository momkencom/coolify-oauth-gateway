import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';

export async function GET(req: NextRequest) {
  const clientId = req.nextUrl.searchParams.get('client_id')?.trim() || '';
  const redirectUri = req.nextUrl.searchParams.get('redirect_uri')?.trim() || '';

  if (!clientId) {
    return NextResponse.json({ found: false, client: null });
  }

  const client = oauthStore.getClientByClientId(clientId);
  if (!client) {
    return NextResponse.json({ found: false, client: null });
  }

  return NextResponse.json({
    found: true,
    client: {
      clientId: client.clientId,
      name: client.name,
      description: client.description,
      isTrusted: client.isTrusted,
      status: client.status ?? 'active',
      redirectUriRegistered: redirectUri ? client.redirectUris.includes(redirectUri) : false,
      scopes: client.scopes,
    },
  });
}
