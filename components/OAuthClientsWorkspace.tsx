'use client';

import React, { useState, useCallback, useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  Plus,
  Search,
  Copy,
  Check,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Trash2,
  AlertCircle,
  Shield,
  Lock,
  FileCode2,
  KeyRound,
} from 'lucide-react';
import {
  filterOAuthClients,
  formatClientDate,
  maskSecret,
} from '@/lib/client-utils';
import { UpstreamConfigPublic, resolveUpstreamEndpoints } from '@/lib/gateway-utils';
import RegisterClientModal, { ClientWithTokenCount } from './RegisterClientModal';
import ClientDetailDrawer from './ClientDetailDrawer';
import UpstreamSetupGate from './UpstreamSetupGate';
import UnlockGatewayCard from './UnlockGatewayCard';
import McpProtocolTester from './McpProtocolTester';
import OAuthFlowSimulator from './OAuthFlowSimulator';
import AuditAndSessionsTab from './AuditAndSessionsTab';
import RotateApprovalKeyModal from './RotateApprovalKeyModal';

interface OAuthClientsWorkspaceProps {
  initialGatewayConfig: UpstreamConfigPublic;
}

const emptySubscribe = () => () => {};
const ADMIN_TOKEN_EVENT = 'coolify-admin-token-change';

function subscribeAdminToken(onStoreChange: () => void) {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(ADMIN_TOKEN_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(ADMIN_TOKEN_EVENT, onStoreChange);
  };
}

function getClientAdminToken(): string | null {
  try {
    return sessionStorage.getItem('coolify_admin_token') || null;
  } catch {
    return null;
  }
}

function getServerAdminToken(): string | null {
  return null;
}

function getClientOrigin(): string {
  return window.location.origin;
}

function getServerOrigin(): string {
  return 'https://your-gateway-host';
}

