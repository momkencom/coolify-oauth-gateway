import { oauthStore } from './oauth-store';
import { McpTool } from '@/types/coolify';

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

export function handleMcpToolCall(toolName: string, args: Record<string, any>, clientName: string) {
  let result: any = null;
  let error: string | null = null;

  switch (toolName) {
    case 'list_servers': {
      let servers = oauthStore.getServers();
      if (args.status_filter) {
        servers = servers.filter(s => s.status === args.status_filter);
      }
      result = { servers, total: servers.length };
      break;
    }
    case 'list_applications': {
      let apps = oauthStore.getApplications();
      if (args.server_id) {
        apps = apps.filter(a => a.serverId === args.server_id);
      }
      result = { applications: apps, total: apps.length };
      break;
    }
    case 'deploy_application': {
      const { app_id } = args;
      if (!app_id) {
        error = 'Missing required argument: app_id';
        break;
      }
      const updatedApp = oauthStore.deployApplication(app_id);
      if (!updatedApp) {
        error = `Application with ID ${app_id} not found.`;
        break;
      }
      result = { success: true, message: `Deployment triggered successfully for ${updatedApp.name}`, application: updatedApp };
      break;
    }
    case 'restart_server_service': {
      const { server_id } = args;
      if (!server_id) {
        error = 'Missing required argument: server_id';
        break;
      }
      const srv = oauthStore.restartService(server_id);
      if (!srv) {
        error = `Server with ID ${server_id} not found.`;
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

  // Log MCP audit
  oauthStore.addAuditLog({
    id: 'log_' + Math.random().toString(36).substr(2, 9),
    timestamp: new Date().toISOString(),
    clientName,
    action: `MCP Tool Call: ${toolName}`,
    endpoint: '/api/mcp',
    status: error ? 'error' : 'success',
    details: error ? `Error: ${error}` : `Successfully executed tool with args: ${JSON.stringify(args)}`
  });

  return { result, error };
}
