import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { parseMcpResponseBody } from '@/lib/mcp-server';
import { extractBearerToken, resolveUpstreamEndpoints } from '@/lib/gateway-utils';
import { getCanonicalMcpResource, hasMcpAudience } from '@/lib/oauth-crypto';

function unauthorizedMcpResponse(req: NextRequest, message: string) {
  const resource = getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL);
  const metadataUrl = new URL('/.well-known/oauth-protected-resource/mcp', new URL(resource).origin);
  return NextResponse.json(
    {
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message,
      },
      id: null,
    },
    {
      status: 401,
      headers: {
        'WWW-Authenticate': `Bearer realm="Coolify OAuth2 Gateway", resource_metadata="${metadataUrl.toString()}", error="invalid_token"`,
      },
    }
  );
}

export async function POST(req: NextRequest) {
  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32002,
          message: 'Gateway not configured. Provide your Coolify URL and API token first.',
        },
        id: null,
      },
      { status: 503 }
    );
  }

  const accessToken = extractBearerToken(req.headers.get('authorization'));
  if (!accessToken) {
    return unauthorizedMcpResponse(req, 'OAuth2 Bearer token required. This gateway only permits OAuth2-authenticated clients.'
    );
  }

  const tokenRecord = oauthStore.verifyStatelessAccessToken(accessToken);
  if (!tokenRecord) {
    return unauthorizedMcpResponse(req, 'Unauthorized: Invalid, expired, or non-OAuth2 token. Obtain an access token via /api/oauth/authorize and /api/oauth/token.'
    );
  }

  const expectedResource = getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL);
  if (!hasMcpAudience(tokenRecord.aud, expectedResource)) {
    return unauthorizedMcpResponse(req, 'Access token audience does not match this MCP resource server.');
  }

  if (!tokenRecord.scopes.includes('mcp:execute') && !tokenRecord.scopes.includes('coolify:read')) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32003,
          message: 'Insufficient OAuth2 scope. Grant mcp:execute or coolify:read.',
        },
        id: null,
      },
      { status: 403 }
    );
  }

  const endpoints = resolveUpstreamEndpoints(upstream.targetUrl, upstream.targetType);

  let rawBody = '';
  let parsedBody: Record<string, unknown> | null = null;
  try {
    rawBody = await req.text();
    if (rawBody.trim()) {
      parsedBody = JSON.parse(rawBody) as Record<string, unknown>;
    }
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Invalid JSON';
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: { code: -32700, message: `Parse error: ${message}` },
        id: null,
      },
      { status: 400 }
    );
  }

  const jsonrpc = typeof parsedBody?.jsonrpc === 'string' ? parsedBody.jsonrpc : '2.0';
  const hasId = Boolean(
    parsedBody &&
      Object.prototype.hasOwnProperty.call(parsedBody, 'id') &&
      parsedBody.id !== undefined
  );
  const id = hasId ? parsedBody?.id : null;

  try {
    const incomingSessionId = req.headers.get('mcp-session-id');
    const incomingProtocolVersion = req.headers.get('mcp-protocol-version');
    const upstreamHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: req.headers.get('accept') || 'application/json, text/event-stream',
      Authorization: `Bearer ${upstream.apiToken}`,
    };
    if (incomingSessionId) {
      upstreamHeaders['Mcp-Session-Id'] = incomingSessionId;
    }
    if (incomingProtocolVersion) {
      upstreamHeaders['Mcp-Protocol-Version'] = incomingProtocolVersion;
    }

    const upstreamRes = await fetch(endpoints.mcpUrl, {
      method: 'POST',
      headers: upstreamHeaders,
      body: rawBody,
      signal: AbortSignal.timeout(15000),
    });

    const upstreamSessionId = upstreamRes.headers.get('mcp-session-id');
    const responseHeaders: Record<string, string> = {};
    if (upstreamSessionId) {
      responseHeaders['Mcp-Session-Id'] = upstreamSessionId;
    }

    const text = await upstreamRes.text();
    if (upstreamRes.status === 202 || upstreamRes.status === 204 || !text.trim()) {
      return new NextResponse(null, {
        status: upstreamRes.status,
        headers: responseHeaders,
      });
    }

    const parsed = parseMcpResponseBody(text);
    if (parsed) {
      return NextResponse.json(parsed, {
        status: upstreamRes.status,
        headers: responseHeaders,
      });
    }

    return new NextResponse(text, {
      status: upstreamRes.status,
      headers: {
        ...responseHeaders,
        'Content-Type': upstreamRes.headers.get('content-type') || 'text/plain',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Upstream MCP server unreachable';
    return NextResponse.json(
      {
        jsonrpc,
        error: {
          code: -32004,
          message: `OAuth2 verified for ${tokenRecord.clientName}, but upstream MCP endpoint (${endpoints.mcpUrl}) did not respond: ${message}`,
        },
        id,
      },
      { status: 502 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    return NextResponse.json({ error: 'gateway_not_configured' }, { status: 503 });
  }

  const accessToken = extractBearerToken(req.headers.get('authorization'));
  const tokenRecord = accessToken ? oauthStore.verifyStatelessAccessToken(accessToken) : null;
  if (!tokenRecord) return unauthorizedMcpResponse(req, 'OAuth2 Bearer token required.');

  const expectedResource = getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL);
  if (!hasMcpAudience(tokenRecord.aud, expectedResource)) {
    return unauthorizedMcpResponse(req, 'Access token audience does not match this MCP resource server.');
  }

  const endpoints = resolveUpstreamEndpoints(upstream.targetUrl, upstream.targetType);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${upstream.apiToken}`,
  };
  const sessionId = req.headers.get('mcp-session-id');
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }

  try {
    const upstreamRes = await fetch(endpoints.mcpUrl, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(10000),
    });
    const text = await upstreamRes.text();
    return new NextResponse(text || null, { status: upstreamRes.status });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: 'bad_gateway', error_description: err instanceof Error ? err.message : 'Upstream MCP error' },
      { status: 502 }
    );
  }
}

export async function GET() {
  const config = oauthStore.getUpstreamConfigPublic();
  const endpoints = resolveUpstreamEndpoints(config.targetUrl, config.targetType);
  return NextResponse.json({
    name: 'Coolify OAuth2-Only Gateway (Real /api + Real /mcp Proxy)',
    configured: config.configured,
    oauth2Only: true,
    upstreamUrl: config.targetUrl,
    apiProxy: {
      gatewayPath: '/api/v1/{path}',
      gatewayAlias: '/api/gateway/{path}',
      upstreamBase: endpoints.apiRootUrl || null,
    },
    mcpProxy: {
      gatewayPath: '/mcp',
      gatewayAlias: '/api/mcp',
      upstreamMcp: endpoints.mcpUrl || null,
    },
    endpoints: {
      mcp: '/mcp',
      mcpAlias: '/api/mcp',
      restApi: '/api/v1/{path}',
      restGatewayAlias: '/api/gateway/{path}',
      oauthAuthorize: '/oauth/authorize',
      oauthToken: '/api/oauth/token',
      oauthIntrospect: '/api/oauth/introspect',
      oauthRevoke: '/api/oauth/revoke',
    },
  });
}
