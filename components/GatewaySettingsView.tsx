'use client';

import React, { useEffect, useState } from 'react';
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
  Clock,
  BellRing,
  Send,
  RefreshCw,
} from 'lucide-react';
import {
  isSafeUpstreamUrl,
  resolveUpstreamEndpoints,
  validateUpstreamConfig,
} from '@/lib/gateway-utils';
import {
  DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
  DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
  validateSecuritySettingsInput,
} from '@/lib/security-policy';
import { parseCorsOriginsText } from '@/lib/runtime-guardrails';
import { formatUtcTimestamp } from '@/lib/client-utils';
import type { JwksStatus, WebhookDeliveryRecord } from '@/types/coolify';
import { useGatewayConsole } from './EnterpriseConsoleShell';
import { useI18n } from './I18nProvider';
import UpstreamHealthBanner from './UpstreamHealthBanner';

const ACCESS_TTL_OPTIONS = [
  { value: 900, labelEn: '15 minutes (900s)', labelAr: '15 دقيقة (900 ث)' },
  { value: 3600, labelEn: '1 hour (3600s)', labelAr: 'ساعة واحدة (3600 ث)' },
  { value: 86400, labelEn: '24 hours (86400s)', labelAr: '24 ساعة (86400 ث)' },
  { value: 604800, labelEn: '7 days (604800s)', labelAr: '7 أيام (604800 ث)' },
  { value: 2592000, labelEn: '30 days (default)', labelAr: '30 يوماً (الافتراضي)' },
];

const REFRESH_TTL_OPTIONS = [
  { value: 86400, labelEn: '24 hours (86400s)', labelAr: '24 ساعة (86400 ث)' },
  { value: 604800, labelEn: '7 days (604800s)', labelAr: '7 أيام (604800 ث)' },
  { value: 2592000, labelEn: '30 days (2592000s)', labelAr: '30 يوماً (2592000 ث)' },
  { value: 7776000, labelEn: '90 days (default)', labelAr: '90 يوماً (الافتراضي)' },
  { value: 15552000, labelEn: '180 days (max)', labelAr: '180 يوماً (الحد الأقصى)' },
];

