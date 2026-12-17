import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken, resolveUpstreamEndpoints } from '@/lib/gateway-utils';

async function handleProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    return NextResponse.json(
      {
        error: 'gateway_not_configured',
        error_description:
          'Configure a Coolify API URL or MCP Server URL and API token before using the OAuth2 gateway.',
      },
      { status: 503 }
    );
  }

  const accessToken = extractBearerToken(req.headers.get('authorization'));
  if (!accessToken) {
    return NextResponse.json(
      {
        error: 'oauth2_required',
        error_description:
          'This gateway enforces OAuth2-only authentication. Supply a valid OAuth2 Bearer token.',
      },
      {
        status: 401,
        headers: {
          'WWW-Authenticate': 'Bearer realm="Coolify OAuth2 Gateway", error="invalid_token"',
        },
      }
    );
  }

  const tokenRecord = oauthStore.verifyStatelessAccessToken(accessToken);
  if (!tokenRecord) {
    return NextResponse.json(
      {
        error: 'invalid_token',
        error_description: 'Invalid or revoked OAuth2 access token.',
      },
      {
        status: 401,
        headers: {
          'WWW-Authenticate': 'Bearer realm="Coolify OAuth2 Gateway", error="invalid_token"',
        },
      }
    );
  }

  const isReadMethod = req.method === 'GET' || req.method === 'HEAD';
  const requiredScope = isReadMethod ? 'coolify:read' : 'coolify:write';
  if (
    !tokenRecord.scopes.includes(requiredScope) &&
    !(req.method === 'POST' && tokenRecord.scopes.includes('coolify:deploy'))
  ) {
    return NextResponse.json(
      {
        error: 'insufficient_scope',
        error_description: `Missing required OAuth2 scope: ${requiredScope}`,
      },
      { status: 403 }
    );
  }

  const { path } = await context.params;
  const subPath = path.map(encodeURIComponent).join('/');
  const search = req.nextUrl.search || '';
  const { apiBaseUrl } = resolveUpstreamEndpoints(upstream.targetUrl, upstream.targetType);
  const targetEndpoint = `${apiBaseUrl}/${subPath}${search}`;

  try {
    const bodyText = isReadMethod ? undefined : await req.text();
    const upstreamRes = await fetch(targetEndpoint, {
      method: req.method,
      headers: {
        Accept: 'application/json',
        'Content-Type': req.headers.get('content-type') || 'application/json',
        Authorization: `Bearer ${upstream.apiToken}`,
      },
      body: bodyText && bodyText.length > 0 ? bodyText : undefined,
      signal: AbortSignal.timeout(8000),
    });

    const responseText = await upstreamRes.text();
    try {
      const json = JSON.parse(responseText);
      return NextResponse.json(json, { status: upstreamRes.status });
    } catch {
      return new NextResponse(responseText, {
        status: upstreamRes.status,
        headers: {
          'Content-Type': upstreamRes.headers.get('content-type') || 'text/plain',
        },
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Upstream connection failed';
    return NextResponse.json(
      {
        error: 'bad_gateway',
        error_description: `OAuth2 token verified for ${tokenRecord.clientName}, but upstream Coolify endpoint (${targetEndpoint}) failed: ${message}`,
      },
      { status: 502 }
    );
  }
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