export default function OAuthClientsWorkspace({
  initialGatewayConfig,
}: OAuthClientsWorkspaceProps) {
  const [gatewayConfig, setGatewayConfig] = useState<UpstreamConfigPublic>(initialGatewayConfig);
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const adminToken = useSyncExternalStore(
    subscribeAdminToken,
    getClientAdminToken,
    getServerAdminToken
  );

  const setAdminToken = useCallback((token: string | null) => {
    try {
      if (token) sessionStorage.setItem('coolify_admin_token', token);
      else sessionStorage.removeItem('coolify_admin_token');
    } catch {
      // ignore sessionStorage errors
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(ADMIN_TOKEN_EVENT));
    }
  }, []);

  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<
    'clients' | 'audit_sessions' | 'oauth_simulator' | 'mcp_tester'
  >('clients');
  const [showEnvPanel, setShowEnvPanel] = useState(false);
  const [showRotateKeyModal, setShowRotateKeyModal] = useState(false);

  const [isEditingUpstream, setIsEditingUpstream] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const [clients, setClients] = useState<ClientWithTokenCount[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [trustFilter, setTrustFilter] = useState<'all' | 'verified' | 'custom'>('all');

  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [selectedClient, setSelectedClient] = useState<ClientWithTokenCount | null>(null);

  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fetchClients = useCallback(async (tokenOverride?: string | null) => {
    const token = tokenOverride ?? adminToken;
    if (!token) return;

    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/clients', {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.status === 401) {
        setAdminToken(null);
        setClients([]);
        return;
      }
      if (!res.ok) throw new Error('Failed to load clients');
      const data = await res.json();
      setClients(data.clients || []);
    } catch {
      setLoadError('Unable to load authorized OAuth2 clients.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, setAdminToken]);

  useEffect(() => {
    let ignore = false;
    if (adminToken) {
      fetch('/api/clients', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
        .then((res) => {
          if (res.status === 401) {
            setAdminToken(null);
            return null;
          }
          return res.json();
        })
        .then((data) => {
          if (!ignore && data?.clients) {
            setClients(data.clients);
          }
        })
        .catch(() => {});
    }
    return () => {
      ignore = true;
    };
  }, [adminToken, setAdminToken]);

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const toggleRevealSecret = (clientId: string) => {
    setRevealedSecrets((prev) => ({ ...prev, [clientId]: !prev[clientId] }));
  };

  const handleDeleteClient = async (id: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/clients/${id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      });
      if (res.status === 401) {
        setAdminToken(null);
        setClients([]);
        return;
      }
      if (res.ok) {
        setClients((prev) => prev.filter((c) => c.id !== id));
        setConfirmDeleteId(null);
        if (selectedClient?.id === id) {
          setSelectedClient(null);
        }
      }
    } catch {
      // Ignore transient delete errors
    }
  };

  const handleLockGateway = () => {
    setAdminToken(null);
    setActiveWorkspaceTab('clients');
    setShowEnvPanel(false);
    setShowRotateKeyModal(false);
    setClients([]);
    setSelectedClient(null);
    setShowRegisterModal(false);
    setIsEditingUpstream(false);
    setConfirmDisconnect(false);
  };

  const handleDisconnectGateway = async () => {
    if (!adminToken) return;
    setDisconnecting(true);
    try {
      const res = await fetch('/api/gateway/config', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      });
      if (res.status === 401) {
        handleLockGateway();
        return;
      }
      const data = await res.json();
      if (res.ok && data.config) {
        setGatewayConfig(data.config);
        setConfirmDisconnect(false);
        setIsEditingUpstream(false);
        setSelectedClient(null);
        setShowEnvPanel(false);
      }
    } finally {
      setDisconnecting(false);
    }
  };

  const filteredClients = filterOAuthClients(clients, searchQuery, trustFilter);
  const verifiedCount = clients.filter((c) => c.isTrusted).length;
  const totalActiveTokens = clients.reduce(
    (sum, c) => sum + (c.activeTokenCount ?? 0),
    0
  );

  const needsSetup =
    !gatewayConfig.configured ||
    !gatewayConfig.approvalKeyConfigured ||
    isEditingUpstream;
  const isUnlocked = Boolean(adminToken);
  const isWorkspaceVisible = mounted && !needsSetup && isUnlocked;
  const resolvedEndpoints = resolveUpstreamEndpoints(
    gatewayConfig.targetUrl,
    gatewayConfig.targetType
  );

  const origin = useSyncExternalStore(emptySubscribe, getClientOrigin, getServerOrigin);

  const envSnippetText = 'SQLITE_PATH=/data/oauth.sqlite\nDocker volume: coolify-oauth2-data:/data\nEncryption: AES-256-GCM';

  const discoveryUrl = `${origin}/.well-known/oauth-authorization-server`;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              Coolify
            </Link>
            <span className="hidden sm:inline text-slate-300 select-none" aria-hidden="true">
              /
            </span>
            <span className="hidden sm:inline text-sm font-medium text-slate-600 truncate">
              {gatewayConfig.configured && gatewayConfig.approvalKeyConfigured
                ? 'OAuth2-Only Gateway & AI Integrations'
                : 'OAuth2 Gateway Setup'}
            </span>
          </div>

          {isWorkspaceVisible && (
            <button
              type="button"
              onClick={() => setShowRegisterModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Register OAuth2 Client
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {!mounted ? (
          <div className="py-20 text-center text-sm text-slate-500">
            Loading gateway console...
          </div>
        ) : needsSetup ? (
          <UpstreamSetupGate
            initialTargetType={gatewayConfig.targetType ?? 'coolify_api'}
            initialTargetUrl={gatewayConfig.targetUrl ?? ''}
            requireApprovalKeySetup={!gatewayConfig.approvalKeyConfigured}
            adminToken={adminToken}
            onConfigured={(config, sessionToken) => {
              const activeToken = sessionToken ?? adminToken;
              setGatewayConfig(config);
              if (sessionToken) {
                setAdminToken(sessionToken);
              }
              setIsEditingUpstream(false);
              if (activeToken) {
                void fetchClients(activeToken);
              }
            }}
            onCancel={
              gatewayConfig.configured && gatewayConfig.approvalKeyConfigured && adminToken
                ? () => setIsEditingUpstream(false)
                : undefined
            }
          />
        ) : !isUnlocked ? (
          <UnlockGatewayCard
            config={gatewayConfig}
            onUnlocked={(sessionToken, config) => {
              setAdminToken(sessionToken);
              setGatewayConfig(config);
              void fetchClients(sessionToken);
            }}
          />
        ) : (
          <>
            {/* Active Upstream & OAuth2-Only Enforcement Bar */}
            <section
              aria-label="Active upstream gateway configuration"
              className="bg-white border border-slate-200 rounded-xl px-5 py-4 space-y-4"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-emerald-700">
                      OAuth2-Only Gateway Active
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-slate-600 font-medium">
                      REST API + MCP Active
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-slate-500">
                      {gatewayConfig.source === 'database' ? 'Storage: Encrypted SQLite' : 'Storage: Not configured'}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-500">
                      Token {gatewayConfig.maskedToken}
                    </span>
                  </div>
                  <div className="text-sm font-mono text-slate-900 truncate">
                    {gatewayConfig.targetUrl}
                  </div>
                  {resolvedEndpoints.baseUrl && (
                    <div className="text-xs font-mono text-slate-500 truncate">
                      {`/api/* → ${resolvedEndpoints.apiRootUrl}/* · /mcp → ${resolvedEndpoints.mcpUrl}`}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowEnvPanel((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    {showEnvPanel ? 'Hide storage details' : 'View storage details'}
                  </button>

                  {gatewayConfig.source !== 'env' && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDisconnect(false);
                        setIsEditingUpstream(true);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Change Upstream
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowRotateKeyModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Rotate Key
                  </button>

                  <button
                    type="button"
                    onClick={handleLockGateway}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Lock Gateway
                  </button>

                  {gatewayConfig.source !== 'env' && (
                    !confirmDisconnect ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDisconnect(true)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-xs font-medium text-red-600 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Disconnect
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleDisconnectGateway}
                          disabled={disconnecting}
                          className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {disconnecting ? 'Disconnecting...' : 'Confirm Disconnect'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDisconnect(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                    )
                  )}
                </div>
              </div>

              {showEnvPanel && (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="text-xs font-semibold text-slate-900">
                        Encrypted SQLite Storage
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {'Upstream URL, API token, approval key, OAuth clients, tokens, and signing secret are encrypted and stored in the persistent SQLite database. The Docker volume preserves the database and its encryption key across container restarts.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(envSnippetText, 'env_snippet')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                    >
                      {copiedKey === 'env_snippet' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedKey === 'env_snippet' ? 'Copied storage info' : 'Copy storage info'}
                    </button>
                  </div>

                  <pre className="bg-slate-900 text-slate-100 p-3.5 rounded-lg text-xs font-mono overflow-x-auto">
                    {envSnippetText}
                  </pre>

                  <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-medium text-slate-700 shrink-0">OAuth2 Discovery:</span>
                      <code className="font-mono text-slate-900 truncate">{discoveryUrl}</code>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(discoveryUrl, 'discovery_url')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedKey === 'discovery_url' ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      Copy URL
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Workspace View Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div
                role="tablist"
                aria-label="Gateway workspace view"
                className="inline-flex flex-wrap sm:flex-nowrap items-center p-1 bg-slate-200/70 rounded-lg self-start max-w-full overflow-x-auto"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeWorkspaceTab === 'clients'}
                  onClick={() => setActiveWorkspaceTab('clients')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeWorkspaceTab === 'clients'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  OAuth2 Clients ({clients.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  data-testid="tab-audit-sessions"
                  aria-selected={activeWorkspaceTab === 'audit_sessions'}
                  onClick={() => setActiveWorkspaceTab('audit_sessions')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeWorkspaceTab === 'audit_sessions'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Audit & Sessions
                </button>
                <button
                  type="button"
                  role="tab"
                  data-testid="tab-oauth-simulator"
                  aria-selected={activeWorkspaceTab === 'oauth_simulator'}
                  onClick={() => setActiveWorkspaceTab('oauth_simulator')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeWorkspaceTab === 'oauth_simulator'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  OAuth2 Flow Simulator
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeWorkspaceTab === 'mcp_tester'}
                  onClick={() => setActiveWorkspaceTab('mcp_tester')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeWorkspaceTab === 'mcp_tester'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  MCP Protocol Tester
                </button>
              </div>

              <div className="text-xs text-slate-500">
                Active Mode:{' '}
                <span className="font-medium text-slate-700">
                  Dual Mode (REST API + MCP)
                </span>
              </div>
            </div>

            {activeWorkspaceTab === 'audit_sessions' && adminToken ? (
              <AuditAndSessionsTab
                adminToken={adminToken}
                clients={clients}
                onTokensChanged={() => void fetchClients()}
              />
            ) : activeWorkspaceTab === 'oauth_simulator' && adminToken ? (
              <OAuthFlowSimulator
                adminToken={adminToken}
                clients={clients}
                origin={origin}
                onTokensChanged={() => void fetchClients()}
                onRegisterClient={() => setShowRegisterModal(true)}
              />
            ) : activeWorkspaceTab === 'mcp_tester' && adminToken ? (
              <McpProtocolTester
                adminToken={adminToken}
                clients={clients}
                upstreamType={gatewayConfig.targetType}
                upstreamUrl={gatewayConfig.targetUrl}
                onTokensChanged={() => void fetchClients()}
              />
            ) : (
              <>
                {/* Page Heading */}
                <div className="max-w-3xl space-y-2">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                    OAuth2 Clients & AI Integrations
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                    Only OAuth2-authenticated clients (ChatGPT, Claude, Cursor) can access your Coolify REST API proxy (<code className="font-mono text-slate-800">/api/v1/*</code>) and MCP proxy (<code className="font-mono text-slate-800">/mcp</code>). Static tokens and unauthenticated requests are rejected.
                  </p>
                </div>

            {/* Summary Strip */}
            <section
              aria-label="OAuth2 integration summary"
              className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
            >
              <div className="p-5">
                <div className="text-xs font-medium text-slate-500">Authorized Clients</div>
                <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
                  {clients.length}
                </div>
              </div>

              <div className="p-5">
                <div className="text-xs font-medium text-slate-500">Verified Partners</div>
                <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
                  {verifiedCount}
                </div>
              </div>

              <div className="p-5">
                <div className="text-xs font-medium text-slate-500">Active Bearer Tokens</div>
                <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
                  {totalActiveTokens}
                </div>
              </div>

              <div className="p-5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-500">MCP Endpoint</div>
                  <div className="mt-1.5 text-sm font-mono font-medium text-slate-900 truncate">
                    /mcp
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('/mcp', 'summary_mcp')}
                  aria-label="Copy MCP Endpoint path"
                  className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-indigo-600 hover:border-indigo-200 transition-colors shrink-0 cursor-pointer"
                >
                  {copiedKey === 'summary_mcp' ? (
                    <Check className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </section>

            {/* Search & Segmented Filter Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="relative w-full sm:max-w-sm">
                <label htmlFor="client-search" className="sr-only">
                  Search OAuth2 clients
                </label>
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="client-search"
                  type="search"
                  placeholder="Search by name, client ID, or scope..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
                />
              </div>

              <div
                role="group"
                aria-label="Filter clients by trust level"
                className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto"
              >
                {(
                  [
                    { id: 'all', label: 'All Clients' },
                    { id: 'verified', label: 'Verified Partners' },
                    { id: 'custom', label: 'Custom Apps' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTrustFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      trustFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Error State */}
            {loadError && (
              <div className="bg-white border border-red-200 rounded-xl p-6 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 text-sm text-red-700">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <span>{loadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchClients()}
                  className="px-3.5 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Loading Skeleton */}
            {loading && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 animate-pulse"
                  >
                    <div className="h-5 w-2/3 bg-slate-200 rounded" />
                    <div className="h-3 w-1/2 bg-slate-100 rounded" />
                    <div className="h-10 w-full bg-slate-100 rounded" />
                    <div className="h-16 w-full bg-slate-100 rounded" />
                  </div>
                ))}
              </div>
            )}

            {/* Empty State */}
            {!loading && !loadError && filteredClients.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
                <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                  <Shield className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h2 className="text-base font-semibold text-slate-900">
                    {clients.length === 0
                      ? 'No OAuth2 clients registered'
                      : 'No matching AI clients found'}
                  </h2>
                  <p className="text-sm text-slate-500">
                    {clients.length === 0
                      ? 'Register ChatGPT, Claude Desktop, or a custom AI agent to issue OAuth2 credentials and MCP access.'
                      : 'Adjust your search query or trust filter to see registered integrations.'}
                  </p>
                </div>
                <div className="pt-2">
                  {clients.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowRegisterModal(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Register OAuth2 Client
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setTrustFilter('all');
                      }}
                      className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Clients Grid */}
            {!loading && !loadError && filteredClients.length > 0 && (
              <div
                data-testid="oauth-clients-grid"
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
              >
                {filteredClients.map((client) => {
                  const isRevealed = Boolean(revealedSecrets[client.id]);
                  const isConfirmingDelete = confirmDeleteId === client.id;

                  return (
                    <article
                      key={client.id}
                      data-testid="oauth-client-card"
                      className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between transition-colors hover:border-slate-300"
                    >
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h2 className="text-base font-semibold text-slate-900 truncate">
                              {client.name}
                            </h2>
                            <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap truncate">
                              <span
                                className={
                                  client.isTrusted
                                    ? 'text-emerald-700 font-medium'
                                    : 'text-slate-600'
                                }
                              >
                                {client.isTrusted ? 'Verified Partner' : 'Custom App'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>PKCE</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {formatClientDate(client.createdAt)}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setSelectedClient(client)}
                              aria-label={`Configure ${client.name}`}
                              className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-50 transition-colors cursor-pointer"
                            >
                              <SlidersHorizontal className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteId(isConfirmingDelete ? null : client.id)
                              }
                              aria-label={`Revoke ${client.name}`}
                              className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {isConfirmingDelete && (
                          <div className="py-2.5 px-3 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-2 text-xs">
                            <span className="text-red-800 font-medium">
                              Revoke client access?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteClient(client.id)}
                                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
                              >
                                Revoke
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1 rounded border border-red-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}

                        <p className="text-sm text-slate-600 leading-relaxed line-clamp-2">
                          {client.description}
                        </p>

                        <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 shrink-0">Client ID</span>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <code className="font-mono text-slate-900 truncate">
                                {client.clientId}
                              </code>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopy(client.clientId, `${client.id}_id`)
                                }
                                aria-label={`Copy Client ID for ${client.name}`}
                                className="p-1 text-slate-400 hover:text-indigo-600 transition-colors shrink-0 cursor-pointer"
                              >
                                {copiedKey === `${client.id}_id` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 shrink-0">Client Secret</span>
                            {client.clientSecret ? (
                              <div className="flex items-center gap-1 min-w-0">
                                <code className="font-mono text-slate-900 truncate">
                                  {isRevealed
                                    ? client.clientSecret
                                    : maskSecret(client.clientSecret)}
                                </code>
                                <button
                                  type="button"
                                  onClick={() => toggleRevealSecret(client.id)}
                                  aria-label={
                                    isRevealed
                                      ? `Hide Client Secret for ${client.name}`
                                      : `Reveal Client Secret for ${client.name}`
                                  }
                                  className="p-1 text-slate-400 hover:text-slate-700 transition-colors shrink-0 cursor-pointer"
                                >
                                  {isRevealed ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopy(client.clientSecret, `${client.id}_sec`)
                                  }
                                  aria-label={`Copy Client Secret for ${client.name}`}
                                  className="p-1 text-slate-400 hover:text-indigo-600 transition-colors shrink-0 cursor-pointer"
                                >
                                  {copiedKey === `${client.id}_sec` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            ) : (
                              <span className="font-mono text-slate-500 truncate">
                                Public (PKCE)
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-100 space-y-2.5">
                          <div className="flex items-center gap-1.5 text-xs text-slate-500 min-w-0">
                            <span className="shrink-0">Redirect:</span>
                            <code
                              title={client.redirectUris[0]}
                              className="font-mono text-slate-700 truncate"
                            >
                              {client.redirectUris[0]}
                            </code>
                            {client.redirectUris.length > 1 && (
                              <span className="text-slate-400 shrink-0 tabular-nums">
                                +{client.redirectUris.length - 1}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {client.scopes.map((scope) => (
                              <code
                                key={scope}
                                className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-mono"
                              >
                                {scope}
                              </code>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="mt-5 pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
                        <span className="text-slate-500 tabular-nums">
                          {client.activeTokenCount ?? 0} active{' '}
                          {(client.activeTokenCount ?? 0) === 1 ? 'token' : 'tokens'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedClient(client)}
                          className="font-medium text-indigo-600 hover:text-indigo-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Manage & Test Connection
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
              </>
            )}
          </>
        )}
      </main>

      {adminToken && (
        <RegisterClientModal
          isOpen={showRegisterModal}
          adminToken={adminToken}
          onClose={() => setShowRegisterModal(false)}
          onCreated={(newClient) => {
            setClients((prev) => [newClient, ...prev]);
          }}
        />
      )}

      {adminToken && (
        <RotateApprovalKeyModal
          isOpen={showRotateKeyModal}
          adminToken={adminToken}
          onClose={() => setShowRotateKeyModal(false)}
        />
      )}

      {selectedClient && adminToken && (
        <ClientDetailDrawer
          key={selectedClient.id}
          client={selectedClient}
          adminToken={adminToken}
          onClose={() => setSelectedClient(null)}
          onUpdated={(updated) => {
            setClients((prev) =>
              prev.map((c) => (c.id === updated.id ? updated : c))
            );
            setSelectedClient(updated);
          }}
          onDeleted={(deletedId) => {
            setClients((prev) => prev.filter((c) => c.id !== deletedId));
          }}
          onTokensChanged={() => void fetchClients()}
        />
      )}
    </div>
  );
}
