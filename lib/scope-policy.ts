export interface ScopeDecision {
  allowed: boolean;
  requiredScopes: string[];
  missingScopes: string[];
  reason: string;
}

export interface ScopeMetadataItem {
  id: string;
  label: string;
  summary: string;
  summaryAr: string;
  risk: 'read' | 'write' | 'elevated';
}

export const SCOPE_CATALOG: Record<string, ScopeMetadataItem> = {
  'coolify:read': {
    id: 'coolify:read',
    label: 'coolify:read',
    summary: 'Read servers, projects, applications, and deployment logs',
    summaryAr: 'قراءة بيانات الخوادم والمشاريع والتطبيقات وسجلات النشر',
    risk: 'read',
  },
  'coolify:write': {
    id: 'coolify:write',
    label: 'coolify:write',
    summary: 'Create or update environment variables, apps, and settings',
    summaryAr: 'إنشاء أو تعديل متغيرات البيئة وإعدادات التطبيقات',
    risk: 'write',
  },
  'coolify:deploy': {
    id: 'coolify:deploy',
    label: 'coolify:deploy',
    summary: 'Trigger application deployments, starts, stops, and restarts',
    summaryAr: 'تشغيل عمليات النشر وبدء وإيقاف وإعادة تشغيل التطبيقات',
    risk: 'elevated',
  },
  'servers:manage': {
    id: 'servers:manage',
    label: 'servers:manage',
    summary: 'Manage Coolify server nodes, daemons, and proxy restarts',
    summaryAr: 'إدارة خوادم Coolify والخدمات وإعادة تشغيل الوكيل',
    risk: 'elevated',
  },
  'databases:manage': {
    id: 'databases:manage',
    label: 'databases:manage',
    summary: 'Inspect, configure, start, stop, and back up managed databases',
    summaryAr: 'فحص وإدارة وتشغيل والنسخ الاحتياطي لقواعد البيانات',
    risk: 'elevated',
  },
  'mcp:execute': {
    id: 'mcp:execute',
    label: 'mcp:execute',
    summary: 'Connect over Model Context Protocol and invoke MCP tools',
    summaryAr: 'الاتصال عبر بروتوكول MCP وتنفيذ أدوات التكامل الذكي',
    risk: 'write',
  },
};

export function getScopeDescription(scopeId: string, locale: 'en' | 'ar' = 'en'): string {
  const entry = SCOPE_CATALOG[scopeId];
  if (!entry) return scopeId;
  return locale === 'ar' ? entry.summaryAr : entry.summary;
}

function checkAnyOf(granted: Set<string>, candidates: string[]): ScopeDecision {
  const matched = candidates.some((scope) => granted.has(scope));
  if (matched) {
    return {
      allowed: true,
      requiredScopes: candidates,
      missingScopes: [],
      reason: 'Scope satisfied',
    };
  }
  return {
    allowed: false,
    requiredScopes: candidates,
    missingScopes: candidates,
    reason: `Missing required OAuth2 scope: ${candidates.join(' or ')}`,
  };
}

function checkAllOf(granted: Set<string>, required: string[]): ScopeDecision {
  const missing = required.filter((scope) => !granted.has(scope));
  if (missing.length === 0) {
    return {
      allowed: true,
      requiredScopes: required,
      missingScopes: [],
      reason: 'Scope satisfied',
    };
  }
  return {
    allowed: false,
    requiredScopes: required,
    missingScopes: missing,
    reason: `Missing required OAuth2 scope${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`,
  };
}

