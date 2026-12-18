'use client';

import React, { useState } from 'react';
import {
  Play,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Terminal,
  RefreshCw,
  Activity,
} from 'lucide-react';
import { ClientWithTokenCount } from './RegisterClientModal';
import { useI18n } from './I18nProvider';
import { maskSecret } from '@/lib/client-utils';
import { UpstreamTargetType, resolveUpstreamEndpoints } from '@/lib/gateway-utils';
import {
  McpInputSchema,
  buildDefaultToolArgs,
  buildJsonRpcRequest,
  buildJsonRpcNotification,
  coerceToolArgs,
  parseJsonParams,
  generatePkcePair,
  extractAuthorizationCode,
} from '@/lib/mcp-tester-utils';

interface DiscoveredTool {
  name: string;
  description: string;
  inputSchema?: McpInputSchema;
}

interface DiscoveredResource {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

interface ProtocolCheckItem {
  id: string;
  label: string;
  status: 'idle' | 'pass' | 'fail';
  detail: string;
  latencyMs?: number;
}

interface RpcTraceEntry {
  id: number;
  method: string;
  httpStatus: number;
  ok: boolean;
  latencyMs: number;
  authMode: 'oauth2' | 'unauthenticated';
  requestPayload: string;
  responsePayload: string;
}

interface McpProtocolTesterProps {
  adminToken: string;
  clients: ClientWithTokenCount[];
  upstreamType: UpstreamTargetType | null;
  upstreamUrl: string | null;
  onTokensChanged?: () => void;
}

interface LiveCheckResult {
  ok: boolean;
  mode: 'mcp_proxy' | 'coolify_api_bridge';
  targetUrl: string;
  apiBaseUrl?: string;
  mcpUrl?: string;
  configuredTargetType?: string | null;
  effectiveTargetType?: string | null;
  typeMismatchWarning?: string | null;
  latencyMs: number;
  httpStatus: number;
  sessionIdActive?: boolean;
  protocolVersion?: string;
  serverInfo?: Record<string, unknown> | null;
  capabilities?: Record<string, unknown> | null;
  tools: DiscoveredTool[];
  resources: DiscoveredResource[];
  resourcesNote?: string | null;
  error?: string | null;
  mcpCheck?: {
    ok: boolean;
    targetUrl: string;
    httpStatus: number;
    latencyMs: number;
    sessionIdActive?: boolean;
    protocolVersion?: string | null;
    serverInfo?: Record<string, unknown> | null;
    toolsCount: number;
    resourcesCount: number;
    resourcesNote?: string | null;
    error?: string | null;
  };
  apiCheck?: {
    ok: boolean;
    targetUrl: string;
    httpStatus: number;
    latencyMs: number;
    version?: unknown;
    error?: string | null;
  };
}

const INITIAL_CHECKS: ProtocolCheckItem[] = [
  { id: 'gate', label: 'OAuth2 Gate (401)', status: 'idle', detail: 'Pending check' },
  { id: 'init', label: 'MCP Initialize', status: 'idle', detail: 'Pending check' },
  { id: 'tools', label: 'Tools Discovery', status: 'idle', detail: 'Pending check' },
  { id: 'resources', label: 'Resources Discovery', status: 'idle', detail: 'Pending check' },
];

export default function McpProtocolTester({
  adminToken,
  clients,
  upstreamType,
  upstreamUrl,
  onTokensChanged,
}: McpProtocolTesterProps) {
  const { t, locale, dir } = useI18n();
  const initialClientId = clients[0]?.clientId ?? '';
  const [selectedClientId, setSelectedClientId] = useState<string>(initialClientId);
  const [bearerToken, setBearerToken] = useState<string>(() => {
    if (!initialClientId || typeof window === 'undefined') return '';
    try {
      return sessionStorage.getItem(`mcp_bearer_token:${initialClientId}`) || '';
    } catch {
      return '';
    }
  });
  const [saveBearerToken, setSaveBearerToken] = useState<boolean>(() => {
    if (!initialClientId || typeof window === 'undefined') return false;
    try {
      return Boolean(sessionStorage.getItem(`mcp_bearer_token:${initialClientId}`));
    } catch {
      return false;
    }
  });
  const [tokenMeta, setTokenMeta] = useState<{
    clientName: string;
    scope: string;
  } | null>(null);
  const [sendUnauthenticated, setSendUnauthenticated] = useState(false);
  const [mintingToken, setMintingToken] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [protocolChecks, setProtocolChecks] = useState<ProtocolCheckItem[]>(INITIAL_CHECKS);
  const [runningSuite, setRunningSuite] = useState(false);

  const [explorerTab, setExplorerTab] = useState<'tools' | 'resources' | 'raw'>('tools');
  const [discoveredTools, setDiscoveredTools] = useState<DiscoveredTool[]>([]);
  const [discoveredResources, setDiscoveredResources] = useState<DiscoveredResource[]>([]);

  const [selectedToolName, setSelectedToolName] = useState<string>('');
  const [toolArgDrafts, setToolArgDrafts] = useState<Record<string, string | boolean>>({});
  const [toolFormError, setToolFormError] = useState<string | null>(null);

  const [selectedResourceUri, setSelectedResourceUri] = useState<string>('');

  const [rawMethod, setRawMethod] = useState<string>('initialize');
  const [rawParamsText, setRawParamsText] = useState<string>('{}');
  const [rawError, setRawError] = useState<string | null>(null);

  const [executingRpc, setExecutingRpc] = useState(false);
  const [mcpSessionId, setMcpSessionId] = useState<string | null>(null);
  const [rpcTraces, setRpcTraces] = useState<RpcTraceEntry[]>([]);
  const [activeTraceId, setActiveTraceId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [checkingLive, setCheckingLive] = useState(false);
  const [liveCheckResult, setLiveCheckResult] = useState<LiveCheckResult | null>(null);

  const resolvedEndpoints = resolveUpstreamEndpoints(upstreamUrl, upstreamType);

  const effectiveClient =
    clients.find((c) => c.clientId === selectedClientId) ?? clients[0] ?? null;

  const handleClientSelectChange = (nextClientId: string) => {
    setSelectedClientId(nextClientId);
    setTokenMeta(null);
    if (!nextClientId) {
      setBearerToken('');
      setSaveBearerToken(false);
      return;
    }
    try {
      const savedToken = sessionStorage.getItem(`mcp_bearer_token:${nextClientId}`);
      setBearerToken(savedToken || '');
      setSaveBearerToken(Boolean(savedToken));
    } catch {
      setBearerToken('');
      setSaveBearerToken(false);
    }
  };

  const persistBearerTokenForSession = (token: string) => {
    if (!saveBearerToken || !selectedClientId) return;
    try {
      const key = `mcp_bearer_token:${selectedClientId}`;
      if (token.trim()) sessionStorage.setItem(key, token.trim());
      else sessionStorage.removeItem(key);
    } catch {
      // Session storage may be unavailable in restricted browser contexts.
    }
  };

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const mintOAuthToken = async (): Promise<string | null> => {
    if (!effectiveClient) {
      setAuthError('Register at least one OAuth2 client before minting a test token.');
      return null;
    }

    setAuthError(null);
    setMintingToken(true);
    try {
      const pkce = await generatePkcePair();
      const authRes = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          clientId: effectiveClient.clientId,
          redirectUri: effectiveClient.redirectUris[0],
          scope: effectiveClient.scopes.join(' '),
          codeChallenge: pkce.codeChallenge,
          codeChallengeMethod: pkce.codeChallengeMethod,
        }),
      });
      const authData = await authRes.json();
      const authorizationCode = extractAuthorizationCode(authData);
      if (!authRes.ok || !authorizationCode) {
        setAuthError(
          authData.error_description ||
            authData.error ||
            (authRes.ok
              ? 'Authorization endpoint did not return an authorization code.'
              : `Authorization request failed (HTTP ${authRes.status}).`)
        );
        return null;
      }

