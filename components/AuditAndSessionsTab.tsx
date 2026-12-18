'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshCw,
  Search,
  CheckCircle2,
  ShieldAlert,
  AlertCircle,
  KeyRound,
  Trash2,
  Activity,
  Download,
} from 'lucide-react';
import { AuditLog } from '@/types/coolify';
import { ActiveTokenSummary, formatUtcTimestamp } from '@/lib/client-utils';
import { auditLogsToCsv } from '@/lib/security-policy';
import { ClientWithTokenCount } from './RegisterClientModal';
import { useI18n } from './I18nProvider';

interface AuditAndSessionsTabProps {
  adminToken: string;
  clients: ClientWithTokenCount[];
  onTokensChanged?: () => void;
}

export default function AuditAndSessionsTab({
  adminToken,
  clients,
  onTokensChanged,
}: AuditAndSessionsTabProps) {
  const { t } = useI18n();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [activeTokens, setActiveTokens] = useState<ActiveTokenSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [selectedClientId, setSelectedClientId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'unauthorized' | 'error'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);

  const [revokingTokenId, setRevokingTokenId] = useState<string | null>(null);
  const [confirmRevokeAllClientId, setConfirmRevokeAllClientId] = useState<string | null>(null);
  const [revokingClientAll, setRevokingClientAll] = useState(false);

  const fetchAuditData = useCallback(async () => {
    if (!adminToken) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/audit', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) {
        setLoadError('Unable to load audit trail and active OAuth2 sessions.');
        return;
      }
      const data = await res.json();
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      setActiveTokens(Array.isArray(data.activeTokens) ? data.activeTokens : []);
    } catch {
      setLoadError('Network error while loading gateway audit data.');
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    let cancelled = false;
    if (!adminToken) return;

    fetch('/api/audit', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setLogs(Array.isArray(data.logs) ? data.logs : []);
          setActiveTokens(Array.isArray(data.activeTokens) ? data.activeTokens : []);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [adminToken]);

  useEffect(() => {
    if (!autoRefresh || !adminToken) return;
    const timer = setInterval(() => {
      fetch('/api/audit', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${adminToken}` },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data) {
            setLogs(Array.isArray(data.logs) ? data.logs : []);
            setActiveTokens(Array.isArray(data.activeTokens) ? data.activeTokens : []);
          }
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [autoRefresh, adminToken]);

  const handleRevokeToken = async (tokenId: string) => {
    setRevokingTokenId(tokenId);
    setActionNotice(null);
    setLoadError(null);
    try {
      const res = await fetch('/api/tokens/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ tokenId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error_description || 'Failed to revoke access token.');
        return;
      }
      setActionNotice('Revoked OAuth2 token session immediately.');
      await fetchAuditData();
      onTokensChanged?.();
    } catch {
      setLoadError('Network error while revoking token.');
    } finally {
      setRevokingTokenId(null);
    }
  };

  const handleRevokeAllForClient = async (clientId: string) => {
    setRevokingClientAll(true);
    setActionNotice(null);
    setLoadError(null);
    try {
      const res = await fetch('/api/tokens/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ clientId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error_description || 'Failed to revoke client sessions.');
        return;
      }
      setConfirmRevokeAllClientId(null);
      setActionNotice(
        `Revoked ${data.revokedCount ?? 0} active token session${data.revokedCount === 1 ? '' : 's'} for ${clientId}.`
      );
      await fetchAuditData();
      onTokensChanged?.();
    } catch {
      setLoadError('Network error while revoking client sessions.');
    } finally {
      setRevokingClientAll(false);
    }
  };

  const visibleTokens = activeTokens.filter((token) => {
    if (selectedClientId !== 'all' && token.clientId !== selectedClientId) {
      return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return [
      token.clientName,
      token.clientId,
      token.maskedAccessToken,
      ...token.scopes,
    ]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  const selectedClientRecord =
    selectedClientId === 'all'
      ? null
      : clients.find((c) => c.clientId === selectedClientId) || null;

  const visibleLogs = logs.filter((log) => {
    if (statusFilter !== 'all' && log.status !== statusFilter) {
      return false;
    }
    if (selectedClientId !== 'all') {
      const matchesClient =
        (selectedClientRecord && log.clientName === selectedClientRecord.name) ||
        log.details.includes(selectedClientId);
      if (!matchesClient) return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return [log.clientName, log.action, log.endpoint, log.details, log.status]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  const distinctClientsWithTokens = new Set(activeTokens.map((t) => t.clientId)).size;
  const deniedOrErrorCount = logs.filter(
    (l) => l.status === 'unauthorized' || l.status === 'error'
  ).length;

  const triggerDownload = (content: string, mimeType: string, extension: 'csv' | 'json') => {
    const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `coolify-audit-${dateStamp}.${extension}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    triggerDownload(auditLogsToCsv(visibleLogs), 'text/csv', 'csv');
  };

  const handleExportJson = () => {
    triggerDownload(JSON.stringify(visibleLogs, null, 2), 'application/json', 'json');
  };

  return (
    <div className="space-y-8" data-testid="audit-sessions-tab">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            {t('auditHeading')}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            {t('auditSubheading')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="export-audit-csv-btn"
            onClick={handleExportCsv}
            disabled={visibleLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {t('exportCsvBtn')}
          </button>

          <button
            type="button"
            data-testid="export-audit-json-btn"
            onClick={handleExportJson}
            disabled={visibleLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {t('exportJsonBtn')}
          </button>

          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              autoRefresh
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            {autoRefresh ? t('autoRefreshOn') : t('autoRefreshOff')}
          </button>

          <button
            type="button"
            onClick={() => void fetchAuditData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('refreshBtn')}
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <section
        aria-label="Audit and session metrics"
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('metricActiveSessions')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {activeTokens.length}
          </div>
        </div>
        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('metricConnectedClients')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {distinctClientsWithTokens}
          </div>
        </div>
        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('metricRecordedEvents')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {logs.length}
          </div>
        </div>
        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('metricDeniedEvents')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {deniedOrErrorCount}
          </div>
        </div>
      </section>

      {loadError && (
        <div className="bg-white border border-red-200 rounded-xl p-4 flex items-center gap-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {actionNotice && (
        <div className="bg-white border border-emerald-200 rounded-xl p-4 flex items-center gap-2.5 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative w-full sm:max-w-sm">
            <label htmlFor="audit-search" className="sr-only">
              {t('searchAuditPlaceholder')}
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="audit-search"
              type="search"
              placeholder={t('searchAuditPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full ps-10 pe-4 py-2 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            />
          </div>

          <div className="w-full sm:w-64">
            <label htmlFor="audit-client-filter" className="sr-only">
              Filter by OAuth2 client
            </label>
            <select
              id="audit-client-filter"
              value={selectedClientId}
              onChange={(e) => {
                setSelectedClientId(e.target.value);
                setConfirmRevokeAllClientId(null);
              }}
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            >
              <option value="all">
                {t('allClientsFilter')} ({activeTokens.length})
              </option>
              {clients.map((client) => {
                const count = activeTokens.filter((tk) => tk.clientId === client.clientId).length;
                return (
                  <option key={client.id} value={client.clientId}>
                    {client.name} ({count})
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        <div
          role="group"
          aria-label="Filter audit logs by status"
          className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start lg:self-auto"
        >
          {(
            [
              { id: 'all', label: t('statusAll') },
              { id: 'success', label: t('statusSuccess') },
              { id: 'unauthorized', label: t('statusUnauthorized') },
              { id: 'error', label: t('statusErrors') },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active OAuth2 Token Sessions */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{t('activeTokensTitle')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{t('activeTokensDesc')}</p>
          </div>

          {selectedClientId !== 'all' && visibleTokens.length > 0 && (
            <div className="shrink-0">
              {confirmRevokeAllClientId === selectedClientId ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRevokeAllForClient(selectedClientId)}
                    disabled={revokingClientAll}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {revokingClientAll
                      ? t('revoking')
                      : `${t('confirmRevokeAll')} (${visibleTokens.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRevokeAllClientId(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t('cancelBtn')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRevokeAllClientId(selectedClientId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('revokeAllForClient')} ({visibleTokens.length})
                </button>
              )}
            </div>
          )}
        </div>

        {visibleTokens.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <KeyRound className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-slate-900">{t('noActiveTokensTitle')}</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">{t('noActiveTokensDesc')}</p>
          </div>
        ) : (
          <>
            <div className="hidden xl:block overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-6 text-start">{t('colClient')}</th>
                    <th className="py-3 px-4 text-start">{t('colTokens')}</th>
                    <th className="py-3 px-4 text-start">{t('colScopes')}</th>
                    <th className="py-3 px-4 text-start">{t('colIssued')}</th>
                    <th className="py-3 px-4 text-start">{t('colExpires')}</th>
                    <th className="py-3 px-6 text-end">{t('colAction')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {visibleTokens.map((token) => (
                    <tr key={token.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-6">
                        <div className="font-medium text-slate-900">{token.clientName}</div>
                        <div dir="ltr" className="font-mono text-[11px] text-slate-500">
                          {token.clientId}
                        </div>
                      </td>
                      <td dir="ltr" className="py-3.5 px-4 font-mono tabular-nums text-slate-700">
                        <div>AT: {token.maskedAccessToken}</div>
                        <div className="text-[11px] text-slate-500">
                          RT: {token.maskedRefreshToken || '—'}
                        </div>
                      </td>
                      <td dir="ltr" className="py-3.5 px-4">
                        <div className="font-mono text-[11px] text-slate-700 max-w-xs break-words">
                          {token.scopes.join(', ')}
                        </div>
                      </td>
                      <td
                        dir="ltr"
                        className="py-3.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap"
                      >
                        {formatUtcTimestamp(token.createdAt)}
                      </td>
                      <td
                        dir="ltr"
                        className="py-3.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap"
                      >
                        {formatUtcTimestamp(token.expiresAt)}
                      </td>
                      <td className="py-3.5 px-6 text-end">
                        <button
                          type="button"
                          onClick={() => void handleRevokeToken(token.id)}
                          disabled={revokingTokenId === token.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-red-600 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {revokingTokenId === token.id ? t('revoking') : t('revokeBtn')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="xl:hidden divide-y divide-slate-200">
              {visibleTokens.map((token) => (
                <div key={token.id} className="p-4 sm:p-5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{token.clientName}</div>
                      <div dir="ltr" className="font-mono text-[11px] text-slate-500 truncate">
                        {token.clientId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeToken(token.id)}
                      disabled={revokingTokenId === token.id}
                      className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {revokingTokenId === token.id ? t('revoking') : t('revokeBtn')}
                    </button>
                  </div>
                  <div dir="ltr" className="font-mono text-[11px] text-slate-700">
                    AT: {token.maskedAccessToken} · RT: {token.maskedRefreshToken || '—'}
                  </div>
                  <div dir="ltr" className="font-mono text-[11px] text-slate-600">
                    {token.scopes.join(', ')}
                  </div>
                  <div dir="ltr" className="font-mono tabular-nums text-[11px] text-slate-500">
                    {formatUtcTimestamp(token.createdAt)} → {formatUtcTimestamp(token.expiresAt)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Live Security Audit Trail */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{t('auditTrailTitle')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{t('auditTrailDesc')}</p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
            {visibleLogs.length} {t('eventsShownSuffix')}
          </span>
        </div>

        {visibleLogs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-900">{t('noAuditEventsTitle')}</p>
            <p className="text-xs text-slate-500">{t('noAuditEventsDesc')}</p>
          </div>
        ) : (
          <>
            <div className="hidden xl:block overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-6 text-start">{t('colStatus')}</th>
                    <th className="py-3 px-4 text-start">{t('colTimestamp')}</th>
                    <th className="py-3 px-4 text-start">{t('colActor')}</th>
                    <th className="py-3 px-4 text-start">{t('colAction')}</th>
                    <th className="py-3 px-4 text-start">{t('colEndpoint')}</th>
                    <th className="py-3 px-6 text-start">{t('colDetails')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {visibleLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3.5 px-6 whitespace-nowrap">
                        {log.status === 'success' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            {t('statusLabelSuccess')}
                          </span>
                        ) : log.status === 'unauthorized' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                            <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            {t('statusLabelUnauthorized')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
                            <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            {t('statusLabelError')}
                          </span>
                        )}
                      </td>
                      <td
                        dir="ltr"
                        className="py-3.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap"
                      >
                        {formatUtcTimestamp(log.timestamp)}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900">
                        {log.clientName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-800 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td
                        dir="ltr"
                        className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap"
                      >
                        {log.endpoint}
                      </td>
                      <td className="py-3.5 px-6 text-slate-600 leading-relaxed max-w-md">
                        {log.details}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="xl:hidden divide-y divide-slate-200">
              {visibleLogs.map((log) => (
                <div key={log.id} className="p-4 sm:p-5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{log.action}</span>
                    <span
                      className={`font-medium ${
                        log.status === 'success'
                          ? 'text-emerald-700'
                          : log.status === 'unauthorized'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {log.status === 'success'
                        ? t('statusLabelSuccess')
                        : log.status === 'unauthorized'
                        ? t('statusLabelUnauthorized')
                        : t('statusLabelError')}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {log.clientName} · <span dir="ltr">{log.endpoint}</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{log.details}</p>
                  <div dir="ltr" className="font-mono tabular-nums text-[11px] text-slate-400">
                    {formatUtcTimestamp(log.timestamp)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
