'use client';

import React, { useState } from 'react';
import { Lock, ArrowRight, AlertCircle } from 'lucide-react';
import { UpstreamConfigPublic } from '@/lib/gateway-utils';

interface UnlockGatewayCardProps {
  config: UpstreamConfigPublic;
  onUnlocked: (sessionToken: string, config: UpstreamConfigPublic) => void;
}

export default function UnlockGatewayCard({
  config,
  onUnlocked,
}: UnlockGatewayCardProps) {
  const [approvalKey, setApprovalKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!/^\d{8}$/.test(approvalKey.trim())) {
      setError('Enter your 8-digit numeric approval access key.');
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
        setError(data.error_description || 'Invalid 8-digit approval access key.');
        return;
      }

      onUnlocked(data.sessionToken, data.config);
    } catch {
      setError('Network error while unlocking gateway.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto py-8 sm:py-14">
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
            <Lock className="w-3.5 h-3.5" />
            <span>
              OAuth2-Only Gateway Active ·{' '}
              {config.source === 'env' ? 'Loaded from .env' : 'Runtime Config'}
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Unlock Gateway Console
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Connected to{' '}
            <code className="font-mono text-slate-900">{config.targetUrl}</code>.
            Enter your 8-digit approval access key to manage OAuth2 clients and integrations.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 pt-2 border-t border-slate-100">
          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="unlock-approval-key" className="block text-sm font-medium text-slate-800 mb-1.5">
              8-Digit Approval Access Key
            </label>
            <input
              id="unlock-approval-key"
              type="password"
              inputMode="numeric"
              maxLength={8}
              placeholder="Enter 8 digits"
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
            <span>{submitting ? 'Verifying...' : 'Unlock OAuth2 Gateway'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