      const tokenRes = await fetch('/api/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: effectiveClient.clientId,
          ...(effectiveClient.clientSecret ? { client_secret: effectiveClient.clientSecret } : {}),
          code: authorizationCode,
          redirect_uri: effectiveClient.redirectUris[0],
          code_verifier: pkce.codeVerifier,
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        setAuthError(tokenData.error_description || 'Could not exchange code for access token.');
        return null;
      }

      setBearerToken(tokenData.access_token);
      persistBearerTokenForSession(tokenData.access_token);
      setTokenMeta({
        clientName: effectiveClient.name,
        scope: tokenData.scope || effectiveClient.scopes.join(' '),
      });
      setSendUnauthenticated(false);
      onTokensChanged?.();
      return tokenData.access_token as string;
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Network error while minting OAuth2 token.');
      return null;
    } finally {
      setMintingToken(false);
    }
  };

  const executeJsonRpc = async (
    method: string,
    params: Record<string, unknown> = {},
    options?: { tokenOverride?: string; forceUnauth?: boolean; isNotification?: boolean }
  ): Promise<RpcTraceEntry> => {
    const rpcId = Date.now() + Math.floor(Math.random() * 1000);
    const envelope = options?.isNotification
      ? buildJsonRpcNotification(method, params)
      : buildJsonRpcRequest(method, params, rpcId);
    const tokenToUse = options?.forceUnauth
      ? ''
      : options?.tokenOverride ?? (sendUnauthenticated ? '' : bearerToken.trim());

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (tokenToUse) {
      headers.Authorization = `Bearer ${tokenToUse}`;
    }
    if (mcpSessionId) {
      headers['Mcp-Session-Id'] = mcpSessionId;
    }

    const started = performance.now();
    const res = await fetch('/server/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify(envelope),
    });
    const returnedSessionId = res.headers.get('mcp-session-id');
    if (returnedSessionId) {
      setMcpSessionId(returnedSessionId);
    }
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const rawText = await res.text();
    let formattedResponse = rawText;
    let parsedBody: Record<string, unknown> | null = null;
    if (!rawText.trim()) {
      formattedResponse = res.ok
        ? `HTTP ${res.status} (Acknowledged)`
        : `HTTP ${res.status} (Empty response)`;
    } else {
      try {
        parsedBody = JSON.parse(rawText) as Record<string, unknown>;
        formattedResponse = JSON.stringify(parsedBody, null, 2);
      } catch {
        // Keep raw text when non-JSON
      }
    }

    const hasRpcError = Boolean(parsedBody && 'error' in parsedBody && parsedBody.error);
    const entry: RpcTraceEntry = {
      id: rpcId,
      method,
      httpStatus: res.status,
      ok: res.ok && !hasRpcError,
      latencyMs,
      authMode: tokenToUse ? 'oauth2' : 'unauthenticated',
      requestPayload: JSON.stringify(envelope, null, 2),
      responsePayload: formattedResponse,
    };

    setRpcTraces((prev) => [entry, ...prev].slice(0, 8));
    setActiveTraceId(entry.id);
    return entry;
  };

  const applyDiscoveryFromResponse = (
    method: string,
    responsePayload: string
  ) => {
    try {
      const parsed = JSON.parse(responsePayload) as {
        result?: {
          tools?: DiscoveredTool[];
          resources?: DiscoveredResource[];
        };
      };
      if (method === 'tools/list' && Array.isArray(parsed.result?.tools)) {
        const tools = parsed.result.tools;
        setDiscoveredTools(tools);
        if (tools.length > 0 && !tools.some((t) => t.name === selectedToolName)) {
          setSelectedToolName(tools[0].name);
          setToolArgDrafts(buildDefaultToolArgs(tools[0].inputSchema));
        }
      }
      if (method === 'resources/list' && Array.isArray(parsed.result?.resources)) {
        const resources = parsed.result.resources;
        setDiscoveredResources(resources);
        if (
          resources.length > 0 &&
          !resources.some((r) => r.uri === selectedResourceUri)
        ) {
          setSelectedResourceUri(resources[0].uri);
        }
      }
    } catch {
      // Ignore unparseable discovery payload
    }
  };

  const handleCheckLiveUpstream = async () => {
    setCheckingLive(true);
    const started = performance.now();
    try {
      const res = await fetch('/api/mcp/check', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      });
      const data = (await res.json()) as LiveCheckResult;
      setLiveCheckResult(data);

      if (Array.isArray(data.tools) && data.tools.length > 0) {
        setDiscoveredTools(data.tools);
        if (!data.tools.some((t) => t.name === selectedToolName)) {
          setSelectedToolName(data.tools[0].name);
          setToolArgDrafts(buildDefaultToolArgs(data.tools[0].inputSchema));
        }
      }
      if (Array.isArray(data.resources) && data.resources.length > 0) {
        setDiscoveredResources(data.resources);
        if (!data.resources.some((r) => r.uri === selectedResourceUri)) {
          setSelectedResourceUri(data.resources[0].uri);
        }
      }
    } catch {
      setLiveCheckResult({
        ok: false,
        mode: 'mcp_proxy',
        targetUrl: resolvedEndpoints.mcpUrl || upstreamUrl || '',
        apiBaseUrl: resolvedEndpoints.apiBaseUrl,
        mcpUrl: resolvedEndpoints.mcpUrl,
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
        httpStatus: 502,
        tools: [],
        resources: [],
        error: 'Network error while reaching /api/mcp/check.',
      });
    } finally {
      setCheckingLive(false);
    }
  };

  const handleRunProtocolSuite = async () => {
    setRunningSuite(true);
    setAuthError(null);

    try {
      // Step 1: Verify OAuth2-only enforcement blocks unauthenticated calls
      const unauthTrace = await executeJsonRpc(
        'tools/list',
        {},
        { forceUnauth: true }
      );
      const gatePass = unauthTrace.httpStatus === 401;

      // Ensure we have a live OAuth2 access token for authenticated MCP checks
      let activeToken = bearerToken.trim();
      if (!activeToken) {
        activeToken = (await mintOAuthToken()) || '';
      }

      if (!activeToken) {
        setProtocolChecks([
          {
            id: 'gate',
            label: 'OAuth2 Gate (401)',
            status: gatePass ? 'pass' : 'fail',
            detail: gatePass
              ? 'Blocked unauthenticated (401)'
              : `Expected 401, got ${unauthTrace.httpStatus}`,
            latencyMs: unauthTrace.latencyMs,
          },
          { id: 'init', label: 'MCP Initialize', status: 'fail', detail: 'No OAuth2 token' },
          { id: 'tools', label: 'Tools Discovery', status: 'fail', detail: 'No OAuth2 token' },
          { id: 'resources', label: 'Resources Discovery', status: 'fail', detail: 'No OAuth2 token' },
        ]);
        return;
      }

      // Step 2: initialize + notifications/initialized
      const initTrace = await executeJsonRpc(
        'initialize',
        {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'coolify-gateway-inspector', version: '1.0.0' },
        },
        { tokenOverride: activeToken }
      );
      if (initTrace.ok) {
        await executeJsonRpc(
          'notifications/initialized',
          {},
          { tokenOverride: activeToken, isNotification: true }
        );
      }

      // Step 3: tools/list
      const toolsTrace = await executeJsonRpc(
        'tools/list',
        {},
        { tokenOverride: activeToken }
      );
      let toolsCount = 0;
      if (toolsTrace.ok) {
        applyDiscoveryFromResponse('tools/list', toolsTrace.responsePayload);
        try {
          const parsed = JSON.parse(toolsTrace.responsePayload);
          toolsCount = parsed?.result?.tools?.length ?? 0;
        } catch {
          toolsCount = 0;
        }
      }

      // Step 4: resources/list
      const resourcesTrace = await executeJsonRpc(
        'resources/list',
        {},
        { tokenOverride: activeToken }
      );
      let resourcesCount = 0;
      let resourcesUnsupported = false;
      if (resourcesTrace.ok) {
        applyDiscoveryFromResponse('resources/list', resourcesTrace.responsePayload);
        try {
          const parsed = JSON.parse(resourcesTrace.responsePayload);
          resourcesCount = parsed?.result?.resources?.length ?? 0;
        } catch {
          resourcesCount = 0;
        }
      } else {
        try {
          const parsed = JSON.parse(resourcesTrace.responsePayload) as {
            error?: { code?: number; message?: string };
          };
          if (parsed?.error?.code === -32601) {
            resourcesUnsupported = true;
          }
        } catch {
          // keep false
        }
      }

      setProtocolChecks([
        {
          id: 'gate',
          label: 'OAuth2 Gate (401)',
          status: gatePass ? 'pass' : 'fail',
          detail: gatePass
            ? 'Unauthenticated blocked (401)'
            : `Got HTTP ${unauthTrace.httpStatus}`,
          latencyMs: unauthTrace.latencyMs,
        },
        {
          id: 'init',
          label: 'MCP Initialize',
          status: initTrace.ok ? 'pass' : 'fail',
          detail: initTrace.ok
            ? 'Handshake 200 OK'
            : `HTTP ${initTrace.httpStatus}`,
          latencyMs: initTrace.latencyMs,
        },
        {
          id: 'tools',
          label: 'Tools Discovery',
          status: toolsTrace.ok ? 'pass' : 'fail',
          detail: toolsTrace.ok
            ? `${toolsCount} tools ready`
            : `HTTP ${toolsTrace.httpStatus}`,
          latencyMs: toolsTrace.latencyMs,
        },
        {
          id: 'resources',
          label: 'Resources Discovery',
          status: resourcesTrace.ok || resourcesUnsupported ? 'pass' : 'fail',
          detail: resourcesTrace.ok
            ? `${resourcesCount} resources ready`
            : resourcesUnsupported
            ? 'Not exposed (tools-only)'
            : `HTTP ${resourcesTrace.httpStatus}`,
          latencyMs: resourcesTrace.latencyMs,
        },
      ]);
    } finally {
      setRunningSuite(false);
    }
  };

  const ensureTokenIfNeeded = async (): Promise<string | undefined> => {
    if (sendUnauthenticated) return undefined;
    if (bearerToken.trim()) return bearerToken.trim();
    if (effectiveClient) {
      const minted = await mintOAuthToken();
      return minted ?? undefined;
    }
    return undefined;
  };

  const handleDiscoverTools = async () => {
    setExecutingRpc(true);
    try {
      const token = await ensureTokenIfNeeded();
      const trace = await executeJsonRpc('tools/list', {}, { tokenOverride: token });
      if (trace.ok) {
        applyDiscoveryFromResponse('tools/list', trace.responsePayload);
      }
    } finally {
      setExecutingRpc(false);
    }
  };

  const handleDiscoverResources = async () => {
    setExecutingRpc(true);
    try {
      const token = await ensureTokenIfNeeded();
      const trace = await executeJsonRpc('resources/list', {}, { tokenOverride: token });
      if (trace.ok) {
        applyDiscoveryFromResponse('resources/list', trace.responsePayload);
      }
    } finally {
      setExecutingRpc(false);
    }
  };

  const selectedTool = discoveredTools.find((t) => t.name === selectedToolName) ?? null;

  const handleSelectTool = (tool: DiscoveredTool) => {
    setSelectedToolName(tool.name);
    setToolArgDrafts(buildDefaultToolArgs(tool.inputSchema));
    setToolFormError(null);
  };

  const handleCallSelectedTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTool) return;
    setToolFormError(null);

    const coerced = coerceToolArgs(selectedTool.inputSchema, toolArgDrafts);
    if (!coerced.ok) {
      setToolFormError(
        `Missing required parameter: ${coerced.missingRequired.join(', ')}`
      );
      return;
    }

    setExecutingRpc(true);
    try {
      const token = await ensureTokenIfNeeded();
      await executeJsonRpc(
        'tools/call',
        { name: selectedTool.name, arguments: coerced.args },
        { tokenOverride: token }
      );
    } finally {
      setExecutingRpc(false);
    }
  };

  const handleReadSelectedResource = async () => {
    if (!selectedResourceUri) return;
    setExecutingRpc(true);
    try {
      const token = await ensureTokenIfNeeded();
      await executeJsonRpc(
        'resources/read',
        { uri: selectedResourceUri },
        { tokenOverride: token }
      );
    } finally {
      setExecutingRpc(false);
    }
  };

  const handleSendRawRpc = async (e: React.FormEvent) => {
    e.preventDefault();
    setRawError(null);

    const method = rawMethod.trim();
    if (!method) {
      setRawError('Enter an MCP JSON-RPC method name.');
      return;
    }

    const parsed = parseJsonParams(rawParamsText);
    if (!parsed.ok) {
      setRawError(parsed.error || 'Invalid JSON parameters.');
      return;
    }

    setExecutingRpc(true);
    try {
      const token = await ensureTokenIfNeeded();
      const trace = await executeJsonRpc(method, parsed.params, {
        tokenOverride: token,
      });
      if (trace.ok) {
        applyDiscoveryFromResponse(method, trace.responsePayload);
      }
    } finally {
      setExecutingRpc(false);
    }
  };

  const activeTrace =
    rpcTraces.find((t) => t.id === activeTraceId) ?? rpcTraces[0] ?? null;

  const checkLabelMap: Record<string, string> = {
    gate: locale === 'ar' ? 'بوابة OAuth2 (401)' : 'OAuth2 Gate (401)',
    init: locale === 'ar' ? 'تهيئة MCP' : 'MCP Initialize',
    tools: locale === 'ar' ? 'اكتشاف الأدوات' : 'Tools Discovery',
    resources: locale === 'ar' ? 'اكتشاف الموارد' : 'Resources Discovery',
  };

  return (
    <div dir={dir} className="space-y-6" data-testid="mcp-protocol-tester">
      {/* Page Heading */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            {t('mcpHeading')}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            {t('mcpSubheading')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto shrink-0">
          <button
            type="button"
            data-testid="check-live-mcp-btn"
            onClick={() => void handleCheckLiveUpstream()}
            disabled={checkingLive}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Activity className={`w-4 h-4 ${checkingLive ? 'animate-pulse' : ''}`} />
            {checkingLive ? t('mcpCheckingUpstreamBtn') : t('mcpCheckUpstreamBtn')}
          </button>

          <button
            type="button"
            data-testid="run-protocol-check-btn"
            onClick={handleRunProtocolSuite}
            disabled={runningSuite}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-4 h-4" />
            {runningSuite ? t('mcpRunningSuiteBtn') : t('mcpRunSuiteBtn')}
          </button>
        </div>
      </div>

      {/* Live Upstream MCP + REST API Connection Diagnostics */}
      {liveCheckResult && (
        <section
          aria-label={t('mcpCheckUpstreamBtn')}
          data-testid="live-mcp-check-summary"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {liveCheckResult.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span
                className={`font-semibold ${
                  liveCheckResult.ok ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {liveCheckResult.ok ? t('mcpConnected') : t('mcpFailed')}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span dir="ltr" className="text-slate-700 font-medium">
                {liveCheckResult.mode === 'mcp_proxy' ? 'MCP Proxy + REST API' : 'REST API + MCP Bridge'}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700">
                {liveCheckResult.tools.length} {locale === 'ar' ? 'أداة' : 'tools'}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700">
                {liveCheckResult.resources.length} {locale === 'ar' ? 'مورد' : 'resources'}
              </span>
            </div>

            {liveCheckResult.protocolVersion && (
              <div dir="ltr" className="flex items-center gap-2 text-slate-500 font-mono shrink-0">
                <span>MCP {liveCheckResult.protocolVersion}</span>
                {liveCheckResult.sessionIdActive && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span>{locale === 'ar' ? 'جلسة نشطة' : 'Session Active'}</span>
                  </>
                )}
              </div>
            )}
          </div>

          {liveCheckResult.mcpCheck && liveCheckResult.apiCheck ? (
            <div className="border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x rtl:divide-x-reverse divide-slate-200 text-xs">
              <div className="px-5 py-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">{t('healthMcpLabel')}</span>
                  <span dir="ltr" className={`font-mono tabular-nums ${liveCheckResult.mcpCheck.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                    {liveCheckResult.mcpCheck.ok ? t('healthReachable') : t('healthDown')} · HTTP {liveCheckResult.mcpCheck.httpStatus} · {liveCheckResult.mcpCheck.latencyMs}ms
                  </span>
                </div>
                <div dir="ltr" className="font-mono text-slate-600 truncate">
                  {liveCheckResult.mcpCheck.targetUrl}
                </div>
                {liveCheckResult.mcpCheck.error && (
                  <p className="text-red-700">{liveCheckResult.mcpCheck.error}</p>
                )}
              </div>

              <div className="px-5 py-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">{t('healthRestLabel')}</span>
                  <span dir="ltr" className={`font-mono tabular-nums ${liveCheckResult.apiCheck.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                    {liveCheckResult.apiCheck.ok ? t('healthReachable') : t('healthDown')} · HTTP {liveCheckResult.apiCheck.httpStatus} · {liveCheckResult.apiCheck.latencyMs}ms
                  </span>
                </div>
                <div dir="ltr" className="font-mono text-slate-600 truncate">
                  {liveCheckResult.apiCheck.targetUrl}
                  {liveCheckResult.apiCheck.version
                    ? ` (v${String(liveCheckResult.apiCheck.version)})`
                    : ''}
                </div>
                {liveCheckResult.apiCheck.error && (
                  <p className="text-red-700">{liveCheckResult.apiCheck.error}</p>
                )}
              </div>
            </div>
          ) : (
            <div dir="ltr" className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span>
                Target:{' '}
                <code className="font-mono text-slate-900">{liveCheckResult.targetUrl}</code>
              </span>
              {liveCheckResult.serverInfo && (
                <span>
                  Server:{' '}
                  <code className="font-mono text-slate-900">
                    {String(liveCheckResult.serverInfo.name || 'coolify-mcp')}
                    {liveCheckResult.serverInfo.version
                      ? ` v${String(liveCheckResult.serverInfo.version)}`
                      : ''}
                  </code>
                </span>
              )}
            </div>
          )}

          {liveCheckResult.error && !liveCheckResult.mcpCheck && (
            <div className="px-5 py-2.5 border-t border-red-200 bg-red-50 text-xs text-red-800">
              {liveCheckResult.error}
            </div>
          )}
        </section>
      )}

      {/* OAuth2 Token & Auth Mode Bar */}
      <section
        aria-label={t('mcpClientLabel')}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-end gap-4">
          <div className="flex-1 min-w-0">
            <label
              htmlFor="mcp-test-client-select"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              {t('mcpClientLabel')}
            </label>
            <select
              id="mcp-test-client-select"
              value={selectedClientId}
              onChange={(e) => handleClientSelectChange(e.target.value)}
              disabled={clients.length === 0}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              {clients.length === 0 ? (
                <option value="">{t('noClientsTitle')}</option>
              ) : (
                clients.map((c) => (
                  <option key={c.clientId} value={c.clientId}>
                    {c.name} ({c.clientId})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex-1 min-w-0">
            <label
              htmlFor="mcp-bearer-token-input"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              {t('mcpBearerLabel')}
            </label>
            <input
              id="mcp-bearer-token-input"
              type="text"
              dir="ltr"
              value={sendUnauthenticated ? '' : bearerToken}
              disabled={sendUnauthenticated}
              onChange={(e) => {
                setBearerToken(e.target.value);
                persistBearerTokenForSession(e.target.value);
                setTokenMeta(null);
              }}
              placeholder={
                sendUnauthenticated
                  ? t('mcpUnauthOn')
                  : 'at_...'
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void mintOAuthToken()}
              disabled={mintingToken || !effectiveClient}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {mintingToken ? t('mcpMintingBtn') : t('mcpMintBtn')}
            </button>

            <button
              type="button"
              onClick={() => setSendUnauthenticated((prev) => !prev)}
              className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sendUnauthenticated
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {sendUnauthenticated ? t('mcpUnauthOn') : t('mcpTestGateBtn')}
            </button>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap cursor-pointer">
              <input
                type="checkbox"
                checked={saveBearerToken}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setSaveBearerToken(enabled);
                  if (!selectedClientId) return;
                  try {
                    const key = `mcp_bearer_token:${selectedClientId}`;
                    if (enabled && bearerToken.trim()) {
                      sessionStorage.setItem(key, bearerToken.trim());
                    } else if (!enabled) {
                      sessionStorage.removeItem(key);
                    }
                  } catch {
                    setAuthError('Browser session storage is unavailable.');
                  }
                }}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
              />
              {t('mcpSaveSessionLabel')}
            </label>
          </div>
        </div>

        {(tokenMeta || bearerToken || authError) && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            {authError ? (
              <div className="flex items-center gap-2 text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{authError}</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-slate-600">
                <span className="font-medium text-emerald-700">
                  {sendUnauthenticated
                    ? locale === 'ar'
                      ? 'إرسال الطلبات بدون ترويسة التفويض'
                      : 'Sending requests without Authorization header'
                    : locale === 'ar'
                      ? 'رمز OAuth2 جاهز'
                      : 'OAuth2 Bearer Ready'}
                </span>
                {!sendUnauthenticated && bearerToken && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <code dir="ltr" className="font-mono text-slate-900">
                      {maskSecret(bearerToken)}
                    </code>
                  </>
                )}
                {tokenMeta && !sendUnauthenticated && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span>{tokenMeta.clientName}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <code dir="ltr" className="font-mono text-slate-700">{tokenMeta.scope}</code>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Protocol Verification Strip */}
      <section
        aria-label={t('mcpRunSuiteBtn')}
        className="bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x rtl:divide-x-reverse divide-slate-200"
      >
        {protocolChecks.map((check) => (
          <div key={check.id} className="p-4 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-500">{checkLabelMap[check.id] || check.label}</span>
              {check.latencyMs !== undefined && (
                <span dir="ltr" className="font-mono tabular-nums text-slate-400">
                  {check.latencyMs}ms
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-sm font-semibold">
              {check.status === 'pass' && (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">{check.detail}</span>
                </>
              )}
              {check.status === 'fail' && (
                <>
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span className="text-red-700">{check.detail}</span>
                </>
              )}
              {check.status === 'idle' && (
                <span className="text-slate-500 font-normal text-xs">
                  {locale === 'ar' ? 'في انتظار الفحص' : check.detail}
                </span>
              )}
            </div>
          </div>
        ))}
      </section>

      {/* Two-Column Interactive Protocol Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Tools / Resources / Raw JSON-RPC */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label={t('mcpTabTools')}
              className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
            >
              {(
                [
                  { id: 'tools', label: `${t('mcpTabTools')} (${discoveredTools.length})` },
                  { id: 'resources', label: `${t('mcpTabResources')} (${discoveredResources.length})` },
                  { id: 'raw', label: t('mcpTabRaw') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={explorerTab === tab.id}
                  onClick={() => setExplorerTab(tab.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    explorerTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {explorerTab !== 'raw' && (
              <button
                type="button"
                onClick={
                  explorerTab === 'tools'
                    ? () => void handleDiscoverTools()
                    : () => void handleDiscoverResources()
                }
                disabled={executingRpc}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${executingRpc ? 'animate-spin' : ''}`} />
                {explorerTab === 'tools' ? t('mcpListTools') : t('mcpListResources')}
              </button>
            )}
          </div>

          {/* Tools Explorer */}
          {explorerTab === 'tools' && (
            <div className="divide-y divide-slate-200">
              {discoveredTools.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-sm text-slate-600">
                    {t('mcpDiscoverToolsPrompt')}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleDiscoverTools()}
                    disabled={executingRpc}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {t('mcpDiscoverToolsBtn')}
                  </button>
                </div>
              ) : (
                <>
                  <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                    {discoveredTools.map((tool) => {
                      const isActive = tool.name === selectedToolName;
                      return (
                        <button
                          key={tool.name}
                          type="button"
                          onClick={() => handleSelectTool(tool)}
                          className={`w-full text-start px-4 py-3 transition-colors cursor-pointer ${
                            isActive ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <code dir="ltr" className="text-xs font-mono font-semibold text-slate-900">
                              {tool.name}
                            </code>
                            {isActive && (
                              <span className="text-[11px] font-medium text-indigo-600">
                                {locale === 'ar' ? 'محددة' : 'Selected'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                            {tool.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {selectedTool && (
                    <form onSubmit={handleCallSelectedTool} className="p-4 space-y-4">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          {locale === 'ar' ? 'معاملات الأداة' : 'Parameters for'}{' '}
                          <code dir="ltr" className="font-mono">{selectedTool.name}</code>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {selectedTool.description}
                        </p>
                      </div>

                      {toolFormError && (
                        <div className="flex items-center gap-2 p-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{toolFormError}</span>
                        </div>
                      )}

                      {Object.keys(selectedTool.inputSchema?.properties || {}).length === 0 ? (
                        <p className="text-xs text-slate-500">
                          {t('mcpNoArgs')}
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {Object.entries(selectedTool.inputSchema?.properties || {}).map(
                            ([key, prop]) => {
                              const isRequired =
                                selectedTool.inputSchema?.required?.includes(key) ?? false;
                              if (prop.type === 'boolean') {
                                return (
                                  <label
                                    key={key}
                                    className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={Boolean(toolArgDrafts[key])}
                                      onChange={(e) =>
                                        setToolArgDrafts((prev) => ({
                                          ...prev,
                                          [key]: e.target.checked,
                                        }))
                                      }
                                      className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-600"
                                    />
                                    <div>
                                      <span dir="ltr" className="font-mono font-medium text-slate-900">
                                        {key}
                                      </span>
                                      {prop.description && (
                                        <p className="text-slate-500 mt-0.5">
                                          {prop.description}
                                        </p>
                                      )}
                                    </div>
                                  </label>
                                );
                              }

                              return (
                                <div key={key}>
                                  <label
                                    htmlFor={`tool-arg-${key}`}
                                    className="block text-xs font-medium text-slate-800 mb-1"
                                  >
                                    <code dir="ltr" className="font-mono">{key}</code>
                                    {isRequired && (
                                      <span className="text-red-600 ms-1">*</span>
                                    )}
                                  </label>
                                  <input
                                    id={`tool-arg-${key}`}
                                    type="text"
                                    dir="ltr"
                                    value={String(toolArgDrafts[key] ?? '')}
                                    onChange={(e) =>
                                      setToolArgDrafts((prev) => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    placeholder={prop.description || key}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                                  />
                                </div>
                              );
                            }
                          )}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={executingRpc}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {executingRpc ? t('mcpExecBusy') : `${t('mcpExecBtn')}: ${selectedTool.name}`}
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          )}

          {/* Resources Explorer */}
          {explorerTab === 'resources' && (
            <div className="divide-y divide-slate-200">
              {discoveredResources.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-sm text-slate-600">
                    {t('mcpDiscoverResourcesPrompt')}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleDiscoverResources()}
                    disabled={executingRpc}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {t('mcpDiscoverResourcesBtn')}
                  </button>
                </div>
              ) : (
                <>
                  <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                    {discoveredResources.map((resItem) => {
                      const isActive = resItem.uri === selectedResourceUri;
                      return (
                        <button
                          key={resItem.uri}
                          type="button"
                          onClick={() => setSelectedResourceUri(resItem.uri)}
                          className={`w-full text-start px-4 py-3 transition-colors cursor-pointer ${
                            isActive ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {resItem.name}
                            </span>
                            <span dir="ltr" className="text-[11px] font-mono text-slate-500">
                              {resItem.mimeType}
                            </span>
                          </div>
                          <code dir="ltr" className="block text-[11px] font-mono text-indigo-700 mt-0.5 truncate">
                            {resItem.uri}
                          </code>
                          <p className="text-xs text-slate-500 mt-1">
                            {resItem.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {selectedResourceUri && (
                    <div className="p-4 space-y-3">
                      <div className="text-xs text-slate-600">
                        {locale === 'ar' ? 'المعرّف المحدد:' : 'Selected URI:'}{' '}
                        <code dir="ltr" className="font-mono text-slate-900 break-all">
                          {selectedResourceUri}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleReadSelectedResource()}
                        disabled={executingRpc}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {executingRpc ? t('mcpReadingResource') : t('mcpReadResourceBtn')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Raw JSON-RPC */}
          {explorerTab === 'raw' && (
            <form onSubmit={handleSendRawRpc} className="p-4 space-y-4">
              <div dir="ltr" className="flex flex-wrap gap-1.5">
                {[
                  { method: 'initialize', params: '{"protocolVersion":"2024-11-05","capabilities":{}}' },
                  { method: 'tools/list', params: '{}' },
                  { method: 'resources/list', params: '{}' },
                  { method: 'resources/read', params: '{"uri":"coolify://servers"}' },
                ].map((preset) => (
                  <button
                    key={preset.method}
                    type="button"
                    onClick={() => {
                      setRawMethod(preset.method);
                      setRawParamsText(preset.params);
                      setRawError(null);
                    }}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-mono text-slate-700 cursor-pointer whitespace-nowrap"
                  >
                    {preset.method}
                  </button>
                ))}
              </div>

              {rawError && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{rawError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="raw-rpc-method"
                  className="block text-xs font-medium text-slate-800 mb-1"
                >
                  {t('mcpRawMethodLabel')}
                </label>
                <input
                  id="raw-rpc-method"
                  type="text"
                  dir="ltr"
                  value={rawMethod}
                  onChange={(e) => setRawMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div>
                <label
                  htmlFor="raw-rpc-params"
                  className="block text-xs font-medium text-slate-800 mb-1"
                >
                  {t('mcpRawParamsLabel')}
                </label>
                <textarea
                  id="raw-rpc-params"
                  rows={5}
                  dir="ltr"
                  value={rawParamsText}
                  onChange={(e) => setRawParamsText(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <button
                type="submit"
                disabled={executingRpc}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <Terminal className="w-3.5 h-3.5" />
                {executingRpc ? t('mcpSendingRawBtn') : t('mcpSendRawBtn')}
              </button>
            </form>
          )}
        </section>

        {/* Right Column: Live JSON-RPC Request & Response Inspector */}
        <section
          aria-label={t('mcpWireTitle')}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="font-semibold text-slate-900">{t('mcpWireTitle')}</span>
              {activeTrace && (
                <div dir="ltr" className="inline-flex items-center gap-2">
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <code className="font-mono text-slate-700">{activeTrace.method}</code>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span
                    className={`font-mono font-medium tabular-nums ${
                      activeTrace.ok ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    HTTP {activeTrace.httpStatus} {activeTrace.ok ? 'OK' : 'Rejected'}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {activeTrace.latencyMs}ms
                  </span>
                </div>
              )}
            </div>

            {activeTrace && (
              <button
                type="button"
                onClick={() => handleCopy(activeTrace.responsePayload, 'rpc_response')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === 'rpc_response' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'rpc_response' ? t('copied') : t('mcpCopyResponse')}
              </button>
            )}
          </div>

          {!activeTrace ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">
                {t('mcpNoTracesTitle')}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {t('mcpNoTracesDesc')}
              </p>
            </div>
          ) : (
            <div className="p-4 space-y-4">
              {rpcTraces.length > 1 && (
                <div dir="ltr" className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-100">
                  {rpcTraces.map((trace) => (
                    <button
                      key={trace.id}
                      type="button"
                      onClick={() => setActiveTraceId(trace.id)}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono transition-colors whitespace-nowrap cursor-pointer ${
                        trace.id === activeTrace.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {trace.method} ({trace.httpStatus})
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-medium text-slate-700">{t('mcpReqEnvelope')}</span>
                  <span dir="ltr">
                    Auth:{' '}
                    <code className="font-mono text-slate-800">
                      {activeTrace.authMode === 'oauth2'
                        ? 'Authorization: Bearer at_...'
                        : 'None (Unauthenticated)'}
                    </code>
                  </span>
                </div>
                <pre dir="ltr" className="bg-slate-900 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto max-h-40">
                  {activeTrace.requestPayload}
                </pre>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-700">
                  {t('mcpResPayload')}
                </div>
                <pre
                  dir="ltr"
                  data-testid="mcp-response-payload"
                  className="bg-slate-900 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto max-h-96"
                >
                  {activeTrace.responsePayload}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
