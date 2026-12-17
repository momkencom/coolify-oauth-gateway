'use client';

import React, { useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Lock, Shield, AlertCircle, CheckCircle2, ArrowRight } from 'lucide-react';

function OAuthConsentForm() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get('client_id') || '';
  const redirectUri = searchParams.get('redirect_uri') || '';
  const scope = searchParams.get('scope') || 'coolify:read mcp:execute';
  const state = searchParams.get('state') || '';
  const codeChallenge = searchParams.get('code_challenge') || undefined;
  const codeChallengeMethod = searchParams.get('code_challenge_method') || undefined;

  const [approvalKey, setApprovalKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [approvedRedirect, setApprovedRedirect] = useState<string | null>(null);

  const scopesList = scope.split(/\s+/).filter(Boolean);

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!/^\d{8}$/.test(approvalKey.trim())) {
      setError('Enter the 8-digit numeric approval access key.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          redirectUri,
          scope,
          state,
          codeChallenge,
          codeChallengeMethod,
          approvalKey: approvalKey.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error_description || 'Invalid 8-digit approval access key.');
        return;
      }

      setApprovedRedirect(data.redirectTo);
      if (typeof window !== 'undefined' && data.redirectTo) {
        window.location.assign(data.redirectTo);
      }
    } catch {
      setError('Network error while authorizing client.');
    } finally {
      setSubmitting(false);
    }
  };

  const isMissingParams = !clientId || !redirectUri;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/" className="text-base font-bold tracking-tight text-slate-900">
              Coolify
            </Link>
            <span className="text-slate-300" aria-hidden="true">/</span>
            <span className="text-sm font-medium text-slate-600">OAuth2 Authorization</span>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-indigo-600">
              <Shield className="w-4 h-4" />
              <span>Coolify OAuth2-Only Gateway</span>
            </div>
            <h1 className="text-xl font-bold text-slate-900">
              Approve AI Client Connection
            </h1>
            <p className="text-sm text-slate-600">
              Enter your 8-digit approval access key to authorize this OAuth2 client to access your Coolify gateway.
            </p>
          </div>

          {isMissingParams ? (
            <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Missing required OAuth2 query parameters (client_id and redirect_uri).</span>
            </div>
          ) : approvedRedirect ? (
            <div className="p-4 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Authorization approved. Redirecting back to client...</span>
              </div>
              <div className="font-mono break-all text-emerald-700">{approvedRedirect}</div>
            </div>
          ) : (
            <>
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 bg-slate-50/50 text-xs">
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-slate-500 font-medium">Client ID</span>
                  <code className="font-mono text-slate-900 truncate">{clientId}</code>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-slate-500 font-medium">Callback URI</span>
                  <code className="font-mono text-slate-900 truncate max-w-[260px]" title={redirectUri}>
                    {redirectUri}
                  </code>
                </div>
                <div className="px-4 py-3 space-y-1.5">
                  <span className="text-slate-500 font-medium block">Requested Scopes</span>
                  <div className="flex flex-wrap gap-1.5">
                    {scopesList.map((s) => (
                      <code key={s} className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-slate-800">
                        {s}
                      </code>
                    ))}
                  </div>
                </div>
              </div>

              <form onSubmit={handleApprove} noValidate className="space-y-4">
                {error && (
                  <div className="flex items-center gap-2 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div>
                  <label htmlFor="consent-approval-key" className="block text-sm font-medium text-slate-800 mb-1.5">
                    8-Digit Approval Access Key
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="consent-approval-key"
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      placeholder="12345678"
                      value={approvalKey}
                      onChange={(e) => setApprovalKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <Link
                    href="/"
                    className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors"
                  >
                    Deny
                  </Link>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <span>{submitting ? 'Approving...' : 'Approve & Issue Code'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default function OAuthAuthorizePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">Loading authorization request...</div>}>
      <OAuthConsentForm />
    </Suspense>
  );
}
