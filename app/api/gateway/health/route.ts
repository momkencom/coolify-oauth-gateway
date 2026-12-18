import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken, isSafeUpstreamUrl, resolveUpstreamEndpoints } from '@/lib/gateway-utils';
import { UpstreamHealthResult } from '@/types/coolify';

export async function GET(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json(
      { error: 'unauthorized', error_description: 'Unlock gateway with your 8-digit approval key first.' },
      { status: 401 }
    );
  }

  const checkedAt = new Date().toISOString();
  const upstream = oauthStore.getUpstreamConfigInternal();
  if (!upstream) {
    const result: UpstreamHealthResult = {
      configured: false,
      status: 'unconfigured',
      checkedAt,
      latencyMs: null,
      apiReachable: false,
      mcpReachable: false,
      message: 'No upstream Coolify API or MCP server has been configured yet.',
    };
    return NextResponse.json({ health: result });
  }

  const urlCheck = isSafeUpstreamUrl(upstream.targetUrl);
  if (!urlCheck.valid) {
    const result: UpstreamHealthResult = {
      configured: true,
      status: 'unreachable',
      checkedAt,
      latencyMs: null,
      apiReachable: false,
      mcpReachable: false,
      message: urlCheck.reason || 'Upstream URL rejected by security policy.',
    };
    return NextResponse.json({ health: result });
  }

  const endpoints = resolveUpstreamEndpoints(upstream.targetUrl, upstream.targetType);
  const startedAt = Date.now();

  let apiReachable = false;
  let apiStatus: number | undefined;
  let mcpReachable = false;
  let mcpStatus: number | undefined;
  let message = '';

  try {
    const versionRes = await fetch(`${endpoints.apiBaseUrl}/version`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${upstream.apiToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });
    apiStatus = versionRes.status;
    if (versionRes.ok) {
      apiReachable = true;
    } else if (versionRes.status === 404 || versionRes.status === 405) {
      const serversRes = await fetch(`${endpoints.apiBaseUrl}/servers`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${upstream.apiToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(5000),
      });
      apiStatus = serversRes.status;
      apiReachable = serversRes.ok;
    }
  } catch (err) {
    message = err instanceof Error ? err.message : 'Failed to reach upstream REST API';
  }

  try {
    const mcpRes = await fetch(endpoints.mcpUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${upstream.apiToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'health_probe',
        method: 'tools/list',
        params: {},
      }),
      signal: AbortSignal.timeout(5000),
    });
    mcpStatus = mcpRes.status;
    mcpReachable = mcpRes.ok;
  } catch (err) {
    if (!message) {
      message = err instanceof Error ? err.message : 'Failed to reach upstream MCP endpoint';
    }
  }

  const latencyMs = Math.max(1, Date.now() - startedAt);
  let status: UpstreamHealthResult['status'] = 'unreachable';
  if (apiReachable && mcpReachable) {
    status = 'healthy';
    message = 'Upstream Coolify REST API and MCP server are reachable and responding.';
  } else if (apiReachable || mcpReachable) {
    status = 'degraded';
    message = apiReachable
      ? `Coolify REST API responded (${apiStatus}), but MCP probe returned ${mcpStatus ?? 'no response'}.`
      : `Upstream MCP responded (${mcpStatus}), but REST API probe returned ${apiStatus ?? 'no response'}.`;
  } else if (!message) {
    message = `Upstream endpoints did not confirm health (REST ${apiStatus ?? 'err'}, MCP ${mcpStatus ?? 'err'}).`;
  }

  const result: UpstreamHealthResult = {
    configured: true,
    status,
    checkedAt,
    latencyMs,
    apiReachable,
    mcpReachable,
    apiStatus,
    mcpStatus,
    message,
  };

  return NextResponse.json({ health: result });
}
