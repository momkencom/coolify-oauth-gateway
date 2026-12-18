'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Activity,
  ArrowRightLeft,
  Terminal,
  Settings,
  Copy,
  Check,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  ShieldAlert,
  AlertCircle,
} from 'lucide-react';
import { AuditLog } from '@/types/coolify';
import { resolveUpstreamEndpoints } from '@/lib/gateway-utils';
import { formatUtcTimestamp } from '@/lib/client-utils';
import { useGatewayConsole } from './EnterpriseConsoleShell';
import { useI18n } from './I18nProvider';

export default function GatewayOverviewView() {
  const { gatewayConfig, adminToken, origin, clients } = useGatewayConsole();
  const { t, isRtl } = useI18n();
  const [recentLogs, setRecentLogs] = useState<AuditLog[]>([]);
  const [activeSessionsCount, setActiveSessionsCount] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
          setRecentLogs(Array.isArray(data.logs) ? data.logs.slice(0, 5) : []);
          if (Array.isArray(data.activeTokens)) {
            setActiveSessionsCount(data.activeTokens.length);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [adminToken]);

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const verifiedCount = clients.filter((c) => c.isTrusted).length;
  const fallbackTokens = clients.reduce((sum, c) => sum + (c.activeTokenCount ?? 0), 0);
  const totalActiveTokens = activeSessionsCount ?? fallbackTokens;
  const resolvedEndpoints = resolveUpstreamEndpoints(
    gatewayConfig.targetUrl,
    gatewayConfig.targetType
  );

  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  const endpointRows = [
    {
      id: 'rest',
      label: 'REST API Proxy',
      value: `${origin}/api/v1/*`,
      target: resolvedEndpoints.apiRootUrl ? `${resolvedEndpoints.apiRootUrl}/*` : '',
    },
    {
      id: 'mcp',
      label: 'MCP Server Endpoint',
      value: `${origin}/mcp`,
      target: resolvedEndpoints.mcpUrl || '',
    },
    {
      id: 'discovery',
      label: 'OAuth2 Discovery',
      value: `${origin}/.well-known/oauth-authorization-server`,
      target: '',
    },
  ];

  const moduleCards = [
    {
      href: '/clients',
      icon: ShieldCheck,
      title: t('cardClientsTitle'),
      desc: t('cardClientsDesc'),
      stat: `${clients.length}`,
    },
    {
      href: '/audit',
      icon: Activity,
      title: t('cardAuditTitle'),
      desc: t('cardAuditDesc'),
      stat: `${totalActiveTokens}`,
    },
    {
      href: '/simulator',
      icon: ArrowRightLeft,
      title: t('cardSimulatorTitle'),
      desc: t('cardSimulatorDesc'),
      stat: 'PKCE',
    },
    {
      href: '/mcp-tester',
      icon: Terminal,
      title: t('cardMcpTitle'),
      desc: t('cardMcpDesc'),
      stat: 'JSON-RPC',
    },
    {
      href: '/settings',
      icon: Settings,
      title: t('cardSettingsTitle'),
      desc: t('cardSettingsDesc'),
      stat: gatewayConfig.source === 'database' ? 'SQLite' : '.env',
    },
  ];

  return (
    <div className="space-y-8" data-testid="gateway-overview-view">
      {/* Page Intro */}
      <div className="max-w-3xl space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
          {t('overviewHeading')}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          {t('overviewSubheading')}
        </p>
      </div>

      {/* KPI Metric Strip */}
      <section
        aria-label="Gateway KPIs"
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('kpiAuthorizedClients')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {clients.length}
          </div>
        </div>

        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('kpiVerifiedPartners')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {verifiedCount}
          </div>
        </div>

        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('kpiActiveTokens')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {totalActiveTokens}
          </div>
        </div>

        <div className="bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t('kpiAuditEvents')}</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {recentLogs.length}
          </div>
        </div>
      </section>

      {/* Endpoints & Recent Activity Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">{t('endpointsPanelTitle')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{t('endpointsPanelDesc')}</p>
          </div>
          <div className="divide-y divide-slate-200 flex-1">
            {endpointRows.map((row) => (
              <div
                key={row.id}
                className="px-6 py-4 flex items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-medium text-slate-500">{row.label}</div>
                  <code
                    dir="ltr"
                    className="block text-xs sm:text-sm font-mono text-slate-900 truncate"
                  >
                    {row.value}
                  </code>
                  {row.target && (
                    <div
                      dir="ltr"
                      className="text-[11px] font-mono text-slate-500 truncate"
                    >
                      → {row.target}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(row.value, row.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === row.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === row.id ? t('copied') : t('copyUrl')}</span>
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">{t('recentAuditTitle')}</h2>
            <Link
              href="/audit"
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700 whitespace-nowrap shrink-0"
            >
              {t('viewAllEvents')}
            </Link>
          </div>
          {recentLogs.length === 0 ? (
            <div className="p-6 flex-1 flex items-center justify-center text-center text-xs text-slate-500 leading-relaxed">
              {t('recentAuditEmpty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 flex-1">
              {recentLogs.map((log) => (
                <div key={log.id} className="px-6 py-3.5 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 truncate">{log.action}</span>
                    {log.status === 'success' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        {t('statusLabelSuccess')}
                      </span>
                    ) : log.status === 'unauthorized' ? (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium shrink-0">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                        {t('statusLabelUnauthorized')}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-700 font-medium shrink-0">
                        <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                        {t('statusLabelError')}
                      </span>
                    )}
                  </div>
                  <div className="text-slate-600 truncate">
                    {log.clientName} · <code dir="ltr" className="font-mono">{log.endpoint}</code>
                  </div>
                  <div dir="ltr" className="font-mono tabular-nums text-[11px] text-slate-400">
                    {formatUtcTimestamp(log.timestamp)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Quick Navigation Modules */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{t('quickModulesTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('quickModulesDesc')}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {moduleCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.href}
                href={card.href}
                className="group bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-6 flex flex-col justify-between gap-5 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {card.stat}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-slate-900 group-hover:text-indigo-700 transition-colors">
                      {card.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {card.desc}
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 group-hover:text-indigo-700">
                  <span>{t('openWorkspace')}</span>
                  <ArrowIcon className="w-3.5 h-3.5" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
