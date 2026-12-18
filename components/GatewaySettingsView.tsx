'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Copy,
  Check,
  KeyRound,
  Server,
  ShieldAlert,
} from 'lucide-react';
import {
  isSafeUpstreamUrl,
  resolveUpstreamEndpoints,
  validateUpstreamConfig,
} from '@/lib/gateway-utils';
import { useGatewayConsole } from './EnterpriseConsoleShell';
import { useI18n } from './I18nProvider';

export default function GatewaySettingsView() {
  const router = useRouter();
  const { gatewayConfig, setGatewayConfig, adminToken, origin, lockGateway } = useGatewayConsole();
  const { t } = useI18n();

  // Upstream settings form
  const [targetUrl, setTargetUrl] = useState(gatewayConfig.targetUrl ?? '');
  const [apiToken, setApiToken] = useState('');
  const [showUpstreamToken, setShowUpstreamToken] = useState(false);
  const [savingUpstream, setSavingUpstream] = useState(false);
  const [upstreamError, setUpstreamError] = useState<string | null>(null);
  const [upstreamSaved, setUpstreamSaved] = useState(false);

  // Key rotation form
  const [currentKey, setCurrentKey] = useState('');
  const [newKey, setNewKey] = useState('');
  const [confirmNewKey, setConfirmNewKey] = useState('');
  const [showKeys, setShowKeys] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [keySuccess, setKeySuccess] = useState(false);

  // Disconnect confirmation
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  // Copy state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const previewUrlCheck = targetUrl.trim() ? isSafeUpstreamUrl(targetUrl) : { valid: false };
  const previewEndpoints = previewUrlCheck.valid
    ? resolveUpstreamEndpoints(previewUrlCheck.normalized)
    : null;

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSaveUpstream = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpstreamError(null);
    setUpstreamSaved(false);

    const validation = validateUpstreamConfig({
      targetUrl,
      apiToken,
    });
    if (!validation.valid) {
      const firstErr = Object.values(validation.errors)[0];
      setUpstreamError(firstErr || 'Invalid Coolify URL or API token.');
      return;
    }

    setSavingUpstream(true);
    try {
      const res = await fetch('/api/gateway/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          targetType: validation.resolvedTargetType,
          targetUrl: validation.normalizedUrl,
          apiToken: apiToken.trim(),
        }),
      });
      if (res.status === 401) {
        lockGateway();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setUpstreamError(data.error_description || 'Could not update upstream configuration.');
        return;
      }
      if (data.config) {
        setGatewayConfig(data.config);
      }
      setApiToken('');
      setUpstreamSaved(true);
    } catch {
      setUpstreamError('Network error while saving upstream configuration.');
    } finally {
      setSavingUpstream(false);
    }
  };

  const handleRotateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyError(null);
    setKeySuccess(false);

    if (!/^\d{8}$/.test(currentKey)) {
      setKeyError('Enter your current 8-digit approval access key.');
      return;
    }
    if (!/^\d{8}$/.test(newKey)) {
      setKeyError('New approval access key must be exactly 8 numeric digits.');
      return;
    }
    if (newKey !== confirmNewKey) {
      setKeyError('New key and confirmation do not match.');
      return;
    }
    if (newKey === currentKey) {
      setKeyError('New key must differ from your current key.');
      return;
    }

    setRotatingKey(true);
    try {
      const res = await fetch('/api/auth/rotate-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ currentKey, newKey }),
      });
      if (res.status === 401) {
        lockGateway();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setKeyError(data.error_description || 'Unable to rotate approval key.');
        return;
      }
      setCurrentKey('');
      setNewKey('');
      setConfirmNewKey('');
      setKeySuccess(true);
    } catch {
      setKeyError('Network error while rotating approval key.');
    } finally {
      setRotatingKey(false);
    }
  };

  const handleDisconnectGateway = async () => {
    setDisconnecting(true);
    try {
      const res = await fetch('/api/gateway/config', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        lockGateway();
        return;
      }
      const data = await res.json();
      if (res.ok && data.config) {
        setGatewayConfig(data.config);
        setConfirmDisconnect(false);
        router.push('/setup');
      }
    } finally {
      setDisconnecting(false);
    }
  };

  const discoveryEndpoints = [
    {
      id: 'as',
      label: 'RFC 8414 Authorization Server Metadata',
      url: `${origin}/.well-known/oauth-authorization-server`,
    },
    {
      id: 'pr',
      label: 'RFC 9728 Protected Resource (MCP)',
      url: `${origin}/.well-known/oauth-protected-resource/mcp`,
    },
    {
      id: 'reg',
      label: 'RFC 7591 Dynamic Client Registration',
      url: `${origin}/api/oauth/register`,
    },
    {
      id: 'mcp',
      label: 'OAuth2-Protected MCP Endpoint',
      url: `${origin}/mcp`,
    },
  ];

  return (
    <div className="space-y-8" data-testid="gateway-settings-view">
      <div className="max-w-3xl space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
          {t('settingsHeading')}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          {t('settingsSubheading')}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Upstream Coolify Connection Card */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Server className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">{t('settingsUpstreamTitle')}</h2>
              <p className="text-xs text-slate-500 mt-0.5">{t('settingsUpstreamDesc')}</p>
            </div>
          </div>

          <form onSubmit={handleSaveUpstream} noValidate className="p-6 space-y-4">
            {upstreamError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{upstreamError}</span>
              </div>
            )}
            {upstreamSaved && (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{t('settingsSavedNotice')}</span>
              </div>
            )}

            <div className="text-xs text-slate-500 flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <span>Active Masked Token</span>
              <code dir="ltr" className="font-mono text-slate-800">
                {gatewayConfig.maskedToken || '—'}
              </code>
            </div>

            <div>
              <label htmlFor="settings-upstream-url" className="block text-xs font-medium text-slate-700 mb-1.5">
                {t('settingsCoolifyUrl')}
              </label>
              <input
                id="settings-upstream-url"
                type="url"
                dir="ltr"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="https://coolify.yourdomain.com"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
              {previewEndpoints && (
                <p dir="ltr" className="mt-1.5 text-[11px] font-mono text-slate-500 break-all">
                  API: {previewEndpoints.apiRootUrl} · MCP: {previewEndpoints.mcpUrl}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="settings-upstream-token" className="block text-xs font-medium text-slate-700 mb-1.5">
                {t('settingsApiToken')}
              </label>
              <div className="relative">
                <input
                  id="settings-upstream-token"
                  type={showUpstreamToken ? 'text' : 'password'}
                  dir="ltr"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Paste Coolify API Bearer token"
                  className="w-full ps-3.5 pe-10 py-2.5 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <button
                  type="button"
                  onClick={() => setShowUpstreamToken((prev) => !prev)}
                  aria-label={showUpstreamToken ? 'Hide token' : 'Show token'}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showUpstreamToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={savingUpstream}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {savingUpstream ? t('settingsSaving') : t('settingsSaveUpstream')}
              </button>
            </div>
          </form>
        </section>

        {/* Rotate 8-Digit Approval Access Key Card */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">{t('settingsKeyTitle')}</h2>
              <p className="text-xs text-slate-500 mt-0.5">{t('settingsKeyDesc')}</p>
            </div>
          </div>

          <form onSubmit={handleRotateKey} noValidate className="p-6 space-y-4">
            {keyError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{keyError}</span>
              </div>
            )}
            {keySuccess && (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{t('settingsKeyRotated')}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowKeys((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                {showKeys ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showKeys ? 'Hide digits' : 'Show digits'}</span>
              </button>
            </div>

            <div>
              <label htmlFor="settings-current-key" className="block text-xs font-medium text-slate-700 mb-1">
                {t('settingsCurrentKey')}
              </label>
              <input
                id="settings-current-key"
                type={showKeys ? 'text' : 'password'}
                inputMode="numeric"
                dir="ltr"
                maxLength={8}
                placeholder="12345678"
                value={currentKey}
                onChange={(e) => setCurrentKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="settings-new-key" className="block text-xs font-medium text-slate-700 mb-1">
                  {t('settingsNewKey')}
                </label>
                <input
                  id="settings-new-key"
                  type={showKeys ? 'text' : 'password'}
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={8}
                  placeholder="87654321"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
              <div>
                <label htmlFor="settings-confirm-key" className="block text-xs font-medium text-slate-700 mb-1">
                  {t('settingsConfirmKey')}
                </label>
                <input
                  id="settings-confirm-key"
                  type={showKeys ? 'text' : 'password'}
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={8}
                  placeholder="87654321"
                  value={confirmNewKey}
                  onChange={(e) => setConfirmNewKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={rotatingKey}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {rotatingKey ? t('settingsUpdatingKey') : t('settingsUpdateKeyBtn')}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Discovery Endpoints */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">{t('settingsDiscoveryTitle')}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{t('settingsDiscoveryDesc')}</p>
        </div>
        <div className="divide-y divide-slate-200">
          {discoveryEndpoints.map((ep) => (
            <div key={ep.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-medium text-slate-500">{ep.label}</div>
                <code dir="ltr" className="block text-xs sm:text-sm font-mono text-slate-900 truncate">
                  {ep.url}
                </code>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(ep.url, `settings_${ep.id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedKey === `settings_${ep.id}` ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === `settings_${ep.id}` ? t('copied') : t('copyUrl')}</span>
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Disconnect Gateway */}
      {gatewayConfig.source !== 'env' && (
        <section className="bg-white border border-red-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{t('settingsDangerTitle')}</h2>
              <p className="text-xs text-slate-600 mt-0.5">{t('settingsDangerDesc')}</p>
            </div>
          </div>

          {!confirmDisconnect ? (
            <button
              type="button"
              onClick={() => setConfirmDisconnect(true)}
              className="px-4 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('settingsDisconnectBtn')}
            </button>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleDisconnectGateway()}
                disabled={disconnecting}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {disconnecting ? t('settingsDisconnecting') : t('settingsConfirmDisconnect')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDisconnect(false)}
                className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {t('cancelBtn')}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
