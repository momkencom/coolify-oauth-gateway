import { oauthStore } from './oauth-store';
import { McpTool } from '@/types/coolify';

export interface McpResource {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export const mcpTools: McpTool[] = [
  {
    name: 'list_servers',
    description: 'List all connected Coolify servers, IP addresses, resource utilization (CPU, memory, disk), and online status.',
    inputSchema: {
      type: 'object',
      properties: {
        status_filter: {
          type: 'string',
          description: 'Optional filter by status (online, offline, degraded)',
        }
      }
    }
  },
  {
    name: 'list_applications',
    description: 'List all deployed applications, associated Git repositories, branch names, ports, and deployment status.',
    inputSchema: {
      type: 'object',
      properties: {
        server_id: {
          type: 'string',
          description: 'Optional Coolify server ID to filter applications',
        }
      }
    }
  },
  {
    name: 'deploy_application',
    description: 'Trigger a fresh deployment of a Coolify application by its application ID.',
    inputSchema: {
      type: 'object',
      properties: {
        app_id: {
          type: 'string',
          description: 'The unique Coolify application ID to deploy',
        },
        force_rebuild: {
          type: 'boolean',
          description: 'Whether to bypass Docker cache during build',
        }
      },
      required: ['app_id']
    }
  },
  {
    name: 'restart_server_service',
    description: 'Restart Docker daemon or services on a specified Coolify server.',
    inputSchema: {
      type: 'object',
      properties: {
        server_id: {
          type: 'string',
          description: 'The target Coolify server ID',
        }
      },
      required: ['server_id']
    }
  },
  {
    name: 'get_system_metrics',
    description: 'Get real-time CPU, memory, and disk health metrics across all Coolify infrastructure.',
    inputSchema: {
      type: 'object',
      properties: {}
    }
  }
];

export const mcpResources: McpResource[] = [
  {
    uri: 'coolify://gateway/status',
    name: 'Gateway Configuration & Endpoints',
    description: 'Active OAuth2-only gateway upstream metadata and discovery endpoints.',
    mimeType: 'application/json',
  },
  {
    uri: 'coolify://servers',
    name: 'Coolify Servers Inventory',
    description: 'Registered Coolify host nodes with resource utilization and status.',
    mimeType: 'application/json',
  },
  {
    uri: 'coolify://applications',
    name: 'Coolify Applications',
    description: 'Deployed applications, Git repositories, branches, and target servers.',
    mimeType: 'application/json',
  },
  {
    uri: 'coolify://audit/recent',
    name: 'Recent Gateway Audit Events',
    description: 'Recent MCP tool calls and resource reads processed by the gateway.',
    mimeType: 'application/json',
  },
];

export function parseMcpResponseBody(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to SSE "data:" extraction
  }

  const dataLines = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);

  for (let i = dataLines.length - 1; i >= 0; i--) {
    try {
      const sseJson = JSON.parse(dataLines[i]);
      if (sseJson && typeof sseJson === 'object') {
        return sseJson as Record<string, unknown>;
      }
    } catch {
      // Continue scanning SSE frames
    }
  }

  return null;
}

export function handleMcpToolCall(toolName: string, args: Record<string, unknown>, clientName: string) {
  let result: unknown = null;
  let error: string | null = null;

  switch (toolName) {
    case 'list_servers': {
      let servers = oauthStore.getServers();
      if (typeof args.status_filter === 'string' && args.status_filter.trim()) {
        servers = servers.filter(s => s.status === args.status_filter);
      }
      result = { servers, total: servers.length };
      break;
    }
    case 'list_applications': {
      let apps = oauthStore.getApplications();
      if (typeof args.server_id === 'string' && args.server_id.trim()) {
        apps = apps.filter(a => a.serverId === args.server_id);
      }
      result = { applications: apps, total: apps.length };
      break;
    }
    case 'deploy_application': {
      const appId = typeof args.app_id === 'string' ? args.app_id.trim() : '';
      if (!appId) {
        error = 'Missing required argument: app_id';
        break;
      }
      const updatedApp = oauthStore.deployApplication(appId);
      if (!updatedApp) {
        error = `Application with ID ${appId} not found.`;
        break;
      }
      result = { success: true, message: `Deployment triggered successfully for ${updatedApp.name}`, application: updatedApp };
      break;
    }
    case 'restart_server_service': {
      const serverId = typeof args.server_id === 'string' ? args.server_id.trim() : '';
      if (!serverId) {
        error = 'Missing required argument: server_id';
        break;
      }
      const srv = oauthStore.restartService(serverId);
      if (!srv) {
        error = `Server with ID ${serverId} not found.`;
        break;
      }
      result = { success: true, message: `Services restarted on server ${srv.name}`, server: srv };
      break;
    }
    case 'get_system_metrics': {
      const servers = oauthStore.getServers();
      const avgCpu = servers.reduce((acc, s) => acc + s.cpuUsage, 0) / (servers.length || 1);
      const avgMem = servers.reduce((acc, s) => acc + s.memoryUsage, 0) / (servers.length || 1);
      result = {
        clusterStatus: 'healthy',
        activeServersCount: servers.length,
        averageCpuUsage: `${avgCpu.toFixed(1)}%`,
        averageMemoryUsage: `${avgMem.toFixed(1)}%`,
        timestamp: new Date().toISOString()
      };
      break;
    }
    default:
      error = `Unknown MCP tool: ${toolName}`;
  }

  oauthStore.addAuditLog({
    id: 'log_' + Math.random().toString(36).slice(2, 11),
    timestamp: new Date().toISOString(),
    clientName,
    action: `MCP Tool Call: ${toolName}`,
    endpoint: '/api/mcp',
    status: error ? 'error' : 'success',
    details: error ? `Error: ${error}` : `Successfully executed tool with args: ${JSON.stringify(args)}`
  });

  return { result, error };
}

