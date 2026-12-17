import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import {
  mcpTools,
  mcpResources,
  parseMcpResponseBody,
  executeLiveCoolifyApiToolCall,
  handleMcpResourceRead,
} from '@/lib/mcp-server';
import { extractBearerToken, resolveUpstreamEndpoints } from '@/lib/gateway-utils';

export async function POST(req: NextRequest) {
  // 1. Enforce upstream Coolify configuration first
  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32002,
          message:
            'Gateway not configured. Provide your Coolify URL and API token first.',
        },
        id: null,
      },
      { status: 503 }
    );
  }

  // 2. Enforce OAuth2-only authentication (reject missing tokens, static API keys, or invalid tokens)
  const accessToken = extractBearerToken(req.headers.get('authorization'));
  if (!accessToken) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message:
            'OAuth2 Bearer token required. This gateway only permits OAuth2-authenticated clients.',
        },
        id: null,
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
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message:
            'Unauthorized: Invalid, expired, or non-OAuth2 token. Obtain an access token via /api/oauth/authorize and /api/oauth/token.',
        },
        id: null,
      },
      {
        status: 401,
        headers: {
          'WWW-Authenticate': 'Bearer realm="Coolify OAuth2 Gateway", error="invalid_token"',
        },
      }
    );
  }

  // 3. Enforce OAuth2 scope for MCP execution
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

  try {
    const body = await req.json();
    const jsonrpc = typeof body?.jsonrpc === 'string' ? body.jsonrpc : '2.0';
    const method = typeof body?.method === 'string' ? body.method : '';
    const params = body?.params && typeof body.params === 'object' ? body.params : {};
    const hasId = body && Object.prototype.hasOwnProperty.call(body, 'id') && body.id !== undefined;
    const id = hasId ? body.id : null;
    const isNotification = !hasId || method.startsWith('notifications/');

    const endpoints = resolveUpstreamEndpoints(upstream.targetUrl, upstream.targetType);

    // 4. Proxy directly to the upstream Coolify MCP endpoint (/mcp) first
    try {
      const incomingSessionId = req.headers.get('mcp-session-id');
      const incomingProtocolVersion = req.headers.get('mcp-protocol-version');
      const upstreamHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${upstream.apiToken}`,
      };
      if (incomingSessionId) {
        upstreamHeaders['Mcp-Session-Id'] = incomingSessionId;
      }
      if (incomingProtocolVersion) {
        upstreamHeaders['Mcp-Protocol-Version'] = incomingProtocolVersion;
      }

      const outboundPayload: Record<string, unknown> = {
        jsonrpc,
        method,
      };
      if (params && Object.keys(params).length > 0) {
        outboundPayload.params = params;
      }
      if (hasId) {
        outboundPayload.id = body.id;
      }

      const upstreamRes = await fetch(endpoints.mcpUrl, {
        method: 'POST',
        headers: upstreamHeaders,
        body: JSON.stringify(outboundPayload),
        signal: AbortSignal.timeout(10000),
      });

      // If the upstream Coolify instance does not expose /mcp (404 or 405), fall through to the REST API MCP bridge
      if (upstreamRes.status !== 404 && upstreamRes.status !== 405) {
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

        return NextResponse.json(
          {
            jsonrpc,
            result: {
              upstreamForwarded: true,
              upstreamStatus: upstreamRes.status,
              rawBody: text.slice(0, 500),
            },
            ...(hasId ? { id } : {}),
          },
          {
            status: upstreamRes.ok ? 200 : upstreamRes.status,
            headers: responseHeaders,
          }
        );
      }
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

    // 5. Built-in Coolify REST API bridge fallback (used automatically when upstream /mcp returns 404/405)
    if (isNotification) {
      return new NextResponse(null, { status: 202 });
    }

    switch (method) {
      case 'initialize':
        return NextResponse.json({
          jsonrpc,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {}, resources: {} },
            serverInfo: {
              name: 'coolify-oauth2-gateway-mcp',
              version: '1.0.0',
              upstreamTarget: endpoints.apiBaseUrl,
              oauth2Client: tokenRecord.clientName,
            },
          },
          id,
        });

      case 'tools/list':
        return NextResponse.json({
          jsonrpc,
          result: { tools: mcpTools },
          id,
        });

      case 'tools/call': {
        const { name: toolName, arguments: toolArgs = {} } = params;
        if (!toolName || typeof toolName !== 'string') {
          return NextResponse.json({
            jsonrpc,
            error: { code: -32602, message: 'Missing tool name in params' },
            id,
          });
        }

        const { result, error } = await executeLiveCoolifyApiToolCall(
          endpoints.apiBaseUrl,
          upstream.apiToken,
          toolName,
          toolArgs,
          tokenRecord.clientName
        );
        if (error) {
          return NextResponse.json({
            jsonrpc,
            error: { code: -32603, message: error },
            id,
          });
        }

        return NextResponse.json({
          jsonrpc,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          },
          id,
        });
      }

      case 'resources/list':
        return NextResponse.json({
          jsonrpc,
          result: { resources: mcpResources },
          id,
        });

      case 'resources/read': {
        const uri = typeof params?.uri === 'string' ? params.uri.trim() : '';
        if (!uri) {
          return NextResponse.json({
            jsonrpc,
            error: { code: -32602, message: 'Missing resource uri in params' },
            id,
          });
        }

        const { contents, error } = handleMcpResourceRead(uri, tokenRecord.clientName);
        if (error || !contents) {
          return NextResponse.json({
            jsonrpc,
            error: { code: -32002, message: error || 'Resource read failed' },
            id,
          });
        }

        return NextResponse.json({
          jsonrpc,
          result: { contents },
          id,
        });
      }

      default:
        return NextResponse.json({
          jsonrpc,
          error: { code: -32601, message: `Method not found: ${method}` },
          id,
        });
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
}

export async function GET() {
  const config = oauthStore.getUpstreamConfigPublic();
  const endpoints = resolveUpstreamEndpoints(config.targetUrl, config.targetType);
  return NextResponse.json({
    name: 'Coolify OAuth2-Only Gateway (REST API + MCP)',
    configured: config.configured,
    oauth2Only: true,
    effectiveMode: 'dual_api_and_mcp',
    upstreamUrl: config.targetUrl,
    apiBaseUrl: endpoints.apiBaseUrl || null,
    mcpUrl: endpoints.mcpUrl || null,
    endpoints: {
      mcpRpc: '/api/mcp',
      restGateway: '/api/gateway/{path}',
      oauthAuthorize: '/api/oauth/authorize',
      oauthToken: '/api/oauth/token',
      oauthIntrospect: '/api/oauth/introspect',
      oauthRevoke: '/api/oauth/revoke',
    },
    bridgeFallbackTools: mcpTools,
    bridgeFallbackResources: mcpResources,
    note: 'Supports both Coolify REST API (/api/gateway/*) and MCP (/api/mcp) simultaneously using your configured Coolify URL and token.',
  });
}
