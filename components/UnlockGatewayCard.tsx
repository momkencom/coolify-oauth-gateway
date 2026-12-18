'use client';

import React, { useState } from 'react';
import { Lock, ArrowRight, ArrowLeft, AlertCircle } from 'lucide-react';
import { UpstreamConfigPublic } from '@/lib/gateway-utils';
import { useI18n } from './I18nProvider';

interface UnlockGatewayCardProps {
  config: UpstreamConfigPublic;
  onUnlocked: (sessionToken: string, config: UpstreamConfigPublic) => void;
}

export default function UnlockGatewayCard({
  config,
  onUnlocked,
}: UnlockGatewayCardProps) {
  const { t, isRtl } = useI18n();
  const [approvalKey, setApprovalKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!/^\d{8}$/.test(approvalKey.trim())) {
      setError(t('unlockInvalidFormat'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvalKey: approvalKey.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error_description || t('unlockBadKey'));
        return;
      }

      onUnlocked(data.sessionToken, data.config);
    } catch {
      setError(t('unlockNetworkError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto py-8 sm:py-16 px-4">
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {t('gatewayActiveLabel')} · {config.source === 'env' ? '.env' : t('storageEncryptedLabel')}
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
            {t('unlockTitle')}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {t('unlockSubtitlePrefix')}{' '}
            <code dir="ltr" className="font-mono text-slate-900 inline-block">
              {config.targetUrl}
            </code>
            . {t('unlockSubtitleSuffix')}
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 pt-4 border-t border-slate-100">
          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="unlock-approval-key" className="block text-sm font-medium text-slate-800 mb-1.5">
              {t('unlockKeyLabel')}
            </label>
            <input
              id="unlock-approval-key"
              type="password"
              inputMode="numeric"
              dir="ltr"
              maxLength={8}
              placeholder={t('unlockKeyPlaceholder')}
              value={approvalKey}
              onChange={(e) => setApprovalKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 placeholder:text-slate-400 placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
          >
            <span>{submitting ? t('unlockVerifying') : t('unlockButton')}</span>
            {isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
