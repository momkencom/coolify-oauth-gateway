'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Languages, Shield, ArrowRight, ArrowLeft, AlertCircle } from 'lucide-react';
import {
  isSafeUpstreamUrl,
  resolveUpstreamEndpoints,
  validateUpstreamConfig,
} from '@/lib/gateway-utils';
import { useI18n } from './I18nProvider';

const copy = {
  en: {
    eyebrow: 'First-Time Enterprise Setup',
    title: 'Initialize Your OAuth2 Gateway',
    subtitle:
      'Connect your Coolify instance once to enable OAuth2-protected access across both the REST API (/api/v1/*) and MCP Server (/mcp).',
    url: 'Coolify URL',
    urlHint: 'Supports your base Coolify URL, /api/v1, or /mcp — both REST API and MCP are enabled automatically.',
    token: 'Coolify API Access Token',
    tokenHint: 'Encrypted with AES-256-GCM before storage in local SQLite.',
    approval: '8-Digit Approval Access Key',
    approvalHint:
      'Required to unlock gateway administration and approve external OAuth2 consent requests.',
    show: 'Show',
    hide: 'Hide',
    submit: 'Activate Enterprise Gateway',
    working: 'Initializing…',
    error: 'Setup could not be completed. Check the values and try again.',
    security:
      'Settings and client credentials are stored in an encrypted SQLite database. Secrets are never returned by public endpoints.',
    success: 'Setup completed. Redirecting to console…',
    toggle: 'العربية',
  },
  ar: {
    eyebrow: 'الإعداد الأولي للمؤسسات',
    title: 'تهيئة بوابة OAuth2 المؤسسية',
    subtitle:
      'اربط خادم Coolify مرة واحدة لتفعيل الوصول المحمي عبر OAuth2 لكلٍ من واجهة REST API (/api/v1/*) وخادم MCP (/mcp).',
    url: 'رابط خادم Coolify',
    urlHint: 'يقبل الرابط الأساسي أو /api/v1 أو /mcp — وسيتم تفعيل API و MCP تلقائياً.',
    token: 'رمز الوصول إلى Coolify API',
    tokenHint: 'يُشفّر الرمز بتقنية AES-256-GCM قبل تخزينه في قاعدة بيانات SQLite المحلية.',
    approval: 'مفتاح الموافقة (8 أرقام)',
    approvalHint:
      'يُستخدم لفتح وحدة تحكم البوابة والموافقة على طلبات تفويض OAuth2 الخارجية.',
    show: 'إظهار',
    hide: 'إخفاء',
    submit: 'تفعيل بوابة المؤسسات',
    working: 'جارٍ التهيئة…',
    error: 'تعذرت التهيئة. تحقق من البيانات وحاول مرة أخرى.',
    security:
      'تُحفظ الإعدادات وبيانات العملاء في قاعدة بيانات SQLite مشفّرة، ولا تُعاد الأسرار عبر الواجهات العامة.',
    success: 'اكتملت التهيئة. جارٍ التحويل إلى وحدة التحكم…',
    toggle: 'English',
  },
};

export default function FirstSetupPage() {
  const router = useRouter();
  const { locale, toggleLocale, isRtl } = useI18n();
  const [targetUrl, setTargetUrl] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [approvalKey, setApprovalKey] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const t = copy[locale];
  const previewCheck = targetUrl.trim() ? isSafeUpstreamUrl(targetUrl) : { valid: false };
  const previewEndpoints = previewCheck.valid
    ? resolveUpstreamEndpoints(previewCheck.normalized)
    : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError('');
    const validation = validateUpstreamConfig({ targetUrl, apiToken });
    const nextErrors = { ...validation.errors };
    if (!/^\d{8}$/.test(approvalKey)) {
      nextErrors.approvalKey = isRtl ? 'أدخل 8 أرقام بالضبط.' : 'Enter exactly 8 numeric digits.';
    }
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const response = await fetch('/api/auth/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: validation.resolvedTargetType,
          targetUrl: validation.normalizedUrl,
          apiToken: apiToken.trim(),
          approvalKey,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setErrors(data.errors || {});
        setSubmitError(data.error_description || t.error);
        return;
      }
      setSubmitError(t.success);
      window.setTimeout(() => router.replace('/'), 600);
    } catch {
      setSubmitError(t.error);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} lang={locale} className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Coolify
          </span>
          <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
          <span className="hidden sm:inline text-sm font-medium text-slate-600 truncate">
            {t.eyebrow}
          </span>
        </div>

        <button
          type="button"
          onClick={toggleLocale}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Languages className="h-3.5 w-3.5" />
          {t.toggle}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-2xl space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-indigo-600">{t.eyebrow}</p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                {t.title}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">{t.subtitle}</p>
            </div>

            <form onSubmit={submit} noValidate className="space-y-5 pt-4 border-t border-slate-100">
              {submitError && (
                <div
                  role="status"
                  className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                    submitError === t.success
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              <div>
                <label htmlFor="setup-url" className="mb-1.5 block text-sm font-medium text-slate-800">
                  {t.url}
                </label>
                <input
                  id="setup-url"
                  type="url"
                  required
                  dir="ltr"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="https://coolify.example.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                {previewEndpoints ? (
                  <p dir="ltr" className="mt-1.5 font-mono text-xs text-indigo-600 break-all">
                    REST API: {previewEndpoints.apiBaseUrl} · MCP: {previewEndpoints.mcpUrl}
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-slate-500">{t.urlHint}</p>
                )}
                {errors.targetUrl && <p className="mt-1 text-xs text-red-600">{errors.targetUrl}</p>}
              </div>

              <div>
                <label htmlFor="setup-token" className="mb-1.5 block text-sm font-medium text-slate-800">
                  {t.token}
                </label>
                <div className="relative">
                  <input
                    id="setup-token"
                    type={showToken ? 'text' : 'password'}
                    required
                    dir="ltr"
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-300 bg-white ps-3.5 pe-16 py-2.5 font-mono text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken(!showToken)}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showToken ? t.hide : t.show}</span>
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">{t.tokenHint}</p>
                {errors.apiToken && <p className="mt-1 text-xs text-red-600">{errors.apiToken}</p>}
              </div>

              <div>
                <label htmlFor="setup-key" className="mb-1.5 block text-sm font-medium text-slate-800">
                  {t.approval}
                </label>
                <div className="relative">
                  <input
                    id="setup-key"
                    type={showKey ? 'text' : 'password'}
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={8}
                    minLength={8}
                    pattern="[0-9]{8}"
                    required
                    placeholder="12345678"
                    value={approvalKey}
                    onChange={(e) => setApprovalKey(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    autoComplete="new-password"
                    className="w-full rounded-lg border border-slate-300 bg-white ps-3.5 pe-16 py-2.5 font-mono text-base tracking-[0.35em] text-slate-900 placeholder:tracking-normal focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showKey ? t.hide : t.show}</span>
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">{t.approvalHint}</p>
                {errors.approvalKey && <p className="mt-1 text-xs text-red-600">{errors.approvalKey}</p>}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                <span>{submitting ? t.working : t.submit}</span>
                {isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          </section>

          <p className="text-center text-xs leading-relaxed text-slate-500 px-2">{t.security}</p>
        </div>
      </main>
    </div>
  );
}
