import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { validateClientInput } from '@/lib/client-utils';
import { extractBearerToken } from '@/lib/gateway-utils';
import { OAuthClient } from '@/types/coolify';

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function GET(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const clients = oauthStore.getClients().map((c) => ({
    ...c,
    activeTokenCount: oauthStore.getActiveTokensCountForClient(c.clientId),
  }));
  return NextResponse.json({ clients });
}

export async function POST(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const name = typeof body.name === 'string' ? body.name : '';
    const description = typeof body.description === 'string' ? body.description : '';
    const redirectUrisText = Array.isArray(body.redirectUris)
      ? body.redirectUris.join('\n')
      : typeof body.redirectUrisText === 'string'
      ? body.redirectUrisText
      : '';
    const scopes = Array.isArray(body.scopes) ? body.scopes : [];
    const grants = Array.isArray(body.grants) && body.grants.length > 0
      ? body.grants
      : ['authorization_code', 'refresh_token'];

    const validation = validateClientInput({
      name,
      description,
      redirectUrisText,
      scopes,
      grants,
    });

    if (!validation.valid) {
      return NextResponse.json(
        { error: 'validation_error', errors: validation.errors },
        { status: 400 }
      );
    }

    const newClient: OAuthClient = {
      id: 'client_' + randomHex(6),
      clientId: 'coolify_ai_' + randomHex(6),
      clientSecret: 'cs_live_' + randomHex(12),
      name: name.trim(),
      description: description.trim() || 'Authorized AI client connecting to Coolify via OAuth2 & MCP.',
      redirectUris: validation.parsedRedirectUris,
      grants,
      scopes,
      isTrusted: Boolean(body.isTrusted),
      createdAt: new Date().toISOString(),
    };

    oauthStore.addClient(newClient);
    oauthStore.addAuditLog({
      id: 'log_' + randomHex(8),
      timestamp: new Date().toISOString(),
      clientName: newClient.name,
      action: 'Client Registered',
      endpoint: '/api/clients',
      status: 'success',
      details: `Registered ${newClient.isTrusted ? 'verified' : 'custom'} client ${newClient.clientId} with scopes ${newClient.scopes.join(' ')}.`,
    });

    return NextResponse.json(
      { client: { ...newClient, activeTokenCount: 0 } },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}