export function evaluateRestScope(
  method: string,
  pathSegments: string[],
  grantedScopes: string[]
): ScopeDecision {
  const upperMethod = method.toUpperCase();
  const normalizedPath = pathSegments.map((s) => s.toLowerCase()).join('/');
  const granted = new Set(grantedScopes);

  const isRead = upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'OPTIONS';
  const touchesDatabases = /(^|\/)databases(\/|$)/.test(normalizedPath);
  const touchesServers = /(^|\/)servers(\/|$)/.test(normalizedPath);
  const isDeployAction =
    /(^|\/)(deploy|deployments)(\/|$)/.test(normalizedPath) ||
    (!isRead && /(^|\/)(start|stop|restart)(\/|$)/.test(normalizedPath) && !touchesServers && !touchesDatabases);

  if (isRead) {
    if (touchesDatabases) {
      return checkAnyOf(granted, ['coolify:read', 'databases:manage']);
    }
    if (touchesServers) {
      return checkAnyOf(granted, ['coolify:read', 'servers:manage']);
    }
    return checkAnyOf(granted, ['coolify:read']);
  }

  if (isDeployAction) {
    return checkAnyOf(granted, ['coolify:deploy']);
  }

  if (touchesDatabases) {
    return checkAnyOf(granted, ['databases:manage']);
  }

  if (touchesServers) {
    return checkAnyOf(granted, ['servers:manage']);
  }

  return checkAnyOf(granted, ['coolify:write']);
}

export function evaluateMcpScope(
  rpcMethod: string | undefined,
  toolName: string | undefined,
  grantedScopes: string[]
): ScopeDecision {
  const granted = new Set(grantedScopes);
  const normalizedMethod = (rpcMethod || '').trim().toLowerCase();

  if (
    !normalizedMethod ||
    normalizedMethod === 'initialize' ||
    normalizedMethod === 'notifications/initialized' ||
    normalizedMethod === 'ping' ||
    normalizedMethod === 'tools/list' ||
    normalizedMethod === 'resources/list' ||
    normalizedMethod === 'prompts/list'
  ) {
    return checkAnyOf(granted, ['mcp:execute', 'coolify:read']);
  }

  if (normalizedMethod === 'resources/read') {
    if (!granted.has('mcp:execute') && !granted.has('coolify:read')) {
      return checkAnyOf(granted, ['mcp:execute', 'coolify:read']);
    }
    return checkAnyOf(granted, ['coolify:read']);
  }

  if (normalizedMethod === 'tools/call') {
    const tool = (toolName || '').trim().toLowerCase();
    if (!tool) {
      return checkAllOf(granted, ['mcp:execute']);
    }

    const isDeployTool =
      tool.startsWith('deploy') ||
      tool.includes('deploy_') ||
      tool.startsWith('start_application') ||
      tool.startsWith('stop_application') ||
      tool.startsWith('restart_application');
    if (isDeployTool) {
      return checkAllOf(granted, ['mcp:execute', 'coolify:deploy']);
    }

    const isDatabaseMutation =
      tool.includes('database') &&
      /^(create|update|delete|backup|restore|start|stop|restart)_/.test(tool);
    if (isDatabaseMutation) {
      return checkAllOf(granted, ['mcp:execute', 'databases:manage']);
    }

    const isServerMutation =
      tool.includes('server') &&
      /^(create|update|delete|restart|validate|cleanup)_/.test(tool);
    if (isServerMutation) {
      return checkAllOf(granted, ['mcp:execute', 'servers:manage']);
    }

    const isReadTool = /^(list|get|read|inspect|describe|search|check|fetch)_/.test(tool) || tool === 'status';
    if (isReadTool) {
      if (!granted.has('mcp:execute') && !granted.has('coolify:read')) {
        return checkAnyOf(granted, ['mcp:execute', 'coolify:read']);
      }
      return checkAnyOf(granted, ['coolify:read', 'mcp:execute']);
    }

    const isWriteTool = /^(create|update|delete|set|patch|put|post|modify|remove|add|env)_/.test(tool);
    if (isWriteTool) {
      return checkAllOf(granted, ['mcp:execute', 'coolify:write']);
    }

    return checkAllOf(granted, ['mcp:execute']);
  }

  return checkAllOf(granted, ['mcp:execute']);
}
