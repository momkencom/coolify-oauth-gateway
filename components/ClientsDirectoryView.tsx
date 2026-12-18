'use client';

import React, { useState } from 'react';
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
  PauseCircle,
  PlayCircle,
  ShieldCheck,
} from 'lucide-react';
import {
  filterOAuthClients,
  formatClientDate,
  maskSecret,
} from '@/lib/client-utils';
import { ClientWithTokenCount } from './RegisterClientModal';
import ClientDetailDrawer from './ClientDetailDrawer';
import { useGatewayConsole } from './EnterpriseConsoleShell';
import { useI18n } from './I18nProvider';

export default function ClientsDirectoryView() {
  const {
    adminToken,
    clients,
    setClients,
    clientsLoading,
    clientsError,
    fetchClients,
    lockGateway,
    openRegisterModal,
  } = useGatewayConsole();
  const { t } = useI18n();

  const [searchQuery, setSearchQuery] = useState('');
  const [trustFilter, setTrustFilter] = useState<'all' | 'verified' | 'custom'>('all');
  const [selectedClient, setSelectedClient] = useState<ClientWithTokenCount | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const toggleRevealSecret = (clientId: string) => {
    setRevealedSecrets((prev) => ({ ...prev, [clientId]: !prev[clientId] }));
  };

  const handleQuickStatusChange = async (
    client: ClientWithTokenCount,
    nextStatus: 'active' | 'paused'
  ) => {
    if (!adminToken) return;
    setUpdatingStatusId(client.id);
    try {
      const res = await fetch(`/api/clients/${client.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.status === 401) {
        lockGateway();
        return;
      }
      const data = await res.json();
      if (res.ok && data.client) {
        setClients((prev) => prev.map((c) => (c.id === client.id ? data.client : c)));
        if (selectedClient?.id === client.id) {
          setSelectedClient(data.client);
        }
      }
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleDeleteClient = async (id: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/clients/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        lockGateway();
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
      // ignore transient delete error
    }
  };

  const filteredClients = filterOAuthClients(clients, searchQuery, trustFilter);
  const verifiedCount = clients.filter((c) => c.isTrusted).length;
  const totalActiveTokens = clients.reduce((sum, c) => sum + (c.activeTokenCount ?? 0), 0);

  return (
    <div className="space-y-8" data-testid="clients-directory-view">
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            {t('clientsHeading')}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            {t('clientsSubheading')}
          </p>
        </div>

        <button
          type="button"
          onClick={openRegisterModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>{t('registerClientCta')}</span>
        </button>
      </div>

      {/* Summary Strip */}
      <section
        aria-label="OAuth2 integration summary"
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('kpiAuthorizedClients')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {clients.length}
          </div>
        </div>

        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('kpiVerifiedPartners')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {verifiedCount}
          </div>
        </div>

        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('kpiActiveTokens')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {totalActiveTokens}
          </div>
        </div>

        <div className="bg-white p-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500">MCP Endpoint</div>
            <div dir="ltr" className="mt-1.5 text-sm font-mono font-medium text-slate-900 truncate">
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
            {t('searchClientsPlaceholder')}
          </label>
          <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="client-search"
            type="search"
            placeholder={t('searchClientsPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full ps-10 pe-4 py-2 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
          />
        </div>

        <div
          role="group"
          aria-label="Filter clients by trust level"
          className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto"
        >
          {(
            [
              { id: 'all', label: t('filterAllClients') },
              { id: 'verified', label: t('filterVerifiedPartners') },
              { id: 'custom', label: t('filterCustomApps') },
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
      {clientsError && (
        <div className="bg-white border border-red-200 rounded-xl p-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm text-red-700">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{clientsError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchClients()}
            className="px-3.5 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer whitespace-nowrap"
          >
            {t('retryBtn')}
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {clientsLoading && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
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
      {!clientsLoading && !clientsError && filteredClients.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Shield className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-slate-900">
              {clients.length === 0 ? t('noClientsTitle') : t('noClientsMatchTitle')}
            </h2>
            <p className="text-sm text-slate-500">
              {clients.length === 0 ? t('noClientsBody') : t('noClientsMatchBody')}
            </p>
          </div>
          <div className="pt-2">
            {clients.length === 0 ? (
              <button
                type="button"
                onClick={openRegisterModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {t('registerClientCta')}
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
                {t('resetFilters')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Clients Grid */}
      {!clientsLoading && !clientsError && filteredClients.length > 0 && (
        <div
          data-testid="oauth-clients-grid"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6"
        >
          {filteredClients.map((client) => {
            const isRevealed = Boolean(revealedSecrets[client.id]);
            const isConfirmingDelete = confirmDeleteId === client.id;
            const activeCount = client.activeTokenCount ?? 0;
            const lifecycleStatus = client.status ?? 'active';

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
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        <span
                          className={
                            client.isTrusted ? 'text-emerald-700 font-medium' : 'text-slate-600'
                          }
                        >
                          {client.isTrusted ? t('verifiedPartner') : t('customApp')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            lifecycleStatus === 'active'
                              ? 'text-emerald-700 font-medium'
                              : lifecycleStatus === 'paused'
                              ? 'text-amber-700 font-medium'
                              : 'text-red-700 font-medium'
                          }
                        >
                          {lifecycleStatus === 'paused'
                            ? t('clientStatusPaused')
                            : lifecycleStatus === 'quarantined'
                            ? t('clientStatusQuarantined')
                            : t('clientStatusActive')}
                        </span>
                        {client.readOnlyMode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-indigo-700 font-medium">
                              {t('readOnlyBadge')}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatClientDate(client.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handleQuickStatusChange(
                            client,
                            lifecycleStatus === 'active' ? 'paused' : 'active'
                          )
                        }
                        disabled={updatingStatusId === client.id}
                        title={
                          lifecycleStatus === 'active'
                            ? t('pauseClientAction')
                            : lifecycleStatus === 'quarantined'
                            ? t('approveClientAction')
                            : t('activateClientAction')
                        }
                        aria-label={`${
                          lifecycleStatus === 'active'
                            ? t('pauseClientAction')
                            : lifecycleStatus === 'quarantined'
                            ? t('approveClientAction')
                            : t('activateClientAction')
                        } ${client.name}`}
                        className={`p-2 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                          lifecycleStatus === 'active'
                            ? 'text-slate-400 hover:text-amber-600 hover:bg-amber-50'
                            : 'text-amber-600 hover:text-emerald-700 hover:bg-emerald-50'
                        }`}
                      >
                        {lifecycleStatus === 'active' ? (
                          <PauseCircle className="w-4 h-4" />
                        ) : lifecycleStatus === 'quarantined' ? (
                          <ShieldCheck className="w-4 h-4" />
                        ) : (
                          <PlayCircle className="w-4 h-4" />
                        )}
                      </button>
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
                      <span className="text-red-800 font-medium">{t('revokeClientConfirm')}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDeleteClient(client.id)}
                          className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
                        >
                          {t('revokeConfirmBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1 rounded border border-red-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {t('cancelBtn')}
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-sm text-slate-600 leading-relaxed line-clamp-2">
                    {client.description}
                  </p>

                  <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">{t('clientIdLabel')}</span>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <code dir="ltr" className="font-mono text-slate-900 truncate">
                          {client.clientId}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopy(client.clientId, `${client.id}_id`)}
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
                      <span className="text-slate-500 shrink-0">{t('clientSecretLabel')}</span>
                      {client.clientSecret ? (
                        <div className="flex items-center gap-1 min-w-0">
                          <code dir="ltr" className="font-mono text-slate-900 truncate">
                            {isRevealed ? client.clientSecret : maskSecret(client.clientSecret)}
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
                            onClick={() => handleCopy(client.clientSecret, `${client.id}_sec`)}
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
                          {t('publicPkceLabel')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 min-w-0">
                      <span className="shrink-0">{t('redirectLabel')}:</span>
                      <code
                        dir="ltr"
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
                    <div dir="ltr" className="text-[11px] font-mono text-slate-600 leading-relaxed">
                      {client.scopes.join(' · ')}
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-500 tabular-nums">
                    {activeCount}{' '}
                    {activeCount === 1 ? t('activeTokenSingular') : t('activeTokenPlural')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedClient(client)}
                    className="font-medium text-indigo-600 hover:text-indigo-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t('manageTestAction')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {selectedClient && adminToken && (
        <ClientDetailDrawer
          key={selectedClient.id}
          client={selectedClient}
          adminToken={adminToken}
          onClose={() => setSelectedClient(null)}
          onUpdated={(updated) => {
            setClients((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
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
