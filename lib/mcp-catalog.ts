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
        },
      },
    },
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
        },
      },
    },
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
        },
      },
      required: ['app_id'],
    },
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
        },
      },
      required: ['server_id'],
    },
  },
  {
    name: 'get_system_metrics',
    description: 'Get real-time CPU, memory, and disk health metrics across all Coolify infrastructure.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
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
