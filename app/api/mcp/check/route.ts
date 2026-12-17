import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken, resolveUpstreamEndpoints } from '@/lib/gateway-utils';
import {
  mcpTools,
  mcpResources,
  parseMcpResponseBody,
  callUpstreamCoolifyApi,
} from '@/lib/mcp-server';

async function sendUpstreamMcpRpc(
  url: string,
  apiToken: string,
  payload: Record<string, unknown>,
  sessionId: string | null
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${apiToken}`,
  };
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const nextSessionId = res.headers.get('mcp-session-id') || sessionId;
  const text = await res.text();
  const parsed = parseMcpResponseBody(text);
  return {
    httpStatus: res.status,
    ok: res.ok,
    sessionId: nextSessionId,
    parsed,
    rawText: text.slice(0, 500),
  };
}

async function checkMcpUpstream(mcpUrl: string, apiToken: string) {
  const startedAt = Date.now();
  try {
    const initRes = await sendUpstreamMcpRpc(
      mcpUrl,
      apiToken,
      {
        jsonrpc: '2.0',
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'coolify-oauth2-gateway-check', version: '1.0.0' },
        },
        id: 1,
      },
      null
    );

    if (!initRes.ok) {
      const errorMsg =
        (initRes.parsed && 'message' in initRes.parsed
          ? String(initRes.parsed.message)
          : null) ||
        (initRes.parsed &&
        typeof initRes.parsed.error === 'object' &&
        initRes.parsed.error !== null &&
        'message' in initRes.parsed.error
          ? String((initRes.parsed.error as { message: unknown }).message)
          : null) ||
        `Upstream MCP returned HTTP ${initRes.httpStatus}`;

      return {
        ok: false,
        targetUrl: mcpUrl,
        latencyMs: Math.max(1, Date.now() - startedAt),
        httpStatus: initRes.httpStatus,
        sessionIdActive: false,
        protocolVersion: undefined,
        serverInfo: null,
        capabilities: null,
        tools: [] as unknown[],
        resources: [] as unknown[],
        resourcesNote: null as string | null,
        error: errorMsg,
      };
    }

    const sessionId = initRes.sessionId;
    const initResult = (initRes.parsed?.result || {}) as {
      protocolVersion?: string;
      serverInfo?: Record<string, unknown>;
      capabilities?: Record<string, unknown>;
    };

    await sendUpstreamMcpRpc(
      mcpUrl,
      apiToken,
      {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      },
      sessionId
    ).catch(() => null);

    const toolsRes = await sendUpstreamMcpRpc(
      mcpUrl,
      apiToken,
      {
        jsonrpc: '2.0',
        method: 'tools/list',
        params: {},
        id: 2,
      },
      sessionId
    );
    const toolsResult = (toolsRes.parsed?.result || {}) as { tools?: unknown[] };
    const tools = Array.isArray(toolsResult.tools) ? toolsResult.tools : [];
    const toolsError =
      toolsRes.parsed &&
      typeof toolsRes.parsed.error === 'object' &&
      toolsRes.parsed.error !== null &&
      'message' in toolsRes.parsed.error
        ? String((toolsRes.parsed.error as { message: unknown }).message)
        : null;

    const resourcesRes = await sendUpstreamMcpRpc(
      mcpUrl,
      apiToken,
      {
        jsonrpc: '2.0',
        method: 'resources/list',
        params: {},
        id: 3,
      },
      sessionId
    ).catch(() => null);

    let resources: unknown[] = [];
    let resourcesNote: string | null = null;
    if (resourcesRes && resourcesRes.ok && resourcesRes.parsed) {
      const resResult = (resourcesRes.parsed.result || {}) as { resources?: unknown[] };
      if (Array.isArray(resResult.resources)) {
        resources = resResult.resources;
      } else if (
        typeof resourcesRes.parsed.error === 'object' &&
        resourcesRes.parsed.error !== null &&
        'message' in resourcesRes.parsed.error
      ) {
        resourcesNote = String((resourcesRes.parsed.error as { message: unknown }).message);
      }
    } else if (resourcesRes) {
      resourcesNote = `resources/list returned HTTP ${resourcesRes.httpStatus}`;
    }

    return {
      ok: toolsRes.ok && !toolsError,
      targetUrl: mcpUrl,
      latencyMs: Math.max(1, Date.now() - startedAt),
      httpStatus: toolsRes.httpStatus,
      sessionIdActive: Boolean(sessionId),
      protocolVersion: initResult.protocolVersion || '2024-11-05',
      serverInfo: initResult.serverInfo || null,
      capabilities: initResult.capabilities || null,
      tools,
      resources,
      resourcesNote,
      error: toolsError,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      targetUrl: mcpUrl,
      latencyMs: Math.max(1, Date.now() - startedAt),
      httpStatus: 502,
      sessionIdActive: false,
      protocolVersion: undefined,
      serverInfo: null,
      capabilities: null,
      tools: [] as unknown[],
      resources: [] as unknown[],
      resourcesNote: null as string | null,
      error: err instanceof Error ? err.message : 'Unable to reach upstream MCP server.',
    };
  }
}

async function checkCoolifyRestApi(apiBaseUrl: string, apiToken: string) {
  const startedAt = Date.now();
  const versionRes = await callUpstreamCoolifyApi(apiBaseUrl, apiToken, '/version');
  return {
    ok: versionRes.ok,
    targetUrl: apiBaseUrl,
    latencyMs: Math.max(1, Date.now() - startedAt),
    httpStatus: versionRes.status,
    version: versionRes.ok ? versionRes.data : null,
    error: versionRes.ok ? null : versionRes.error || 'Coolify REST API check failed.',
  };
}

export async function POST(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json(
      { error: 'unauthorized', error_description: 'Unlock gateway with your 8-digit approval key first.' },
      { status: 401 }
    );
  }

  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    return NextResponse.json(
      { error: 'gateway_not_configured', error_description: 'Configure your Coolify URL and API token first.' },
      { status: 503 }
    );
  }

  const endpoints = resolveUpstreamEndpoints(upstream.targetUrl, upstream.targetType);

  const [mcpCheck, apiCheck] = await Promise.all([
    checkMcpUpstream(endpoints.mcpUrl, upstream.apiToken),
    checkCoolifyRestApi(endpoints.apiBaseUrl, upstream.apiToken),
  ]);

  const useBridgeFallback =
    !mcpCheck.ok &&
    apiCheck.ok &&
    (mcpCheck.httpStatus === 404 || mcpCheck.httpStatus === 405);

  const mode = useBridgeFallback ? 'coolify_api_bridge' : 'mcp_proxy';
  const tools = mcpCheck.ok ? mcpCheck.tools : useBridgeFallback ? mcpTools : [];
  const resources = mcpCheck.ok ? mcpCheck.resources : useBridgeFallback ? mcpResources : [];

  return NextResponse.json({
    ok: mcpCheck.ok || apiCheck.ok,
    mode,
    targetUrl: useBridgeFallback ? endpoints.apiBaseUrl : endpoints.mcpUrl,
    apiBaseUrl: endpoints.apiBaseUrl,
    mcpUrl: endpoints.mcpUrl,
    latencyMs: mcpCheck.ok ? mcpCheck.latencyMs : apiCheck.ok ? apiCheck.latencyMs : mcpCheck.latencyMs,
    httpStatus: mcpCheck.ok ? mcpCheck.httpStatus : useBridgeFallback ? apiCheck.httpStatus : mcpCheck.httpStatus,
    sessionIdActive: mcpCheck.sessionIdActive,
    protocolVersion: mcpCheck.protocolVersion || (useBridgeFallback ? '2024-11-05' : undefined),
    serverInfo:
      mcpCheck.serverInfo ||
      (useBridgeFallback
        ? {
            name: 'coolify-oauth2-gateway-mcp',
            coolifyVersion: apiCheck.version ?? undefined,
          }
        : null),
    capabilities: mcpCheck.capabilities || (useBridgeFallback ? { tools: {}, resources: {} } : null),
    tools,
    resources,
    resourcesNote: mcpCheck.resourcesNote,
    error: mcpCheck.ok ? null : useBridgeFallback ? null : mcpCheck.error || apiCheck.error,
    mcpCheck: {
      ok: mcpCheck.ok,
      targetUrl: mcpCheck.targetUrl,
      httpStatus: mcpCheck.httpStatus,
      latencyMs: mcpCheck.latencyMs,
      sessionIdActive: mcpCheck.sessionIdActive,
      protocolVersion: mcpCheck.protocolVersion || null,
      serverInfo: mcpCheck.serverInfo,
      toolsCount: mcpCheck.tools.length,
      resourcesCount: mcpCheck.resources.length,
      resourcesNote: mcpCheck.resourcesNote,
      error: mcpCheck.error,
    },
    apiCheck,
  });
}
