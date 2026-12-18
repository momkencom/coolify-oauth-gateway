'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { UpstreamHealthResult } from '@/types/coolify';
import { useI18n } from './I18nProvider';

interface UpstreamHealthBannerProps {
  adminToken: string;
}

export default function UpstreamHealthBanner({ adminToken }: UpstreamHealthBannerProps) {
  const { t } = useI18n();
  const [health, setHealth] = useState<UpstreamHealthResult | null>(null);
  const [checking, setChecking] = useState(false);

  const runHealthCheck = useCallback(async () => {
    if (!adminToken) return;
    setChecking(true);
    try {
      const res = await fetch('/api/gateway/health', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.health) {
          setHealth(data.health as UpstreamHealthResult);
        }
      }
    } catch {
      // keep previous state on transient network error
    } finally {
      setChecking(false);
    }
  }, [adminToken]);

  useEffect(() => {
    let ignore = false;
    if (!adminToken) return;
    fetch('/api/gateway/health', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!ignore && data?.health) {
          setHealth(data.health as UpstreamHealthResult);
        }
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [adminToken]);

  const statusTone =
    !health || health.status === 'unconfigured'
      ? 'border-slate-200 bg-white text-slate-700'
      : health.status === 'healthy'
      ? 'border-emerald-200 bg-emerald-50/50 text-emerald-950'
      : health.status === 'degraded'
      ? 'border-amber-200 bg-amber-50/60 text-amber-950'
      : 'border-red-200 bg-red-50/60 text-red-950';

  const statusText = !health
    ? t('healthChecking')
    : health.status === 'healthy'
    ? t('healthHealthy')
    : health.status === 'degraded'
    ? t('healthDegraded')
    : health.status === 'unconfigured'
    ? t('healthUnconfigured')
    : t('healthUnreachable');

  return (
    <section
      aria-label={t('healthBannerTitle')}
      data-testid="upstream-health-banner"
      className={`border rounded-xl px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ${statusTone}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        {health?.status === 'healthy' ? (
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        ) : health?.status === 'degraded' ? (
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        ) : health?.status === 'unreachable' ? (
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
        ) : (
          <Activity className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
        )}

        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <span>{t('healthBannerTitle')}:</span>
            <span>{statusText}</span>
            {health?.latencyMs !== null && health?.latencyMs !== undefined && (
              <span dir="ltr" className="text-xs font-mono tabular-nums opacity-75">
                ({health.latencyMs}ms)
              </span>
            )}
          </div>

          {health && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs opacity-85">
              <span>
                {t('healthRestLabel')}:{' '}
                <strong className="font-medium">
                  {health.apiReachable ? t('healthReachable') : t('healthDown')}
                </strong>
                {health.apiStatus ? (
                  <span dir="ltr" className="font-mono ms-1">
                    ({health.apiStatus})
                  </span>
                ) : null}
              </span>
              <span>
                {t('healthMcpLabel')}:{' '}
                <strong className="font-medium">
                  {health.mcpReachable ? t('healthReachable') : t('healthDown')}
                </strong>
                {health.mcpStatus ? (
                  <span dir="ltr" className="font-mono ms-1">
                    ({health.mcpStatus})
                  </span>
                ) : null}
              </span>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => void runHealthCheck()}
        disabled={checking}
        data-testid="upstream-health-refresh-btn"
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
        <span>{checking ? t('healthChecking') : t('healthCheckNow')}</span>
      </button>
    </section>
  );
}
