import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { mcpTools, handleMcpToolCall } from '@/lib/mcp-server';
import { extractBearerToken } from '@/lib/gateway-utils';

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
            'Gateway not configured. Provide a Coolify API URL or MCP Server URL and API token first.',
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
    const { jsonrpc = '2.0', method, params = {}, id = 1 } = body;

    // 4. If upstream is an external MCP Server URL, proxy JSON-RPC with upstream API token injected
    if (upstream.targetType === 'mcp_server') {
      try {
        const upstreamRes = await fetch(upstream.targetUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${upstream.apiToken}`,
          },
          body: JSON.stringify({ jsonrpc, method, params, id }),
          signal: AbortSignal.timeout(8000),
        });
        const text = await upstreamRes.text();
        try {
          const parsed = JSON.parse(text);
          return NextResponse.json(parsed, { status: upstreamRes.status });
        } catch {
          return NextResponse.json(
            {
              jsonrpc,
              result: {
                upstreamForwarded: true,
                upstreamStatus: upstreamRes.status,
                rawBody: text.slice(0, 500),
              },
              id,
            },
            { status: upstreamRes.ok ? 200 : upstreamRes.status }
          );
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Upstream MCP server unreachable';
        return NextResponse.json(
          {
            jsonrpc,
            error: {
              code: -32004,
              message: `OAuth2 verified for ${tokenRecord.clientName}, but upstream MCP server (${upstream.targetUrl}) did not respond: ${message}`,
            },
            id,
          },
          { status: 502 }
        );
      }
    }

    // 5. Coolify API upstream mode: bridge MCP JSON-RPC calls cleanly
    switch (method) {
      case 'initialize':
        return NextResponse.json({
          jsonrpc,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: {
              name: 'coolify-oauth2-gateway-mcp',
              version: '1.0.0',
              upstreamTarget: upstream.targetUrl,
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
        if (!toolName) {
          return NextResponse.json({
            jsonrpc,
            error: { code: -32602, message: 'Missing tool name in params' },
            id,
          });
        }

        const { result, error } = handleMcpToolCall(toolName, toolArgs, tokenRecord.clientName);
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
  return NextResponse.json({
    name: 'Coolify OAuth2-Only Gateway & MCP Proxy',
    configured: config.configured,
    oauth2Only: true,
    upstreamType: config.targetType,
    upstreamUrl: config.targetUrl,
    endpoints: {
      mcpRpc: '/api/mcp',
      restGateway: '/api/gateway/{path}',
      oauthAuthorize: '/api/oauth/authorize',
      oauthToken: '/api/oauth/token',
      oauthIntrospect: '/api/oauth/introspect',
      oauthRevoke: '/api/oauth/revoke',
    },
    tools: mcpTools,
  });
}
