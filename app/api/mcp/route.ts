import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { parseMcpResponseBody } from '@/lib/mcp-server';
import { extractBearerToken, resolveUpstreamEndpoints } from '@/lib/gateway-utils';
import { getCanonicalMcpResource, hasMcpAudience } from '@/lib/oauth-crypto';
import { evaluateMcpScope } from '@/lib/scope-policy';
import { evaluateClientLifecycle, evaluateClientMcpGuardrail } from '@/lib/security-policy';
import { buildRateLimitHeaders, getCorsHeaders } from '@/lib/runtime-guardrails';

function requestCorsHeaders(req: NextRequest): Record<string, string> {
  return getCorsHeaders(
    req.headers.get('origin'),
    oauthStore.getAllowedCorsOrigins(),
    'GET, POST, DELETE, OPTIONS'
  );
}

function recordMcpAudit(
  clientName: string,
  action: string,
  status: 'success' | 'unauthorized' | 'error',
  details: string
) {
  oauthStore.addAuditLog({
    id: 'log_' + crypto.randomBytes(8).toString('hex'),
    timestamp: new Date().toISOString(),
    clientName,
    action,
    endpoint: '/mcp',
    status,
    details,
  });
}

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
        ...requestCorsHeaders(req),
        'WWW-Authenticate': `Bearer realm="Coolify OAuth2 Gateway", resource_metadata="${metadataUrl.toString()}", error="invalid_token"`,
      },
    }
  );
}

