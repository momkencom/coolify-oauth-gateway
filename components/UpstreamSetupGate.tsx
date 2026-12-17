'use client';

import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ArrowRight, AlertCircle } from 'lucide-react';
import {
  UpstreamConfigPublic,
  UpstreamTargetType,
  validateUpstreamConfig,
} from '@/lib/gateway-utils';

interface UpstreamSetupGateProps {
  initialTargetType?: UpstreamTargetType;
  initialTargetUrl?: string;
  onConfigured: (config: UpstreamConfigPublic) => void;
  onCancel?: () => void;
}

export default function UpstreamSetupGate({
  initialTargetType = 'coolify_api',
  initialTargetUrl = '',
  onConfigured,
  onCancel,
}: UpstreamSetupGateProps) {
  const [targetType, setTargetType] = useState<UpstreamTargetType>(initialTargetType);
  const [targetUrl, setTargetUrl] = useState(initialTargetUrl);
  const [apiToken, setApiToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const validation = validateUpstreamConfig({
      targetType,
      targetUrl,
      apiToken,
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);

    try {
      const res = await fetch('/api/gateway/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType,
          targetUrl: validation.normalizedUrl,
          apiToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.errors) {
          setErrors(data.errors);
        } else {
          setSubmitError('Could not save upstream configuration.');
        }
        return;
      }

      onConfigured(data.config);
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
            <span>Step 1 · Upstream Connection Required</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
            Connect Coolify API or MCP Server
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Provide your Coolify API URL or MCP Server URL with an API token. Once connected, this service becomes an{' '}
            <span className="font-semibold text-slate-900">OAuth2-only gateway</span>, permitting access exclusively to OAuth2-authenticated clients.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5 pt-2 border-t border-slate-100">
          {submitError && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Segmented Type Selector */}
          <div>
            <span className="block text-sm font-medium text-slate-800 mb-2">
              Upstream Service Type
            </span>
            <div
              role="group"
              aria-label="Upstream service type"
              className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg"
            >
              <button
                type="button"
                onClick={() => {
                  setTargetType('coolify_api');
                  setErrors({});
                }}
                className={`py-2 px-3 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  targetType === 'coolify_api'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Coolify API URL
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetType('mcp_server');
                  setErrors({});
                }}
                className={`py-2 px-3 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  targetType === 'mcp_server'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                MCP Server URL
              </button>
            </div>
          </div>

          {/* URL Input */}
          <div>
            <label htmlFor="upstream-url" className="block text-sm font-medium text-slate-800 mb-1.5">
              {targetType === 'coolify_api' ? 'Coolify API URL' : 'MCP Server URL'}
            </label>
            <input
              id="upstream-url"
              type="url"
              placeholder={
                targetType === 'coolify_api'
                  ? 'https://app.coolify.io/api/v1'
                  : 'https://mcp.yourdomain.com/mcp'
              }
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            />
            {errors.targetUrl && (
              <p className="text-xs text-red-600 mt-1">{errors.targetUrl}</p>
            )}
          </div>

          {/* API Token Input */}
          <div>
            <label htmlFor="upstream-token" className="block text-sm font-medium text-slate-800 mb-1.5">
              Upstream API Token
            </label>
            <div className="relative">
              <input
                id="upstream-token"
                type={showToken ? 'text' : 'password'}
                placeholder="Paste your Coolify API Bearer token"
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
              />
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? 'Hide API Token' : 'Show API Token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              Stored server-side only. Downstream AI clients authenticate exclusively via OAuth2 and never receive this token.
            </p>
            {errors.apiToken && (
              <p className="text-xs text-red-600 mt-1">{errors.apiToken}</p>
            )}
          </div>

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
