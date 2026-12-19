import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken, resolveUpstreamEndpoints } from '@/lib/gateway-utils';
import { evaluateRestScope } from '@/lib/scope-policy';
import { evaluateClientRestGuardrail } from '@/lib/security-policy';
import { buildRateLimitHeaders, getCorsHeaders } from '@/lib/runtime-guardrails';

function recordProxyAudit(
  clientName: string,
  action: string,
  endpoint: string,
  status: 'success' | 'unauthorized' | 'error',
  details: string
) {
  oauthStore.addAuditLog({
    id: 'log_' + crypto.randomBytes(8).toString('hex'),
    timestamp: new Date().toISOString(),
    clientName,
    action,
    endpoint,
    status,
    details,
  });
}

export async function proxyCoolifyRestRequest(
  req: NextRequest,
  pathSegments: string[],
  mode: 'api_proxy' | 'server_api' | 'api_root' | 'gateway_alias' = 'api_proxy'
) {
  const corsHeaders = getCorsHeaders(
    req.headers.get('origin'),
    oauthStore.getAllowedCorsOrigins(),
    'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS'
  );
  if (req.method === 'OPTIONS') {
    return new NextResponse(null, { status: 204, headers: corsHeaders });
  }

  const cleanSegments = (pathSegments || []).filter(Boolean);
  const pathPrefix = mode === 'server_api' ? '/server/api' : '/api';
  const gatewayPath =
    cleanSegments.length > 0 ? `${pathPrefix}/${cleanSegments.join('/')}` : pathPrefix;
  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    return NextResponse.json(
      {
        error: 'gateway_not_configured',
        error_description:
          'Configure your Coolify URL and API token before using the OAuth2 gateway.',
      },
      { status: 503, headers: corsHeaders }
    );
  }

  const accessToken = extractBearerToken(req.headers.get('authorization'));
  if (!accessToken) {
    recordProxyAudit(
      'Unauthenticated',
      `REST ${req.method}`,
      gatewayPath,
      'unauthorized',
      'Rejected request without OAuth2 Bearer token.'
    );
    return NextResponse.json(
      {
        error: 'oauth2_required',
        error_description:
          'This gateway enforces OAuth2-only authentication. Supply a valid OAuth2 Bearer token.',
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'WWW-Authenticate': 'Bearer realm="Coolify OAuth2 Gateway", error="invalid_token"',
        },
      }
    );
  }

  const tokenRecord = oauthStore.verifyStatelessAccessToken(accessToken);
  if (!tokenRecord) {
    recordProxyAudit(
      'Unknown Client',
      `REST ${req.method}`,
      gatewayPath,
      'unauthorized',
      'Rejected invalid, expired, or revoked OAuth2 access token.'
    );
    return NextResponse.json(
      {
        error: 'invalid_token',
        error_description: 'Invalid or revoked OAuth2 access token.',
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'WWW-Authenticate': 'Bearer realm="Coolify OAuth2 Gateway", error="invalid_token"',
        },
      }
    );
  }

  const clientRecord = oauthStore.getClientByClientId(tokenRecord.clientId);
  const rateLimit = oauthStore.checkClientRateLimit(
    tokenRecord.clientId,
    clientRecord?.rateLimitPerMinute
  );
  const rateHeaders = buildRateLimitHeaders(rateLimit);
  if (!rateLimit.allowed) {
    recordProxyAudit(
      tokenRecord.clientName,
      `REST ${req.method} Rate Limited`,
      gatewayPath,
      'unauthorized',
      `Exceeded ${rateLimit.limit} req/min limit for ${tokenRecord.clientId} (retry after ${rateLimit.resetSeconds}s).`
    );
    return NextResponse.json(
      {
        error: 'rate_limit_exceeded',
        error_description: `Rate limit exceeded (${rateLimit.limit} requests/min). Retry after ${rateLimit.resetSeconds}s.`,
      },
      {
        status: 429,
        headers: { ...corsHeaders, ...rateHeaders },
      }
    );
  }

  const guardrailDecision = evaluateClientRestGuardrail(clientRecord, req.method);
  if (!guardrailDecision.allowed) {
    recordProxyAudit(
      tokenRecord.clientName,
      `REST ${req.method} Blocked`,
      gatewayPath,
      'unauthorized',
      guardrailDecision.reason || 'Blocked by client guardrail policy.'
    );
    return NextResponse.json(
      {
        error: guardrailDecision.code || 'access_denied',
        error_description: guardrailDecision.reason || 'Client is blocked by gateway security policy.',
      },
      { status: 403, headers: { ...corsHeaders, ...rateHeaders } }
    );
  }

  const scopeDecision = evaluateRestScope(req.method, pathSegments, tokenRecord.scopes);
  if (!scopeDecision.allowed) {
    recordProxyAudit(
      tokenRecord.clientName,
      `REST ${req.method} Denied`,
      gatewayPath,
      'unauthorized',
      `${scopeDecision.reason} (granted: ${tokenRecord.scopes.join(' ') || 'none'}).`
    );
    return NextResponse.json(
      {
        error: 'insufficient_scope',
        error_description: scopeDecision.reason,
        required_scopes: scopeDecision.requiredScopes,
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

  const subPath = cleanSegments.map(encodeURIComponent).join('/');
  const search = req.nextUrl.search || '';
  const endpoints = resolveUpstreamEndpoints(upstream.targetUrl, upstream.targetType);

  let targetBase: string;
  if (mode === 'api_root') {
    targetBase = endpoints.apiRootUrl;
  } else if (mode === 'api_proxy' || mode === 'server_api') {
    targetBase = /^v\d+(\/|$)/i.test(subPath) ? endpoints.apiRootUrl : endpoints.apiBaseUrl;
  } else {
    targetBase = /^v\d+\//i.test(subPath) ? endpoints.apiRootUrl : endpoints.apiBaseUrl;
  }

  const targetEndpoint = subPath ? `${targetBase}/${subPath}${search}` : `${targetBase}${search}`;
  const isReadMethod = req.method === 'GET' || req.method === 'HEAD';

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

    recordProxyAudit(
      tokenRecord.clientName,
      `REST ${req.method}`,
      gatewayPath,
      upstreamRes.ok ? 'success' : 'error',
      `Proxied to upstream (${upstreamRes.status}).`
    );

    const responseHeaders = { ...corsHeaders, ...rateHeaders };
    if (upstreamRes.status === 204 || req.method === 'HEAD') {
      return new NextResponse(null, { status: upstreamRes.status, headers: responseHeaders });
    }

    const responseText = await upstreamRes.text();
    try {
      const json = JSON.parse(responseText);
      return NextResponse.json(json, { status: upstreamRes.status, headers: responseHeaders });
    } catch {
      return new NextResponse(responseText, {
        status: upstreamRes.status,
        headers: {
          ...responseHeaders,
          'Content-Type': upstreamRes.headers.get('content-type') || 'text/plain',
        },
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Upstream connection failed';
    recordProxyAudit(
      tokenRecord.clientName,
      `REST ${req.method}`,
      gatewayPath,
      'error',
      `Upstream failure: ${message}`
    );
    return NextResponse.json(
      {
        error: 'bad_gateway',
        error_description: `OAuth2 token verified for ${tokenRecord.clientName}, but upstream Coolify API (${targetEndpoint}) failed: ${message}`,
      },
      { status: 502, headers: { ...corsHeaders, ...rateHeaders } }
    );
  }
}
