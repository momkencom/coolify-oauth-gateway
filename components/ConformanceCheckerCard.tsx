'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Play,
  RefreshCw,
} from 'lucide-react';
import { ConformanceReport } from '@/lib/conformance-checker';
import { useI18n } from './I18nProvider';

interface ConformanceCheckerCardProps {
  adminToken: string;
}

export default function ConformanceCheckerCard({
  adminToken,
}: ConformanceCheckerCardProps) {
  const { t, dir } = useI18n();
  const [report, setReport] = useState<ConformanceReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runCheck = async () => {
    if (!adminToken) return;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/gateway/conformance', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error_description || data.error || `HTTP ${res.status}`);
      }
      setReport(data as ConformanceReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conformance check failed.');
    } finally {
      setRunning(false);
    }
  };

  const overallStyles =
    report?.summary.overall === 'pass'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
      : report?.summary.overall === 'warn'
        ? 'text-amber-700 bg-amber-50 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
        : 'text-red-700 bg-red-50 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800';

  return (
    <section
      dir={dir}
      data-testid="conformance-checker-card"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>{t('confTitle')}</span>
          </h2>
          <p className="text-xs text-slate-500">{t('confDesc')}</p>
        </div>

        <button
          type="button"
          onClick={runCheck}
          disabled={running || !adminToken}
          data-testid="run-conformance-btn"
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {running ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>{t('confRunningBtn')}</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" />
              <span>{report ? t('confRerunBtn') : t('confRunBtn')}</span>
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="m-5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!report && !error && (
        <div className="px-6 py-6 text-xs text-slate-500">{t('confEmptyHint')}</div>
      )}

      {report && (
        <div className="divide-y divide-slate-200">
          <div className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold tabular-nums ${overallStyles}`}
            >
              {report.summary.overall === 'pass' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : report.summary.overall === 'warn' ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : (
                <XCircle className="w-3.5 h-3.5" />
              )}
              <span>
                {report.summary.passed}/{report.summary.total} {t('confPassedLabel')}
              </span>
            </span>

            <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-600">
              <span>
                {report.summary.warnings} {t('confWarnLabel')}
              </span>
              <span className={report.summary.failed > 0 ? 'text-red-700 font-semibold' : ''}>
                {report.summary.failed} {t('confFailLabel')}
              </span>
            </div>
          </div>

          {report.checks.map((check) => (
            <div
              key={check.id}
              className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {check.status === 'pass' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : check.status === 'warn' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{t(check.labelKey)}</span>
                    <code dir="ltr" className="font-mono text-[11px] text-slate-500">
                      {check.endpoint}
                    </code>
                  </div>
                  <p className="text-slate-600 break-words">{check.detail}</p>
                </div>
              </div>

              <span
                dir="ltr"
                className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0 self-end sm:self-center"
              >
                {check.latencyMs}ms
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