export default function GatewaySettingsView() {
  const router = useRouter();
  const { gatewayConfig, setGatewayConfig, adminToken, origin, lockGateway } = useGatewayConsole();
  const { t, locale } = useI18n();

  // Upstream settings form
  const [targetUrl, setTargetUrl] = useState(gatewayConfig.targetUrl ?? '');
  const [apiToken, setApiToken] = useState('');
  const [showUpstreamToken, setShowUpstreamToken] = useState(false);
  const [savingUpstream, setSavingUpstream] = useState(false);
  const [upstreamError, setUpstreamError] = useState<string | null>(null);
  const [upstreamSaved, setUpstreamSaved] = useState(false);

  // Security & webhook settings form
  const initialSec = gatewayConfig.securitySettings;
  const [accessTokenTtlSeconds, setAccessTokenTtlSeconds] = useState<number>(
    initialSec?.accessTokenTtlSeconds ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS
  );
  const [refreshTokenTtlSeconds, setRefreshTokenTtlSeconds] = useState<number>(
    initialSec?.refreshTokenTtlSeconds ?? DEFAULT_REFRESH_TOKEN_TTL_SECONDS
  );
  const [quarantineDynamicClients, setQuarantineDynamicClients] = useState<boolean>(
    Boolean(initialSec?.quarantineDynamicClients)
  );
  const [webhookUrl, setWebhookUrl] = useState<string>(initialSec?.webhookUrl ?? '');
  const [webhookOnDenied, setWebhookOnDenied] = useState<boolean>(
    initialSec?.webhookOnDenied ?? true
  );
  const [webhookOnDeploy, setWebhookOnDeploy] = useState<boolean>(
    initialSec?.webhookOnDeploy ?? true
  );
  const [defaultRateLimitPerMinute, setDefaultRateLimitPerMinute] = useState<string>(
    String(initialSec?.defaultRateLimitPerMinute ?? 0)
  );
  const [allowedCorsOriginsText, setAllowedCorsOriginsText] = useState<string>(
    (initialSec?.allowedCorsOrigins ?? []).join('\n')
  );
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [policySaved, setPolicySaved] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookTestMsg, setWebhookTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDeliveryRecord[]>([]);

  // JWKS RS256 rotation state
  const [jwksStatus, setJwksStatus] = useState<JwksStatus | null>(null);
  const [jwksGraceHours, setJwksGraceHours] = useState<number>(24);
  const [confirmRotateJwks, setConfirmRotateJwks] = useState(false);
  const [rotatingJwks, setRotatingJwks] = useState(false);
  const [jwksError, setJwksError] = useState<string | null>(null);
  const [jwksNotice, setJwksNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!adminToken) return;
    fetch('/api/gateway/security', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.jwksStatus) setJwksStatus(data.jwksStatus);
        if (Array.isArray(data.webhookDeliveries)) {
          setWebhookDeliveries(data.webhookDeliveries);
        }
        if (data.securitySettings) {
          setDefaultRateLimitPerMinute(
            String(data.securitySettings.defaultRateLimitPerMinute ?? 0)
          );
          setAllowedCorsOriginsText(
            (data.securitySettings.allowedCorsOrigins ?? []).join('\n')
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [adminToken]);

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

  const handleSaveSecurityPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setPolicyError(null);
    setPolicySaved(false);
    setWebhookTestMsg(null);

    const parsedRateLimit =
      defaultRateLimitPerMinute.trim() === '' ? 0 : Number(defaultRateLimitPerMinute.trim());
    const validation = validateSecuritySettingsInput({
      accessTokenTtlSeconds,
      refreshTokenTtlSeconds,
      quarantineDynamicClients,
      webhookUrl,
      webhookOnDenied,
      webhookOnDeploy,
      defaultRateLimitPerMinute: parsedRateLimit,
      allowedCorsOrigins: parseCorsOriginsText(allowedCorsOriginsText),
    });

    if (!validation.valid) {
      const firstErr = Object.values(validation.errors)[0];
      setPolicyError(firstErr || 'Invalid security policy values.');
      return;
    }

    setSavingPolicy(true);
    try {
      const res = await fetch('/api/gateway/security', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(validation.normalized),
      });
      if (res.status === 401) {
        lockGateway();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        const firstErr = data?.errors ? Object.values(data.errors)[0] : null;
        setPolicyError(
          (typeof firstErr === 'string' && firstErr) ||
            data.error_description ||
            'Failed to update security policy.'
        );
        return;
      }
      if (data.config) {
        setGatewayConfig(data.config);
      }
      if (data.securitySettings) {
        setAccessTokenTtlSeconds(data.securitySettings.accessTokenTtlSeconds);
        setRefreshTokenTtlSeconds(data.securitySettings.refreshTokenTtlSeconds);
        setQuarantineDynamicClients(Boolean(data.securitySettings.quarantineDynamicClients));
        setWebhookUrl(data.securitySettings.webhookUrl ?? '');
        setWebhookOnDenied(Boolean(data.securitySettings.webhookOnDenied));
        setWebhookOnDeploy(Boolean(data.securitySettings.webhookOnDeploy));
        setDefaultRateLimitPerMinute(String(data.securitySettings.defaultRateLimitPerMinute ?? 0));
        setAllowedCorsOriginsText((data.securitySettings.allowedCorsOrigins ?? []).join('\n'));
      }
      if (data.jwksStatus) setJwksStatus(data.jwksStatus);
      if (Array.isArray(data.webhookDeliveries)) setWebhookDeliveries(data.webhookDeliveries);
      setPolicySaved(true);
    } catch {
      setPolicyError('Network error while saving security policies.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    setWebhookTestMsg(null);
    setPolicyError(null);
    try {
      const res = await fetch('/api/gateway/security', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ action: 'test_webhook' }),
      });
      if (res.status === 401) {
        lockGateway();
        return;
      }
      const data = await res.json();
      if (Array.isArray(data.webhookDeliveries)) {
        setWebhookDeliveries(data.webhookDeliveries);
      }
      if (res.ok && data.ok) {
        setWebhookTestMsg({
          ok: true,
          text: `${t('settingsWebhookTestOk')}${data.status ? ` (HTTP ${data.status})` : ''}`,
        });
      } else {
        setWebhookTestMsg({
          ok: false,
          text: data.error || t('settingsWebhookTestFail'),
        });
      }
    } catch {
      setWebhookTestMsg({ ok: false, text: t('settingsWebhookTestFail') });
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleRotateJwks = async () => {
    setRotatingJwks(true);
    setJwksError(null);
    setJwksNotice(null);
    try {
      const res = await fetch('/api/gateway/jwks/rotate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ graceHours: jwksGraceHours }),
      });
      if (res.status === 401) {
        lockGateway();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setJwksError(data.error_description || t('settingsJwksRotateFail'));
        return;
      }
      if (data.jwksStatus) {
        setJwksStatus(data.jwksStatus);
      }
      setConfirmRotateJwks(false);
      setJwksNotice(t('settingsJwksRotatedMsg'));
    } catch {
      setJwksError(t('settingsJwksRotateFail'));
    } finally {
      setRotatingJwks(false);
    }
  };

  const handleRotateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyError(null);
    setKeySuccess(false);

    if (!/^\d{8}$/.test(currentKey)) {
      setKeyError(t('rotateModalBadCurrent'));
      return;
    }
    if (!/^\d{8}$/.test(newKey)) {
      setKeyError(t('rotateModalBadNew'));
      return;
    }
    if (newKey !== confirmNewKey) {
      setKeyError(t('rotateModalMismatch'));
      return;
    }
    if (newKey === currentKey) {
      setKeyError(t('rotateModalSame'));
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
        setKeyError(data.error_description || t('rotateModalFailed'));
        return;
      }
      setCurrentKey('');
      setNewKey('');
      setConfirmNewKey('');
      setKeySuccess(true);
    } catch {
      setKeyError(t('rotateModalNetwork'));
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
      id: 'oidc',
      label: 'OpenID Connect Discovery Metadata',
      url: `${origin}/.well-known/openid-configuration`,
    },
    {
      id: 'jwks',
      label: 'RS256 Public JWKS Keys',
      url: `${origin}/.well-known/jwks.json`,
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
    {
      id: 'rest',
      label: 'OAuth2-Protected REST API Root',
      url: `${origin}/api`,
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

      {/* Real-time Upstream Coolify Health Banner */}
      <UpstreamHealthBanner adminToken={adminToken} />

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
              <span>{t('settingsActiveMaskedToken')}</span>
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
                <span>{showKeys ? t('settingsHideDigits') : t('settingsShowDigits')}</span>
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

      {/* Token Lifetimes, Quarantine Policy & Security Webhook Alerts */}
      <form
        onSubmit={handleSaveSecurityPolicy}
        noValidate
        data-testid="security-policy-form"
        className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start"
      >
        {/* Token Lifetimes & Quarantine Card */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {t('settingsTokenPolicyTitle')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{t('settingsTokenPolicyDesc')}</p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            {policyError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{policyError}</span>
              </div>
            )}
            {policySaved && (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{t('settingsPolicySaved')}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="settings-access-ttl"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  {t('settingsAccessTtlLabel')}
                </label>
                <select
                  id="settings-access-ttl"
                  value={accessTokenTtlSeconds}
                  onChange={(e) => setAccessTokenTtlSeconds(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  {ACCESS_TTL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {locale === 'ar' ? opt.labelAr : opt.labelEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-refresh-ttl"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  {t('settingsRefreshTtlLabel')}
                </label>
                <select
                  id="settings-refresh-ttl"
                  value={refreshTokenTtlSeconds}
                  onChange={(e) => setRefreshTokenTtlSeconds(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  {REFRESH_TTL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {locale === 'ar' ? opt.labelAr : opt.labelEn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                data-testid="quarantine-dynamic-clients-toggle"
                checked={quarantineDynamicClients}
                onChange={(e) => setQuarantineDynamicClients(e.target.checked)}
                className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-600"
              />
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900">
                  {t('settingsQuarantineDynamicLabel')}
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {t('settingsQuarantineDynamicDesc')}
                </p>
              </div>
            </label>

            <div className="pt-2 border-t border-slate-100 space-y-4">
              <div>
                <label
                  htmlFor="settings-default-rate-limit"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  {t('settingsRateLimitLabel')}
                </label>
                <input
                  id="settings-default-rate-limit"
                  type="number"
                  min={0}
                  max={10000}
                  dir="ltr"
                  value={defaultRateLimitPerMinute}
                  onChange={(e) => setDefaultRateLimitPerMinute(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <p className="mt-1 text-[11px] text-slate-500">{t('settingsRateLimitHint')}</p>
              </div>

              <div>
                <label
                  htmlFor="settings-cors-origins"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  {t('settingsCorsLabel')}
                </label>
                <textarea
                  id="settings-cors-origins"
                  rows={3}
                  dir="ltr"
                  value={allowedCorsOriginsText}
                  onChange={(e) => setAllowedCorsOriginsText(e.target.value)}
                  placeholder={'https://chatgpt.com\nhttp://localhost:3000'}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <p className="mt-1 text-[11px] text-slate-500">{t('settingsCorsHint')}</p>
              </div>
            </div>
          </div>
        </section>

        {/* Webhook Alerts Card */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {t('settingsWebhookTitle')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{t('settingsWebhookDesc')}</p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            {webhookTestMsg && (
              <div
                className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                  webhookTestMsg.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {webhookTestMsg.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                )}
                <span>{webhookTestMsg.text}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="settings-webhook-url"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                {t('settingsWebhookUrlLabel')}
              </label>
              <input
                id="settings-webhook-url"
                type="url"
                dir="ltr"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://hooks.yourdomain.com/coolify-security"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={webhookOnDenied}
                  onChange={(e) => setWebhookOnDenied(e.target.checked)}
                  className="rounded text-indigo-600 focus:ring-indigo-600"
                />
                <span>{t('settingsWebhookOnDenied')}</span>
              </label>
              <label className="flex items-center gap-2.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={webhookOnDeploy}
                  onChange={(e) => setWebhookOnDeploy(e.target.checked)}
                  className="rounded text-indigo-600 focus:ring-indigo-600"
                />
                <span>{t('settingsWebhookOnDeploy')}</span>
              </label>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                data-testid="test-webhook-btn"
                onClick={() => void handleTestWebhook()}
                disabled={testingWebhook || !webhookUrl.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {testingWebhook ? t('settingsTestingWebhook') : t('settingsTestWebhookBtn')}
                </span>
              </button>

              <button
                type="submit"
                disabled={savingPolicy}
                data-testid="save-security-policy-btn"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {savingPolicy ? t('settingsSaving') : t('settingsSavePolicyBtn')}
              </button>
            </div>

            <div className="pt-4 border-t border-slate-100 space-y-2.5" data-testid="webhook-deliveries-panel">
              <h3 className="text-xs font-semibold text-slate-900">
                {t('settingsWebhookHistoryTitle')}
              </h3>
              {webhookDeliveries.length === 0 ? (
                <p className="text-xs text-slate-500">{t('settingsWebhookNoHistory')}</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {webhookDeliveries.slice(0, 8).map((item) => (
                    <div key={item.id} className="px-3 py-2.5 text-xs flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-medium ${
                              item.ok ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {item.ok ? `HTTP ${item.status ?? 200}` : item.error || 'Failed'}
                          </span>
                          <span className="text-slate-900 font-medium truncate">
                            {item.eventAction}
                          </span>
                        </div>
                        <div dir="ltr" className="font-mono text-[11px] text-slate-500 truncate">
                          {item.url}
                        </div>
                      </div>
                      <div className="text-end shrink-0 space-y-0.5">
                        <div dir="ltr" className="font-mono text-[11px] text-slate-600 tabular-nums">
                          {t('settingsWebhookAttempts')}: {item.attempts}
                        </div>
                        <div dir="ltr" className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {formatUtcTimestamp(item.timestamp)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </form>

      {/* RS256 JWKS Signing Key Rotation */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden" data-testid="jwks-rotation-panel">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <RefreshCw className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{t('settingsJwksTitle')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{t('settingsJwksDesc')}</p>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {jwksError && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{jwksError}</span>
            </div>
          )}
          {jwksNotice && (
            <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{jwksNotice}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="min-w-0 space-y-1">
              <div className="text-xs font-medium text-slate-500">
                {t('settingsJwksActiveKid')}
              </div>
              <code dir="ltr" className="block text-sm font-mono font-semibold text-slate-900 truncate">
                {jwksStatus?.activeKid || 'RS256'}
              </code>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <label htmlFor="jwks-grace-hours" className="text-xs font-medium text-slate-600">
                {t('settingsJwksGraceLabel')}
              </label>
              <select
                id="jwks-grace-hours"
                value={jwksGraceHours}
                onChange={(e) => setJwksGraceHours(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
              >
                <option value={1}>1h</option>
                <option value={6}>6h</option>
                <option value={24}>24h</option>
                <option value={72}>72h</option>
                <option value={168}>168h</option>
              </select>

              {!confirmRotateJwks ? (
                <button
                  type="button"
                  data-testid="rotate-jwks-btn"
                  onClick={() => setConfirmRotateJwks(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('settingsJwksRotateBtn')}</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="confirm-rotate-jwks-btn"
                    disabled={rotatingJwks}
                    onClick={() => void handleRotateJwks()}
                    className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {rotatingJwks ? t('settingsJwksRotating') : t('settingsJwksConfirmBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRotateJwks(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    {t('cancelBtn')}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">
              {t('settingsJwksRetiredTitle')}
            </h3>
            {!jwksStatus || jwksStatus.previousKeys.length === 0 ? (
              <p className="text-xs text-slate-500">{t('settingsJwksNoRetired')}</p>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {jwksStatus.previousKeys.map((key) => (
                  <div key={key.kid} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <code dir="ltr" className="font-mono text-slate-800">
                      {key.kid}
                    </code>
                    <span dir="ltr" className="font-mono tabular-nums text-[11px] text-slate-500">
                      Expires {formatUtcTimestamp(key.expiresAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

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
