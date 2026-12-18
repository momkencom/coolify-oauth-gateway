'use client';

import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ArrowRight, AlertCircle, RefreshCw } from 'lucide-react';
import {
  UpstreamConfigPublic,
  UpstreamTargetType,
  isSafeUpstreamUrl,
  resolveUpstreamEndpoints,
  validateUpstreamConfig,
} from '@/lib/gateway-utils';

interface UpstreamSetupGateProps {
  initialTargetType?: UpstreamTargetType;
  initialTargetUrl?: string;
  requireApprovalKeySetup: boolean;
  adminToken?: string | null;
  onConfigured: (
    config: UpstreamConfigPublic,
    sessionToken?: string,
    envDraft?: {
      targetType: UpstreamTargetType;
      targetUrl: string;
      apiToken: string;
      approvalKey?: string;
    }
  ) => void;
  onCancel?: () => void;
}

export default function UpstreamSetupGate({
  initialTargetUrl = '',
  requireApprovalKeySetup,
  adminToken,
  onConfigured,
  onCancel,
}: UpstreamSetupGateProps) {
  const [targetUrl, setTargetUrl] = useState(initialTargetUrl);
  const [apiToken, setApiToken] = useState('');
  const [approvalKey, setApprovalKey] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const previewUrlCheck = targetUrl.trim() ? isSafeUpstreamUrl(targetUrl) : { valid: false };
  const previewEndpoints = previewUrlCheck.valid
    ? resolveUpstreamEndpoints(previewUrlCheck.normalized)
    : null;

  const handleGenerateEightDigits = () => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const digits = String(10000000 + (arr[0] % 90000000));
    setApprovalKey(digits);
    setShowKey(true);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.approvalKey;
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const validation = validateUpstreamConfig({
      targetUrl,
      apiToken,
    });

    const nextErrors: Record<string, string> = { ...validation.errors };
    if (requireApprovalKeySetup && !/^\d{8}$/.test(approvalKey.trim())) {
      nextErrors.approvalKey = 'Approval access key must be exactly 8 numeric digits.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);

    try {
      const endpoint = requireApprovalKeySetup
        ? '/api/auth/bootstrap'
        : '/api/gateway/config';

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (!requireApprovalKeySetup && adminToken) {
        headers.Authorization = `Bearer ${adminToken}`;
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          targetType: validation.resolvedTargetType,
          targetUrl: validation.normalizedUrl,
          apiToken,
          ...(requireApprovalKeySetup ? { approvalKey: approvalKey.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.errors) {
          setErrors(data.errors);
        } else {
          setSubmitError(data.error_description || 'Could not save upstream configuration.');
        }
        return;
      }

      onConfigured(data.config, data.sessionToken, {
        targetType: validation.resolvedTargetType,
        targetUrl: validation.normalizedUrl || targetUrl.trim(),
        apiToken: apiToken.trim(),
        approvalKey: requireApprovalKeySetup ? approvalKey.trim() : undefined,
      });
    } catch {
      setSubmitError('Network error while saving gateway configuration.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-6 sm:py-10">
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-indigo-600">
            <Lock className="w-3.5 h-3.5" />
            <span>
              {requireApprovalKeySetup
                ? 'OAuth2-Only Gateway · First-Time Setup'
                : 'Update Coolify Connection'}
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
            Connect Your Coolify Instance
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Enter your Coolify URL and API token once. Both <code className="font-mono text-slate-800">/api/*</code> (proxying real <code className="font-mono text-slate-800">/api</code>) and <code className="font-mono text-slate-800">/mcp</code> (proxying real <code className="font-mono text-slate-800">/mcp</code>) are enabled automatically with{' '}
            <span className="font-semibold text-slate-900">OAuth2-only authentication</span>.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5 pt-2 border-t border-slate-100">
          {submitError && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Unified Coolify URL Input */}
          <div>
            <label htmlFor="upstream-url" className="block text-sm font-medium text-slate-800 mb-1.5">
              Coolify URL
            </label>
            <input
              id="upstream-url"
              type="url"
              placeholder="https://coolify.yourdomain.com (or /api/v1, /mcp)"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            />
            {previewEndpoints ? (
              <p className="text-xs text-slate-500 mt-1.5 font-mono break-all">
                REST API: {previewEndpoints.apiRootUrl} · MCP: {previewEndpoints.mcpUrl}
              </p>
            ) : (
              <p className="text-xs text-slate-500 mt-1.5">
                Accepts your base Coolify URL, <code className="font-mono text-slate-700">/api/v1</code>, or <code className="font-mono text-slate-700">/mcp</code> — both API and MCP will be active.
              </p>
            )}
            {errors.targetUrl && (
              <p className="text-xs text-red-600 mt-1">{errors.targetUrl}</p>
            )}
          </div>

          {/* API Token Input */}
          <div>
            <label htmlFor="upstream-token" className="block text-sm font-medium text-slate-800 mb-1.5">
              Coolify API Token
            </label>
            <div className="relative">
              <input
                id="upstream-token"
                type={showToken ? 'text' : 'password'}
                dir="ltr"
                placeholder="Paste your Coolify API Bearer token"
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                className="w-full ps-3.5 pe-10 py-2.5 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
              />
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? 'Hide API Token' : 'Show API Token'}
                className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.apiToken && (
              <p className="text-xs text-red-600 mt-1">{errors.apiToken}</p>
            )}
          </div>

          {/* 8-Digit Approval Access Key (First-Run Setup) */}
          {requireApprovalKeySetup && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="setup-approval-key" className="block text-sm font-medium text-slate-800">
                  8-Digit Approval Access Key
                </label>
                <button
                  type="button"
                  onClick={handleGenerateEightDigits}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Generate 8 Digits
                </button>
              </div>
              <div className="relative">
                <input
                  id="setup-approval-key"
                  type={showKey ? 'text' : 'password'}
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={8}
                  placeholder="e.g. 48291037"
                  value={approvalKey}
                  onChange={(e) => setApprovalKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  className="w-full ps-3.5 pe-10 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 placeholder:text-slate-400 placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? 'Hide 8-digit key' : 'Show 8-digit key'}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-xs text-slate-500 mt-1.5">
                Single 8-digit PIN used to approve OAuth2 consent requests and unlock this gateway.
              </p>
              {errors.approvalKey && (
                <p className="text-xs text-red-600 mt-1">{errors.approvalKey}</p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>{submitting ? 'Activating...' : 'Activate OAuth2 Gateway'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
