import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken, resolveUpstreamEndpoints } from '@/lib/gateway-utils';

export async function proxyCoolifyRestRequest(
  req: NextRequest,
  pathSegments: string[],
  mode: 'api_root' | 'gateway_alias'
) {
  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    return NextResponse.json(
      {
        error: 'gateway_not_configured',
        error_description:
          'Configure your Coolify URL and API token before using the OAuth2 gateway.',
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

  const subPath = pathSegments.map(encodeURIComponent).join('/');
  const search = req.nextUrl.search || '';
  const endpoints = resolveUpstreamEndpoints(upstream.targetUrl, upstream.targetType);

  let targetBase: string;
  if (mode === 'api_root') {
    targetBase = endpoints.apiRootUrl;
  } else {
    targetBase = /^v\d+\//i.test(subPath) ? endpoints.apiRootUrl : endpoints.apiBaseUrl;
  }

  const targetEndpoint = subPath ? `${targetBase}/${subPath}${search}` : `${targetBase}${search}`;

  try {
    const bodyText = isReadMethod ? undefined : await req.text();
    const upstreamRes = await fetch(targetEndpoint, {
      method: req.method,
      headers: {
        Accept: req.headers.get('accept') || 'application/json',
        'Content-Type': req.headers.get('content-type') || 'application/json',
        Authorization: `Bearer ${upstream.apiToken}`,
      },
      body: bodyText && bodyText.length > 0 ? bodyText : undefined,
      signal: AbortSignal.timeout(10000),
    });

    if (upstreamRes.status === 204 || req.method === 'HEAD') {
      return new NextResponse(null, { status: upstreamRes.status });
    }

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
        error_description: `OAuth2 token verified for ${tokenRecord.clientName}, but upstream Coolify API (${targetEndpoint}) failed: ${message}`,
      },
      { status: 502 }
    );
  }
}
