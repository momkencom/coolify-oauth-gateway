import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken } from '@/lib/gateway-utils';

export async function POST(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const tokenId = typeof body.tokenId === 'string' ? body.tokenId.trim() : '';
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';

    if (tokenId) {
      const revoked = oauthStore.revokeTokenById(tokenId);
      if (!revoked) {
        return NextResponse.json(
          { error: 'not_found', error_description: 'Active token session not found.' },
          { status: 404 }
        );
      }
      return NextResponse.json({
        success: true,
        revokedCount: 1,
        activeTokens: oauthStore.getActiveTokens(clientId || undefined),
      });
    }

    if (clientId) {
      const revokedCount = oauthStore.revokeAllTokensForClient(clientId);
      return NextResponse.json({
        success: true,
        revokedCount,
        activeTokens: oauthStore.getActiveTokens(clientId),
      });
    }

    return NextResponse.json(
      { error: 'invalid_request', error_description: 'Provide tokenId or clientId to revoke.' },
      { status: 400 }
    );
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}