export function handleMcpResourceRead(uri: string, clientName: string): {
  contents?: Array<{ uri: string; mimeType: string; text: string }>;
  error?: string;
} {
  const resource = mcpResources.find((r) => r.uri === uri);
  if (!resource) {
    oauthStore.addAuditLog({
      id: 'log_' + Math.random().toString(36).slice(2, 11),
      timestamp: new Date().toISOString(),
      clientName,
      action: `MCP Resource Read: ${uri}`,
      endpoint: '/api/mcp',
      status: 'error',
      details: `Resource not found: ${uri}`,
    });
    return { error: `Unknown MCP resource URI: ${uri}` };
  }

  let payload: unknown;
  switch (uri) {
    case 'coolify://gateway/status':
      payload = oauthStore.getUpstreamConfigPublic();
      break;
    case 'coolify://servers':
      payload = { servers: oauthStore.getServers() };
      break;
    case 'coolify://applications':
      payload = { applications: oauthStore.getApplications() };
      break;
    case 'coolify://audit/recent':
      payload = { events: oauthStore.getAuditLogs().slice(0, 20) };
      break;
    default:
      return { error: `Unsupported resource URI: ${uri}` };
  }

  oauthStore.addAuditLog({
    id: 'log_' + Math.random().toString(36).slice(2, 11),
    timestamp: new Date().toISOString(),
    clientName,
    action: `MCP Resource Read: ${uri}`,
    endpoint: '/api/mcp',
    status: 'success',
    details: `Read ${resource.name}`,
  });

  return {
    contents: [
      {
        uri: resource.uri,
        mimeType: resource.mimeType,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export async function callUpstreamCoolifyApi(
  baseUrl: string,
  apiToken: string,
  path: string,
  method: string = 'GET'
): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  try {
    const res = await fetch(`${cleanBase}${cleanPath}`, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiToken}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Keep plain text
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          typeof parsed === 'object' && parsed !== null && 'message' in parsed
            ? String((parsed as { message: unknown }).message)
            : `Upstream Coolify API returned HTTP ${res.status}`,
      };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Upstream Coolify API connection failed',
    };
  }
}

export async function executeLiveCoolifyApiToolCall(
  baseUrl: string,
  apiToken: string,
  toolName: string,
  args: Record<string, unknown>,
  clientName: string
): Promise<{ result: unknown; error: string | null }> {
  let result: unknown = null;
  let error: string | null = null;

  switch (toolName) {
    case 'list_servers': {
      const res = await callUpstreamCoolifyApi(baseUrl, apiToken, '/servers');
      if (!res.ok) {
        error = res.error || 'Failed to fetch servers from Coolify API.';
      } else {
        const list = Array.isArray(res.data) ? res.data : [];
        const filtered =
          typeof args.status_filter === 'string' && args.status_filter.trim()
            ? list.filter((item) => {
                const status =
                  typeof item === 'object' && item !== null && 'settings' in item
                    ? undefined
                    : (item as { status?: string }).status;
                return status === args.status_filter;
              })
            : list;
        result = { servers: filtered, total: filtered.length };
      }
      break;
    }
    case 'list_applications': {
      const res = await callUpstreamCoolifyApi(baseUrl, apiToken, '/applications');
      if (!res.ok) {
        error = res.error || 'Failed to fetch applications from Coolify API.';
      } else {
        const list = Array.isArray(res.data) ? res.data : [];
        result = { applications: list, total: list.length };
      }
      break;
    }
    case 'deploy_application': {
      const appId = typeof args.app_id === 'string' ? args.app_id.trim() : '';
      if (!appId) {
        error = 'Missing required argument: app_id';
        break;
      }
      const force = args.force_rebuild ? 'true' : 'false';
      const res = await callUpstreamCoolifyApi(
        baseUrl,
        apiToken,
        `/deploy?uuid=${encodeURIComponent(appId)}&force=${force}`,
        'POST'
      );
      if (!res.ok) {
        error = res.error || `Failed to trigger deploy for ${appId}`;
      } else {
        result = res.data;
      }
      break;
    }
    case 'restart_server_service': {
      const serverId = typeof args.server_id === 'string' ? args.server_id.trim() : '';
      if (!serverId) {
        error = 'Missing required argument: server_id';
        break;
      }
      const res = await callUpstreamCoolifyApi(
        baseUrl,
        apiToken,
        `/servers/${encodeURIComponent(serverId)}/validate`,
        'GET'
      );
      if (!res.ok) {
        error = res.error || `Failed to validate server ${serverId}`;
      } else {
        result = res.data;
      }
      break;
    }
    case 'get_system_metrics': {
      const res = await callUpstreamCoolifyApi(baseUrl, apiToken, '/version');
      if (!res.ok) {
        error = res.error || 'Failed to fetch Coolify version/health.';
      } else {
        result = { version: res.data, upstreamUrl: baseUrl, checkedAt: new Date().toISOString() };
      }
      break;
    }
    default:
      error = `Unknown MCP tool: ${toolName}`;
  }

  oauthStore.addAuditLog({
    id: 'log_' + Math.random().toString(36).slice(2, 11),
    timestamp: new Date().toISOString(),
    clientName,
    action: `MCP Tool Call: ${toolName}`,
    endpoint: '/api/mcp',
    status: error ? 'error' : 'success',
    details: error ? `Error: ${error}` : `Executed live Coolify API call`,
  });

  return { result, error };
}
