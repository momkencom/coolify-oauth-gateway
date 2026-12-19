'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  X,
  Copy,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
  Play,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  ShieldAlert,
  Plus,
} from 'lucide-react';
import {
  ActiveTokenSummary,
  AVAILABLE_SCOPES,
  formatClientDate,
  formatUtcTimestamp,
  maskSecret,
  validateClientInput,
} from '@/lib/client-utils';
import { mcpTools } from '@/lib/mcp-catalog';
import { extractAuthorizationCode, generatePkcePair } from '@/lib/mcp-tester-utils';
import { ClientLifecycleStatus } from '@/types/coolify';
import { ClientWithTokenCount } from './RegisterClientModal';
import { useI18n } from './I18nProvider';

interface ClientDetailDrawerProps {
  client: ClientWithTokenCount | null;
  adminToken: string;
  onClose: () => void;
  onUpdated: (client: ClientWithTokenCount) => void;
  onDeleted: (clientId: string) => void;
  onTokensChanged?: () => void;
}

export default function ClientDetailDrawer({
  client,
  adminToken,
  onClose,
  onUpdated,
  onDeleted,
  onTokensChanged,
}: ClientDetailDrawerProps) {
  const { t, dir } = useI18n();
  const [name, setName] = useState(client?.name ?? '');
  const [description, setDescription] = useState(client?.description ?? '');
  const [redirectUrisText, setRedirectUrisText] = useState(
    client?.redirectUris.join('\n') ?? ''
  );
  const [scopes, setScopes] = useState<string[]>(client?.scopes ?? []);
  const [lifecycleStatus, setLifecycleStatus] = useState<ClientLifecycleStatus>(
    client?.status ?? 'active'
  );
  const [readOnlyMode, setReadOnlyMode] = useState<boolean>(
    Boolean(client?.readOnlyMode)
  );
  const [allowedTools, setAllowedTools] = useState<string[]>(
    Array.isArray(client?.allowedTools) ? client.allowedTools : []
  );
  const [customToolName, setCustomToolName] = useState('');
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState<string>(
    String(client?.rateLimitPerMinute ?? 0)
  );

  const [showSecret, setShowSecret] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Active tokens management state
  const [activeTokens, setActiveTokens] = useState<ActiveTokenSummary[]>([]);
  const [revokingTokenId, setRevokingTokenId] = useState<string | null>(null);
  const [revokingAllTokens, setRevokingAllTokens] = useState(false);

  // Handshake verification state
  const [testingHandshake, setTestingHandshake] = useState(false);
  const [handshakeResult, setHandshakeResult] = useState<{
    ok: boolean;
    summary: string;
    payload?: string;
  } | null>(null);

  const activeClientId = client?.clientId ?? '';

  useEffect(() => {
    let cancelled = false;
    if (!activeClientId || !adminToken) return;
    fetch(`/api/audit?clientId=${encodeURIComponent(activeClientId)}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.activeTokens)) {
          setActiveTokens(data.activeTokens);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeClientId, adminToken]);

  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => 'https://coolify.example.com'
  );

  if (!client) return null;

  const builtInToolNames = mcpTools.map((tool) => tool.name);
  const allToolOptions = [...new Set([...builtInToolNames, ...allowedTools])];

  const handleCopy = (value: string, field: string) => {
    navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const toggleScope = (scopeId: string) => {
    setScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((s) => s !== scopeId) : [...prev, scopeId]
    );
  };

  const toggleAllowedTool = (toolName: string) => {
    setAllowedTools((prev) =>
      prev.includes(toolName) ? prev.filter((item) => item !== toolName) : [...prev, toolName]
    );
  };

  const handleAddCustomTool = () => {
    const cleaned = customToolName.trim();
    if (!cleaned) return;
    setAllowedTools((prev) => (prev.includes(cleaned) ? prev : [...prev, cleaned]));
    setCustomToolName('');
  };

  const handleSaveChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveNotice(null);

    const validation = validateClientInput({
      name,
      description,
      redirectUrisText,
      scopes,
      grants: client.grants,
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const res = await fetch(`/api/clients/${client.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name,
          description,
          redirectUris: validation.parsedRedirectUris,
          scopes,
          status: lifecycleStatus,
          readOnlyMode,
          allowedTools,
          rateLimitPerMinute:
            rateLimitPerMinute.trim() === '' ? 0 : Number(rateLimitPerMinute.trim()),
        }),
      });
      const data = await res.json();
      if (res.ok && data.client) {
        onUpdated(data.client);
        setRateLimitPerMinute(String(data.client.rateLimitPerMinute ?? 0));
        setSaveNotice(t('drawerSavedMsg'));
      } else if (data.errors) {
        setErrors(data.errors);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRotateSecret = async () => {
    setRotating(true);
    setSaveNotice(null);
    try {
      const res = await fetch(`/api/clients/${client.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ action: 'rotate_secret' }),
      });
      const data = await res.json();
      if (res.ok && data.client) {
        onUpdated(data.client);
        setShowSecret(true);
        setSaveNotice(t('drawerRotatedMsg'));
      }
    } finally {
      setRotating(false);
    }
  };

  const handleRevokeClient = async () => {
    setRevoking(true);
    try {
      const res = await fetch(`/api/clients/${client.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      });
      if (res.ok) {
        onDeleted(client.id);
        onClose();
      }
    } finally {
      setRevoking(false);
    }
  };

  const handleVerifyHandshake = async () => {
    setTestingHandshake(true);
    setHandshakeResult(null);
    try {
      if (!client.grants.includes('authorization_code')) {
        setHandshakeResult({
          ok: false,
          summary: 'This client does not have the authorization_code grant enabled.',
        });
        return;
      }

      const targetRedirectUri = client.redirectUris[0];
      if (!targetRedirectUri) {
        setHandshakeResult({
          ok: false,
          summary: 'Register at least one redirect URI before verifying this client.',
        });
        return;
      }

      // 1. Confirm unauthenticated / non-OAuth2 request is rejected with 401
      const unauthRes = await fetch('/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', id: 0 }),
      });

      if (unauthRes.status !== 401) {
        setHandshakeResult({
          ok: false,
          summary: `Expected 401 OAuth2 rejection for unauthenticated request, got ${unauthRes.status}.`,
        });
        return;
      }

      // 2. Obtain Gateway OAuth2 authorization code (with PKCE) & exchange for Bearer token
      const pkce = await generatePkcePair();
      const requestedScope = (client.scopes.length > 0 ? client.scopes : scopes).join(' ');
      const authRes = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          clientId: client.clientId,
          redirectUri: targetRedirectUri,
          scope: requestedScope,
          codeChallenge: pkce.codeChallenge,
          codeChallengeMethod: pkce.codeChallengeMethod,
        }),
      });
      const authData = await authRes.json();
      const authorizationCode = extractAuthorizationCode(authData);
      if (!authRes.ok || !authorizationCode) {
        setHandshakeResult({
          ok: false,
          summary:
            authData.error_description ||
            authData.error ||
            'Authorization code grant failed for this client.',
        });
        return;
      }

      const tokenRes = await fetch('/api/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: client.clientId,
          ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
          code: authorizationCode,
          redirect_uri: targetRedirectUri,
          code_verifier: pkce.codeVerifier,
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        setHandshakeResult({
          ok: false,
          summary: tokenData.error_description || tokenData.error || 'Token exchange failed.',
        });
        return;
      }

      // 3. Call /mcp using the Gateway OAuth2 Bearer token
      const mcpRes = await fetch('/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${tokenData.access_token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/list',
          id: 1,
        }),
      });
      const rawMcpText = await mcpRes.text();
      let mcpData: { result?: { tools?: unknown[] }; error?: { message?: string } } | null = null;
      try {
        mcpData = JSON.parse(rawMcpText) as {
          result?: { tools?: unknown[] };
          error?: { message?: string };
        };
      } catch {
        mcpData = null;
      }
      const toolCount = Array.isArray(mcpData?.result?.tools) ? mcpData.result.tools.length : 0;
      const gatewayRejectedAuth = mcpRes.status === 401;
      const scopeDenied = mcpRes.status === 403;
      const ok = mcpRes.status === 200 || mcpRes.status === 502;

      const summary =
        mcpRes.status === 200
          ? `OAuth2-only enforcement verified: unauthenticated blocked (401), PKCE token issued & accepted (${toolCount} MCP tools discovered).`
          : mcpRes.status === 502
          ? 'OAuth2-only enforcement verified: unauthenticated blocked (401), PKCE token issued & forwarded to upstream MCP (502 upstream unreachable).'
          : scopeDenied
          ? `OAuth2 token issued, but client scopes (${tokenData.scope || 'none'}) lack coolify:read or mcp:execute for MCP tools/list (403).`
          : gatewayRejectedAuth
          ? `OAuth2 token was rejected by /mcp (401): ${mcpData?.error?.message || 'Unauthorized'}.`
          : `OAuth2 token issued & accepted by gateway, upstream MCP responded with HTTP ${mcpRes.status}.`;

      setHandshakeResult({
        ok,
        summary,
        payload: JSON.stringify(
          {
            unauthenticated_gate_status: unauthRes.status,
            authorization_grant: 'pkce_s256_ok',
            token_type: tokenData.token_type,
            pkce_method: pkce.codeChallengeMethod,
            scope: tokenData.scope,
            gateway_status: mcpRes.status,
            mcp_tools_discovered: toolCount,
          },
          null,
          2
        ),
      });

      const refreshRes = await fetch(`/api/audit?clientId=${encodeURIComponent(client.clientId)}`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (refreshRes.ok) {
        const refreshData = await refreshRes.json();
        if (Array.isArray(refreshData.activeTokens)) {
          setActiveTokens(refreshData.activeTokens);
          onUpdated({ ...client, activeTokenCount: refreshData.activeTokens.length });
        }
      }
      onTokensChanged?.();
    } catch {
      setHandshakeResult({
        ok: false,
        summary: 'Network error while verifying OAuth2-only gateway handshake.',
      });
    } finally {
      setTestingHandshake(false);
    }
  };

  const handleRevokeSingleToken = async (tokenId: string) => {
    setRevokingTokenId(tokenId);
    setSaveNotice(null);
    try {
      const res = await fetch('/api/tokens/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ tokenId, clientId: client.clientId }),
      });
      const data = await res.json();
      if (res.ok) {
        const remaining = Array.isArray(data.activeTokens) ? data.activeTokens : [];
        setActiveTokens(remaining);
        onUpdated({ ...client, activeTokenCount: remaining.length });
        onTokensChanged?.();
        setSaveNotice(t('drawerTokenRevokedMsg'));
      }
    } finally {
      setRevokingTokenId(null);
    }
  };

  const handleRevokeAllClientTokens = async () => {
    setRevokingAllTokens(true);
    setSaveNotice(null);
    try {
      const res = await fetch('/api/tokens/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ clientId: client.clientId }),
      });
      const data = await res.json();
      if (res.ok) {
        setActiveTokens([]);
        onUpdated({ ...client, activeTokenCount: 0 });
        onTokensChanged?.();
        setSaveNotice(
          `Revoked ${data.revokedCount ?? 0} active token session${data.revokedCount === 1 ? '' : 's'} for this client.`
        );
      }
    } finally {
      setRevokingAllTokens(false);
    }
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        coolify: {
          url: `${origin}/mcp`,
          apiBaseUrl: `${origin}/api/{path}`,
          oauth2: {
            discoveryUrl: `${origin}/.well-known/oauth-authorization-server`,
            clientId: client.clientId,
            authorizationUrl: `${origin}/api/oauth/authorize`,
            tokenUrl: `${origin}/api/oauth/token`,
            scopes,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-client-title"
    >
      <div className="bg-white w-full max-w-2xl h-full border-s border-slate-200 shadow-2xl flex flex-col">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="drawer-client-title" className="text-lg font-semibold text-slate-900 truncate">
              {client.name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {client.isTrusted ? t('verifiedPartner') : t('customApp')} · {t('drawerCreatedPrefix')}{' '}
              {formatClientDate(client.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('drawerClose')}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          {saveNotice && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{saveNotice}</span>
            </div>
          )}

          {/* Credentials & Secret Rotation */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">{t('drawerCredentials')}</h3>
              <button
                type="button"
                onClick={handleRotateSecret}
                disabled={rotating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                {t('drawerRotateSecret')}
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 bg-slate-50/50">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-500">{t('clientIdLabel')}</span>
                <div className="flex items-center gap-2 min-w-0">
                  <code dir="ltr" className="text-xs font-mono text-slate-900 truncate">
                    {client.clientId}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(client.clientId, 'drawer_id')}
                    aria-label="Copy Client ID"
                    className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-white transition-colors cursor-pointer"
                  >
                    {copiedField === 'drawer_id' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-500">{t('clientSecretLabel')}</span>
                {client.clientSecret ? (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <code dir="ltr" className="text-xs font-mono text-slate-900 truncate">
                      {showSecret ? client.clientSecret : maskSecret(client.clientSecret)}
                    </code>
                    <button
                      type="button"
                      onClick={() => setShowSecret((prev) => !prev)}
                      aria-label={showSecret ? 'Hide Client Secret' : 'Reveal Client Secret'}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-white transition-colors cursor-pointer"
                    >
                      {showSecret ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(client.clientSecret, 'drawer_secret')}
                      aria-label="Copy Client Secret"
                      className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-white transition-colors cursor-pointer"
                    >
                      {copiedField === 'drawer_secret' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <span className="text-xs font-mono text-slate-500">
                    {t('drawerPublicClientHint')}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Active Token Sessions */}
          <section className="space-y-3 pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {t('drawerActiveSessionsTitle')} ({activeTokens.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('drawerActiveSessionsDesc')}
                </p>
              </div>
              {activeTokens.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRevokeAllClientTokens()}
                  disabled={revokingAllTokens}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-xs font-medium text-red-600 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {revokingAllTokens ? t('drawerRevokingAll') : t('drawerRevokeAll')}
                </button>
              )}
            </div>

            {activeTokens.length === 0 ? (
              <div className="border border-slate-200 rounded-xl px-4 py-3.5 bg-slate-50/50 flex items-center gap-2.5 text-xs text-slate-500">
                <KeyRound className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{t('drawerNoActiveTokens')}</span>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 bg-slate-50/50">
                {activeTokens.map((tok) => (
                  <div key={tok.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div dir="ltr" className="font-mono text-slate-900 truncate">
                        {tok.maskedAccessToken}
                      </div>
                      <div dir="ltr" className="font-mono text-[11px] text-slate-500 truncate">
                        Scopes: {tok.scopes.join(', ')}
                      </div>
                      <div dir="ltr" className="font-mono tabular-nums text-[11px] text-slate-400">
                        Issued {formatUtcTimestamp(tok.createdAt)} · Expires {formatUtcTimestamp(tok.expiresAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeSingleToken(tok.id)}
                      disabled={revokingTokenId === tok.id}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-red-200 hover:bg-red-50 text-red-600 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {revokingTokenId === tok.id ? t('revoking') : t('revokeBtn')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Connection Verification */}
          <section className="space-y-3 pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {t('drawerCheckTitle')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('drawerCheckDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleVerifyHandshake}
                disabled={testingHandshake}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {testingHandshake ? t('drawerVerifyingBtn') : t('drawerVerifyBtn')}
              </button>
            </div>

            {handshakeResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                  handshakeResult.ok
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  {handshakeResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <span>{handshakeResult.summary}</span>
                </div>
                {handshakeResult.payload && (
                  <pre dir="ltr" className="bg-slate-900 text-slate-100 p-3 rounded-lg font-mono text-[11px] overflow-x-auto">
                    {handshakeResult.payload}
                  </pre>
                )}
              </div>
            )}
          </section>

          {/* MCP & OAuth2 Integration Snippet */}
          <section className="space-y-3 pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {t('drawerManifestTitle')}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('drawerManifestDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(mcpSnippet, 'drawer_snippet')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
              >
                {copiedField === 'drawer_snippet' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedField === 'drawer_snippet' ? t('copied') : t('drawerCopyJson')}
              </button>
            </div>
            <pre dir="ltr" className="bg-slate-900 text-slate-100 p-4 rounded-xl text-xs font-mono overflow-x-auto">
              {mcpSnippet}
            </pre>
          </section>

          {/* Editable Settings, Lifecycle & Safety Guardrails Form */}
          <form onSubmit={handleSaveChanges} noValidate className="space-y-5 pt-6 border-t border-slate-200">
            {/* Lifecycle & Guardrails Block */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-4">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {t('drawerLifecycleTitle')}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('drawerLifecycleDesc')}
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-client-status"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  {t('drawerStatusLabel')}
                </label>
                <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
                  {(
                    [
                      { id: 'active', label: t('clientStatusActive') },
                      { id: 'paused', label: t('clientStatusPaused') },
                      { id: 'quarantined', label: t('clientStatusQuarantined') },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`client-status-option-${item.id}`}
                      onClick={() => setLifecycleStatus(item.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        lifecycleStatus === item.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="client-readonly-toggle"
                  checked={readOnlyMode}
                  onChange={(e) => setReadOnlyMode(e.target.checked)}
                  className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-600"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-900">
                    {t('drawerReadOnlyLabel')}
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {t('drawerReadOnlyDesc')}
                  </p>
                </div>
              </label>

              <div>
                <label
                  htmlFor="edit-client-rate-limit"
                  className="block text-xs font-semibold text-slate-900 mb-1"
                >
                  {t('drawerRateLimitLabel')}
                </label>
                <input
                  id="edit-client-rate-limit"
                  type="number"
                  min={0}
                  max={10000}
                  dir="ltr"
                  value={rateLimitPerMinute}
                  onChange={(e) => setRateLimitPerMinute(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <p className="mt-1 text-[11px] text-slate-500">{t('drawerRateLimitHint')}</p>
                {errors.rateLimitPerMinute && (
                  <p className="text-xs text-red-600 mt-1">{errors.rateLimitPerMinute}</p>
                )}
              </div>

              <div className="space-y-2">
                <div>
                  <span className="block text-xs font-semibold text-slate-900">
                    {t('drawerAllowlistLabel')}
                  </span>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {t('drawerAllowlistDesc')}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {allToolOptions.map((toolName) => (
                    <label
                      key={toolName}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer text-xs font-mono text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={allowedTools.includes(toolName)}
                        onChange={() => toggleAllowedTool(toolName)}
                        className="rounded text-indigo-600 focus:ring-indigo-600"
                      />
                      <span dir="ltr" className="truncate">{toolName}</span>
                    </label>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={customToolName}
                    onChange={(e) => setCustomToolName(e.target.value)}
                    placeholder={t('drawerAllowlistCustomPlaceholder')}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomTool}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('drawerAllowlistAddBtn')}
                  </button>
                </div>
              </div>
            </div>

            <h3 className="text-sm font-semibold text-slate-900">{t('drawerSettingsTitle')}</h3>

            <div>
              <label htmlFor="edit-client-name" className="block text-xs font-medium text-slate-700 mb-1">
                {t('drawerNameLabel')}
              </label>
              <input
                id="edit-client-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name}</p>}
            </div>

            <div>
              <label htmlFor="edit-client-desc" className="block text-xs font-medium text-slate-700 mb-1">
                {t('drawerDescLabel')}
              </label>
              <textarea
                id="edit-client-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div>
              <label htmlFor="edit-client-redirects" className="block text-xs font-medium text-slate-700 mb-1">
                {t('drawerRedirectsLabel')}
              </label>
              <textarea
                id="edit-client-redirects"
                rows={2}
                dir="ltr"
                value={redirectUrisText}
                onChange={(e) => setRedirectUrisText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              {errors.redirectUris && (
                <p className="text-xs text-red-600 mt-1">{errors.redirectUris}</p>
              )}
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-2">
                {t('drawerScopesLabel')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {AVAILABLE_SCOPES.map((s) => (
                  <label
                    key={s.id}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs font-mono text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={scopes.includes(s.id)}
                      onChange={() => toggleScope(s.id)}
                      className="rounded text-indigo-600 focus:ring-indigo-600"
                    />
                    <span dir="ltr">{s.label}</span>
                  </label>
                ))}
              </div>
              {errors.scopes && <p className="text-xs text-red-600 mt-1">{errors.scopes}</p>}
            </div>

            <div className="flex items-center justify-between pt-2">
              {!confirmRevoke ? (
                <button
                  type="button"
                  onClick={() => setConfirmRevoke(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('drawerRevokeClient')}
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRevokeClient}
                    disabled={revoking}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer"
                  >
                    {revoking ? t('revoking') : t('drawerConfirmRevoke')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRevoke(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    {t('drawerKeepBtn')}
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                data-testid="save-client-changes-btn"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
              >
                {saving ? t('drawerSavingBtn') : t('drawerSaveBtn')}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
