'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Languages, ShieldCheck } from 'lucide-react';
import { UpstreamTargetType, validateUpstreamConfig } from '@/lib/gateway-utils';

type Locale = 'en' | 'ar';

const copy = {
  en: {
    eyebrow: 'SECURE FIRST-TIME CONFIGURATION',
    title: 'Set up your OAuth2 gateway',
    subtitle: 'Connect your Coolify instance, create an approval key, and securely initialize persistent storage.',
    service: 'Service type',
    coolify: 'Coolify API',
    mcp: 'MCP server',
    url: 'API endpoint URL',
    token: 'API access token',
    tokenHint: 'The token is encrypted before it is stored in the local SQLite database.',
    approval: '8-digit approval key',
    approvalHint: 'Keep this key safe. You will use it to unlock gateway administration and approve OAuth requests.',
    show: 'Show',
    hide: 'Hide',
    submit: 'Initialize gateway',
    working: 'Initializing…',
    error: 'Setup could not be completed. Check the values and try again.',
    security: 'Your settings are stored in an encrypted SQLite database on persistent storage. Secrets are never returned by the settings API.',
    success: 'Setup completed. Redirecting…',
  },
  ar: {
    eyebrow: 'الإعداد الأول الآمن',
    title: 'تهيئة بوابة OAuth2',
    subtitle: 'اربط خادم Coolify، وأنشئ مفتاح الموافقة، وابدأ التخزين الدائم والآمن.',
    service: 'نوع الخدمة',
    coolify: 'واجهة Coolify API',
    mcp: 'خادم MCP',
    url: 'رابط واجهة API',
    token: 'رمز الوصول إلى API',
    tokenHint: 'يُشفّر الرمز قبل تخزينه في قاعدة بيانات SQLite المحلية.',
    approval: 'مفتاح الموافقة (8 أرقام)',
    approvalHint: 'احتفظ بهذا المفتاح في مكان آمن. ستستخدمه لفتح إدارة البوابة والموافقة على طلبات OAuth.',
    show: 'إظهار',
    hide: 'إخفاء',
    submit: 'تهيئة البوابة',
    working: 'جارٍ التهيئة…',
    error: 'تعذرت التهيئة. تحقق من البيانات وحاول مرة أخرى.',
    security: 'تُحفظ الإعدادات في قاعدة SQLite مشفّرة على وحدة تخزين دائمة. لا تُعاد الأسرار عبر واجهة الإعدادات.',
    success: 'اكتملت التهيئة. جارٍ التحويل…',
  },
};

export default function FirstSetupPage() {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>('ar');
  const [targetType, setTargetType] = useState<UpstreamTargetType>('coolify_api');
  const [targetUrl, setTargetUrl] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [approvalKey, setApprovalKey] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const t = copy[locale];
  const rtl = locale === 'ar';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError('');
    const validation = validateUpstreamConfig({ targetType, targetUrl, apiToken });
    const nextErrors = { ...validation.errors };
    if (!/^\d{8}$/.test(approvalKey)) {
      nextErrors.approvalKey = rtl ? 'أدخل 8 أرقام بالضبط.' : 'Enter exactly 8 digits.';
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
          targetType,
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
      window.setTimeout(() => router.replace('/'), 700);
    } catch {
      setSubmitError(t.error);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main dir={rtl ? 'rtl' : 'ltr'} lang={locale} className="min-h-screen bg-slate-950 px-4 py-10 text-slate-100 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold tracking-wide">
            <ShieldCheck className="h-5 w-5 text-indigo-400" />
            <span>Coolify OAuth2 Gateway</span>
          </div>
          <button type="button" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800">
            <Languages className="h-4 w-4" />
            {locale === 'ar' ? 'English' : 'العربية'}
          </button>
        </div>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl sm:p-9">
          <div className="mb-7 space-y-3">
            <p className="text-xs font-bold tracking-[0.18em] text-indigo-400">{t.eyebrow}</p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t.title}</h1>
            <p className="max-w-xl text-sm leading-7 text-slate-400">{t.subtitle}</p>
          </div>

          <form onSubmit={submit} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-medium">{t.service}</label>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-800 p-1">
                <button type="button" onClick={() => setTargetType('coolify_api')} className={`rounded-lg px-3 py-2.5 text-sm font-medium ${targetType === 'coolify_api' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}>{t.coolify}</button>
                <button type="button" onClick={() => setTargetType('mcp_server')} className={`rounded-lg px-3 py-2.5 text-sm font-medium ${targetType === 'mcp_server' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}>{t.mcp}</button>
              </div>
            </div>

            <div>
              <label htmlFor="setup-url" className="mb-2 block text-sm font-medium">{t.url}</label>
              <input id="setup-url" type="url" required value={targetUrl} onChange={e => setTargetUrl(e.target.value)} placeholder={targetType === 'coolify_api' ? 'https://coolify.example.com/api/v1' : 'https://mcp.example.com/mcp'} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-left font-mono text-sm text-white outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20" dir="ltr" />
              {errors.targetUrl && <p className="mt-1 text-xs text-red-400">{errors.targetUrl}</p>}
            </div>

            <div>
              <label htmlFor="setup-token" className="mb-2 block text-sm font-medium">{t.token}</label>
              <div className="relative">
                <input id="setup-token" type={showToken ? 'text' : 'password'} required value={apiToken} onChange={e => setApiToken(e.target.value)} autoComplete="off" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-left font-mono text-sm text-white outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20" dir="ltr" />
                <button type="button" onClick={() => setShowToken(!showToken)} className="absolute top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-xs text-indigo-300 hover:bg-slate-800" style={rtl ? { left: 8 } : { right: 8 }}>{showToken ? t.hide : t.show}</button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">{t.tokenHint}</p>
              {errors.apiToken && <p className="mt-1 text-xs text-red-400">{errors.apiToken}</p>}
            </div>

            <div>
              <label htmlFor="setup-key" className="mb-2 block text-sm font-medium">{t.approval}</label>
              <div className="relative">
                <input id="setup-key" type={showKey ? 'text' : 'password'} inputMode="numeric" maxLength={8} minLength={8} pattern="[0-9]{8}" required value={approvalKey} onChange={e => setApprovalKey(e.target.value.replace(/\D/g, '').slice(0, 8))} autoComplete="new-password" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-center font-mono text-lg tracking-[0.45em] text-white outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20" dir="ltr" />
                <button type="button" onClick={() => setShowKey(!showKey)} className="absolute top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-xs text-indigo-300 hover:bg-slate-800" style={rtl ? { left: 8 } : { right: 8 }}>{showKey ? t.hide : t.show}</button>
              </div>
              <p className="mt-1.5 text-xs leading-6 text-slate-500">{t.approvalHint}</p>
              {errors.approvalKey && <p className="mt-1 text-xs text-red-400">{errors.approvalKey}</p>}
            </div>

            {submitError && <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${submitError === t.success ? 'border-emerald-800 bg-emerald-950 text-emerald-300' : 'border-red-900 bg-red-950 text-red-300'}`}>{submitError}</p>}

            <button type="submit" disabled={submitting} className="w-full rounded-xl bg-indigo-600 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60">
              {submitting ? t.working : t.submit}
            </button>
          </form>
        </section>
        <p className="mx-auto mt-5 max-w-xl text-center text-xs leading-6 text-slate-500">{t.security}</p>
      </div>
    </main>
  );
}
