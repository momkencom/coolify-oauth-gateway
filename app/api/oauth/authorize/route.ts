import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { isValidRedirectUri } from '@/lib/client-utils';
import { extractBearerToken } from '@/lib/gateway-utils';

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

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const clientId = searchParams.get('client_id');
  const redirectUri = searchParams.get('redirect_uri');
  const responseType = searchParams.get('response_type') || 'code';

  if (!oauthStore.isGatewayConfigured()) {
    return NextResponse.json(
      {
        error: 'gateway_not_configured',
        error_description: 'Coolify upstream URL and API token must be configured before authorizing OAuth2 clients.',
      },
      { status: 503 }
    );
  }

  if (responseType !== 'code' || !clientId || !redirectUri || !isValidRedirectUri(redirectUri)) {
    return NextResponse.json(
      { error: 'invalid_request', error_description: 'Invalid response_type, client_id, or redirect_uri.' },
      { status: 400 }
    );
  }

  const knownClient = oauthStore.getClientByClientId(clientId);
  if (knownClient && !knownClient.redirectUris.includes(redirectUri)) {
    return NextResponse.json(
      { error: 'invalid_request', error_description: 'redirect_uri is not registered for this client_id.' },
      { status: 400 }
    );
  }

  // Use the configured public URL, not the internal host/port supplied by the reverse proxy.
  const consentUrl = new URL('/oauth/authorize', getPublicOrigin(req));
  searchParams.forEach((value, key) => {
    consentUrl.searchParams.set(key, value);
  });

  return NextResponse.redirect(consentUrl.toString());
}

export async function POST(req: NextRequest) {
  if (!oauthStore.isGatewayConfigured()) {
    return NextResponse.json(
      {
        error: 'gateway_not_configured',
        error_description: 'Coolify upstream URL and API token must be configured first.',
      },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
    const redirectUri = typeof body.redirectUri === 'string' ? body.redirectUri.trim() : '';
    const scope = typeof body.scope === 'string' ? body.scope.trim() : 'coolify:read mcp:execute';
    const state = typeof body.state === 'string' ? body.state : '';
    const codeChallenge = typeof body.codeChallenge === 'string' ? body.codeChallenge : undefined;
    const codeChallengeMethod = typeof body.codeChallengeMethod === 'string' ? body.codeChallengeMethod : undefined;
    const approvalKey = typeof body.approvalKey === 'string' ? body.approvalKey.trim() : '';

    if (!clientId || !redirectUri || !isValidRedirectUri(redirectUri)) {
      return NextResponse.json(
        { error: 'invalid_request', error_description: 'Valid clientId and redirectUri are required.' },
        { status: 400 }
      );
    }

    const knownClient = oauthStore.getClientByClientId(clientId);
    if (knownClient && !knownClient.redirectUris.includes(redirectUri)) {
      return NextResponse.json(
        { error: 'invalid_request', error_description: 'Redirect URI mismatch for registered client.' },
        { status: 400 }
      );
    }

    // Require either valid Admin Session Bearer OR valid 8-digit Approval Access Key
    const adminToken = extractBearerToken(req.headers.get('authorization'));
    const hasAdminSession = oauthStore.verifyAdminSessionToken(adminToken);
    const hasValidApprovalKey = approvalKey ? oauthStore.verifyApprovalKey(approvalKey) : false;

    if (!hasAdminSession && !hasValidApprovalKey) {
      return NextResponse.json(
        {
          error: 'access_denied',
          error_description: 'Invalid 8-digit approval access key.',
        },
        { status: 401 }
      );
    }

    const scopesArray = scope.split(/\\s+/).filter(Boolean);
    const code = oauthStore.issueStatelessAuthCode({
      clientId,
      redirectUri,
      scopes: scopesArray.length > 0 ? scopesArray : ['coolify:read', 'mcp:execute'],
      codeChallenge,
      codeChallengeMethod,
    });

    const targetRedirect = new URL(redirectUri);
    targetRedirect.searchParams.set('code', code);
    if (state) targetRedirect.searchParams.set('state', state);

    return NextResponse.json({
      success: true,
      code,
      redirectTo: targetRedirect.toString(),
    });
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
}