export async function OPTIONS(req: NextRequest) {
  const cors = requestCorsHeaders(req);
  if (Object.keys(cors).length === 0) {
    return new NextResponse(null, { status: 204 });
  }
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function POST(req: NextRequest) {
  const corsHeaders = requestCorsHeaders(req);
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
      { status: 503, headers: corsHeaders }
    );
  }

  const accessToken = extractBearerToken(req.headers.get('authorization'));
  if (!accessToken) {
    recordMcpAudit('Unauthenticated', 'MCP Request Blocked', 'unauthorized', 'Missing OAuth2 Bearer token.');
    return unauthorizedMcpResponse(req, 'OAuth2 Bearer token required. This gateway only permits OAuth2-authenticated clients.'
    );
  }

  const tokenRecord = oauthStore.verifyStatelessAccessToken(accessToken);
  if (!tokenRecord) {
    recordMcpAudit('Unknown Client', 'MCP Token Rejected', 'unauthorized', 'Invalid, expired, or revoked access token.');
    return unauthorizedMcpResponse(req, 'Unauthorized: Invalid, expired, or non-OAuth2 token. Obtain an access token via /api/oauth/authorize and /api/oauth/token.'
    );
  }

  const expectedResource = getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL);
  if (!hasMcpAudience(tokenRecord.aud, expectedResource)) {
    recordMcpAudit(tokenRecord.clientName, 'MCP Audience Mismatch', 'unauthorized', 'Access token audience does not match canonical /mcp resource.');
    return unauthorizedMcpResponse(req, 'Access token audience does not match this MCP resource server.');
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
      { status: 400, headers: corsHeaders }
    );
  }

  const rpcMethod = typeof parsedBody?.method === 'string' ? parsedBody.method : undefined;
  const rpcParams =
    parsedBody?.params && typeof parsedBody.params === 'object' && !Array.isArray(parsedBody.params)
      ? (parsedBody.params as Record<string, unknown>)
      : undefined;
  const toolName = rpcMethod === 'tools/call' && typeof rpcParams?.name === 'string' ? rpcParams.name : undefined;

  const clientRecord = oauthStore.getClientByClientId(tokenRecord.clientId);
  const rateLimit = oauthStore.checkClientRateLimit(
    tokenRecord.clientId,
    clientRecord?.rateLimitPerMinute
  );
  const rateHeaders = buildRateLimitHeaders(rateLimit);
  if (!rateLimit.allowed) {
    recordMcpAudit(
      tokenRecord.clientName,
      'MCP Rate Limit Exceeded',
      'unauthorized',
      `Exceeded ${rateLimit.limit} req/min limit for ${tokenRecord.clientId} (retry after ${rateLimit.resetSeconds}s).`
    );
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32005,
          message: `Rate limit exceeded (${rateLimit.limit} requests/min). Retry after ${rateLimit.resetSeconds}s.`,
        },
        id: parsedBody?.id ?? null,
      },
      {
        status: 429,
        headers: { ...corsHeaders, ...rateHeaders },
      }
    );
  }

  const guardrailDecision = evaluateClientMcpGuardrail(clientRecord, rpcMethod, toolName);
  if (!guardrailDecision.allowed) {
    const actionLabel = toolName ? `MCP ${rpcMethod} (${toolName})` : `MCP ${rpcMethod || 'request'}`;
    recordMcpAudit(
      tokenRecord.clientName,
      `${actionLabel} Guardrail Blocked`,
      'unauthorized',
      guardrailDecision.reason || 'Blocked by client guardrail policy.'
    );
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32003,
          message: guardrailDecision.reason || 'Blocked by client guardrail policy.',
        },
        id: parsedBody?.id ?? null,
      },
      { status: 403, headers: { ...corsHeaders, ...rateHeaders } }
    );
  }

  const scopeDecision = evaluateMcpScope(rpcMethod, toolName, tokenRecord.scopes);
  if (!scopeDecision.allowed) {
    const actionLabel = toolName ? `MCP ${rpcMethod} (${toolName})` : `MCP ${rpcMethod || 'request'}`;
    recordMcpAudit(
      tokenRecord.clientName,
      `${actionLabel} Denied`,
      'unauthorized',
      `${scopeDecision.reason} (granted: ${tokenRecord.scopes.join(' ') || 'none'}).`
    );
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32003,
          message: `Insufficient OAuth2 scope. ${scopeDecision.reason}.`,
        },
        id: parsedBody?.id ?? null,
      },
      {
        status: 403,
        headers: {
          ...corsHeaders,
          ...rateHeaders,
          'WWW-Authenticate': `Bearer realm="Coolify OAuth2 Gateway", error="insufficient_scope", scope="${scopeDecision.requiredScopes.join(' ')}"`,
        },
      }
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
    const responseHeaders: Record<string, string> = { ...corsHeaders, ...rateHeaders };
    if (upstreamSessionId) {
      responseHeaders['Mcp-Session-Id'] = upstreamSessionId;
    }

    const actionLabel = toolName ? `MCP ${rpcMethod}: ${toolName}` : `MCP ${rpcMethod || 'JSON-RPC'}`;
    recordMcpAudit(
      tokenRecord.clientName,
      actionLabel,
      upstreamRes.ok ? 'success' : 'error',
      `Forwarded to ${endpoints.mcpUrl} (HTTP ${upstreamRes.status}).`
    );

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
    recordMcpAudit(
      tokenRecord.clientName,
      toolName ? `MCP ${rpcMethod}: ${toolName}` : `MCP ${rpcMethod || 'JSON-RPC'}`,
      'error',
      `Upstream MCP unreachable: ${message}`
    );
    return NextResponse.json(
      {
        jsonrpc,
        error: {
          code: -32004,
          message: `OAuth2 verified for ${tokenRecord.clientName}, but upstream MCP endpoint (${endpoints.mcpUrl}) did not respond: ${message}`,
        },
        id,
      },
      { status: 502, headers: { ...corsHeaders, ...rateHeaders } }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const corsHeaders = requestCorsHeaders(req);
  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    return NextResponse.json({ error: 'gateway_not_configured' }, { status: 503, headers: corsHeaders });
  }

  const accessToken = extractBearerToken(req.headers.get('authorization'));
  const tokenRecord = accessToken ? oauthStore.verifyStatelessAccessToken(accessToken) : null;
  if (!tokenRecord) return unauthorizedMcpResponse(req, 'OAuth2 Bearer token required.');

  const expectedResource = getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL);
  if (!hasMcpAudience(tokenRecord.aud, expectedResource)) {
    return unauthorizedMcpResponse(req, 'Access token audience does not match this MCP resource server.');
  }

  const clientRecord = oauthStore.getClientByClientId(tokenRecord.clientId);
  const lifecycle = evaluateClientLifecycle(clientRecord);
  if (!lifecycle.allowed) {
    return NextResponse.json(
      { error: lifecycle.code || 'access_denied', error_description: lifecycle.reason },
      { status: 403, headers: corsHeaders }
    );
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
    return new NextResponse(text || null, { status: upstreamRes.status, headers: corsHeaders });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: 'bad_gateway', error_description: err instanceof Error ? err.message : 'Upstream MCP error' },
      { status: 502, headers: corsHeaders }
    );
  }
}

export async function GET(req: NextRequest) {
  const corsHeaders = requestCorsHeaders(req);
  const config = oauthStore.getUpstreamConfigPublic();
  const endpoints = resolveUpstreamEndpoints(config.targetUrl, config.targetType);
  return NextResponse.json({
    name: 'Coolify OAuth2-Only Gateway (Real /api + Real /mcp Proxy)',
    configured: config.configured,
    oauth2Only: true,
    upstreamUrl: config.targetUrl,
    apiProxy: {
      gatewayPath: '/api/{path}',
      upstreamBase: endpoints.apiBaseUrl || null,
      upstreamRoot: endpoints.apiRootUrl || null,
    },
    mcpProxy: {
      gatewayPath: '/mcp',
      upstreamMcp: endpoints.mcpUrl || null,
    },
    endpoints: {
      mcp: '/mcp',
      restApi: '/api/{path}',
      oauthAuthorize: '/oauth/authorize',
      oauthToken: '/api/oauth/token',
      oauthIntrospect: '/api/oauth/introspect',
      oauthRevoke: '/api/oauth/revoke',
    },
  }, { headers: corsHeaders });
}
