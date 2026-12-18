'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Lock,
  Shield,
  ShieldCheck,
  ShieldAlert,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Languages,
} from 'lucide-react';
import { getScopeDescription, SCOPE_CATALOG } from '@/lib/scope-policy';
import { useI18n } from '@/components/I18nProvider';

interface ClientPublicInfo {
  clientId: string;
  name: string;
  description: string;
  isTrusted: boolean;
  status?: 'active' | 'paused' | 'quarantined';
  redirectUriRegistered: boolean;
  scopes: string[];
}

function OAuthConsentForm() {
  const searchParams = useSearchParams();
  const { locale: globalLocale, setLocale: setGlobalLocale } = useI18n();
  const clientId = searchParams.get('client_id') || '';
  const redirectUri = searchParams.get('redirect_uri') || '';
  const resource = searchParams.get('resource') || '';
  const scope = searchParams.get('scope') || 'coolify:read mcp:execute';
  const state = searchParams.get('state') || '';
  const codeChallenge = searchParams.get('code_challenge') || undefined;
  const codeChallengeMethod = searchParams.get('code_challenge_method') || undefined;
  const requestedLocale = searchParams.get('ui_locales') || '';

  const [overrideLocale, setOverrideLocale] = useState<'en' | 'ar' | null>(
    requestedLocale.toLowerCase().startsWith('ar')
      ? 'ar'
      : requestedLocale.toLowerCase().startsWith('en')
      ? 'en'
      : null
  );
  const locale = overrideLocale ?? globalLocale;
  const rtl = locale === 'ar';

  const handleToggleLocale = () => {
    const next = locale === 'ar' ? 'en' : 'ar';
    setOverrideLocale(next);
    setGlobalLocale(next);
  };

  const copy = {
    en: {
      page: 'OAuth2 Authorization',
      title: 'Approve AI Client Connection',
      description:
        'Review the application identity and requested permissions below, then enter your 8-digit approval access key to continue.',
      missing: 'Missing required OAuth2 query parameters (client_id and redirect_uri).',
      approved: 'Authorization approved. Redirecting back to client...',
      denied: 'Authorization denied. Returning to client...',
      appName: 'Application',
      client: 'Client ID',
      trustLevel: 'Trust Level',
      verifiedPartner: 'Verified Partner',
      unverifiedClient: 'Unverified / Custom App',
      unknownClient: 'Unregistered Client ID',
      callback: 'Callback URI',
      callbackRegistered: 'Registered callback URI',
      callbackUnregistered: 'Callback URI not registered for this client',
      resource: 'Target Resource',
      scopes: 'Requested Permissions',
      riskRead: 'Read',
      riskWrite: 'Write',
      riskElevated: 'Elevated',
      key: '8-Digit Approval Access Key',
      deny: 'Deny',
      approve: 'Approve & Issue Code',
      approving: 'Approving...',
      denying: 'Denying...',
      invalid: 'Enter the 8-digit numeric approval access key.',
      badKey: 'Invalid 8-digit approval access key.',
      network: 'Network error while authorizing client.',
      pausedWarning: 'This client is currently paused by an administrator and cannot authorize new tokens.',
      quarantinedWarning: 'This newly registered client is quarantined and awaits administrator approval in the gateway console.',
      show: 'العربية',
    },
    ar: {
      page: 'تفويض OAuth2',
      title: 'الموافقة على اتصال التطبيق الذكي',
      description:
        'راجع هوية التطبيق والصلاحيات المطلوبة أدناه، ثم أدخل مفتاح الموافقة المكوّن من 8 أرقام للمتابعة.',
      missing: 'معلمات طلب OAuth2 المطلوبة غير موجودة (client_id و redirect_uri).',
      approved: 'تمت الموافقة. جارٍ الرجوع إلى التطبيق...',
      denied: 'تم رفض التفويض. جارٍ الرجوع إلى التطبيق...',
      appName: 'التطبيق',
      client: 'معرّف العميل',
      trustLevel: 'مستوى الثقة',
      verifiedPartner: 'شريك موثوق',
      unverifiedClient: 'تطبيق مخصص / غير موثق',
      unknownClient: 'معرّف عميل غير مسجّل',
      callback: 'عنوان إعادة التوجيه',
      callbackRegistered: 'عنوان إعادة التوجيه مسجّل',
      callbackUnregistered: 'عنوان إعادة التوجيه غير مسجّل لهذا العميل',
      resource: 'المورد المستهدف',
      scopes: 'الصلاحيات المطلوبة',
      riskRead: 'قراءة',
      riskWrite: 'تعديل',
      riskElevated: 'حسّاس',
      key: 'مفتاح الموافقة (8 أرقام)',
      deny: 'رفض',
      approve: 'موافقة وإصدار الرمز',
      approving: 'جارٍ الموافقة...',
      denying: 'جارٍ الرفض...',
      invalid: 'أدخل مفتاح موافقة مكوّناً من 8 أرقام.',
      badKey: 'مفتاح الموافقة غير صحيح.',
      network: 'حدث خطأ في الاتصال أثناء تفويض العميل.',
      pausedWarning: 'تم إيقاف هذا العميل مؤقتاً بواسطة المسؤول ولا يمكنه إصدار رموز جديدة.',
      quarantinedWarning: 'هذا العميل المسجّل حديثاً قيد الحجر الأمني وبانتظار اعتماد المسؤول من لوحة التحكم.',
      show: 'English',
    },
  }[locale];

  const [approvalKey, setApprovalKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [approvedRedirect, setApprovedRedirect] = useState<string | null>(null);
  const [deniedRedirect, setDeniedRedirect] = useState<string | null>(null);
  const [clientMeta, setClientMeta] = useState<{
    loaded: boolean;
    found: boolean;
    client: ClientPublicInfo | null;
  }>({ loaded: false, found: false, client: null });

  useEffect(() => {
    let cancelled = false;
    if (!clientId) return;
    fetch(
      `/api/oauth/client-info?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
      { cache: 'no-store' }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setClientMeta({
            loaded: true,
            found: Boolean(data.found),
            client: data.client ?? null,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setClientMeta({ loaded: true, found: false, client: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, redirectUri]);

  const scopesList = scope.split(/\s+/).filter(Boolean);

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!/^\d{8}$/.test(approvalKey.trim())) {
      setError(copy.invalid);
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
          resource,
          scope,
          state,
          codeChallenge,
          codeChallengeMethod,
          approvalKey: approvalKey.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error_description || copy.badKey);
        return;
      }

      setApprovedRedirect(data.redirectTo);
      if (typeof window !== 'undefined' && data.redirectTo) {
        window.location.assign(data.redirectTo);
      }
    } catch {
      setError(copy.network);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeny = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'deny',
          clientId,
          redirectUri,
          resource,
          scope,
          state,
          codeChallenge,
          codeChallengeMethod,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error_description || copy.network);
        return;
      }
      setDeniedRedirect(data.redirectTo);
      if (typeof window !== 'undefined' && data.redirectTo) {
        window.location.assign(data.redirectTo);
      }
    } catch {
      setError(copy.network);
    } finally {
      setSubmitting(false);
    }
  };

  const isMissingParams = !clientId || !redirectUri;
  const resolvedClient = clientMeta.client;
  const isBlockedClient =
    resolvedClient?.status === 'paused' || resolvedClient?.status === 'quarantined';

  return (
    <div dir={rtl ? 'rtl' : 'ltr'} lang={locale} className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <Link href="/" className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Coolify
            </Link>
            <span className="text-slate-300" aria-hidden="true">/</span>
            <span className="text-sm font-medium text-slate-600 truncate">{copy.page}</span>
          </div>

          <button
            type="button"
            onClick={handleToggleLocale}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Languages className="h-3.5 w-3.5" />
            {copy.show}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-indigo-600">
              <Shield className="w-4 h-4 shrink-0" />
              <span>Coolify OAuth2-Only Gateway</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 text-balance">{copy.title}</h1>
            <p className="text-sm text-slate-600 leading-relaxed">{copy.description}</p>
          </div>

          {isMissingParams ? (
            <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{copy.missing}</span>
            </div>
          ) : deniedRedirect ? (
            <div className="p-4 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{copy.denied}</span>
              </div>
              <div dir="ltr" className="font-mono break-all text-amber-700">
                {deniedRedirect}
              </div>
            </div>
          ) : approvedRedirect ? (
            <div className="p-4 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{copy.approved}</span>
              </div>
              <div dir="ltr" className="font-mono break-all text-emerald-700">
                {approvedRedirect}
              </div>
            </div>
          ) : (
            <>
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 bg-slate-50/50 text-xs">
                {resolvedClient && (
                  <div className="px-4 py-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500 font-medium">{copy.appName}</span>
                      <span className="font-semibold text-sm text-slate-900 text-end">
                        {resolvedClient.name}
                      </span>
                    </div>
                    {resolvedClient.description && (
                      <p className="text-slate-600 leading-relaxed">{resolvedClient.description}</p>
                    )}
                  </div>
                )}

                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-slate-500 font-medium">{copy.trustLevel}</span>
                  {resolvedClient?.isTrusted ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      {copy.verifiedPartner}
                    </span>
                  ) : clientMeta.loaded && !clientMeta.found ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                      {copy.unknownClient}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                      <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                      {copy.unverifiedClient}
                    </span>
                  )}
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-slate-500 font-medium">{copy.client}</span>
                  <code dir="ltr" className="font-mono text-slate-900 truncate">
                    {clientId}
                  </code>
                </div>

                <div className="px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500 font-medium">{copy.callback}</span>
                    <code
                      dir="ltr"
                      className="font-mono text-slate-900 truncate max-w-[280px]"
                      title={redirectUri}
                    >
                      {redirectUri}
                    </code>
                  </div>
                  {resolvedClient && (
                    <div
                      className={`text-[11px] flex items-center gap-1.5 ${
                        resolvedClient.redirectUriRegistered ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {resolvedClient.redirectUriRegistered ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {resolvedClient.redirectUriRegistered
                          ? copy.callbackRegistered
                          : copy.callbackUnregistered}
                      </span>
                    </div>
                  )}
                </div>

                {resource && (
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-slate-500 font-medium">{copy.resource}</span>
                    <code
                      dir="ltr"
                      className="font-mono text-slate-900 truncate max-w-[280px]"
                      title={resource}
                    >
                      {resource}
                    </code>
                  </div>
                )}

                <div className="px-4 py-3.5 space-y-2.5">
                  <span className="text-slate-500 font-medium block">{copy.scopes}</span>
                  <ul className="space-y-2">
                    {scopesList.map((s) => {
                      const catalogEntry = SCOPE_CATALOG[s];
                      const riskLabel =
                        catalogEntry?.risk === 'elevated'
                          ? copy.riskElevated
                          : catalogEntry?.risk === 'write'
                          ? copy.riskWrite
                          : copy.riskRead;
                      const riskColor =
                        catalogEntry?.risk === 'elevated'
                          ? 'text-amber-700'
                          : catalogEntry?.risk === 'write'
                          ? 'text-indigo-700'
                          : 'text-emerald-700';

                      return (
                        <li
                          key={s}
                          className="bg-white border border-slate-200 rounded-lg px-3 py-2 space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <code dir="ltr" className="font-mono font-semibold text-slate-900">
                              {s}
                            </code>
                            {catalogEntry && (
                              <span className={`text-[11px] font-medium ${riskColor}`}>
                                {riskLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-slate-600 leading-snug">
                            {getScopeDescription(s, locale)}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>

              <form onSubmit={handleApprove} noValidate className="space-y-4">
                {isBlockedClient && (
                  <div className="flex items-center gap-2 p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>
                      {resolvedClient?.status === 'quarantined'
                        ? copy.quarantinedWarning
                        : copy.pausedWarning}
                    </span>
                  </div>
                )}

                {error && (
                  <div className="flex items-center gap-2 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="consent-approval-key"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    {copy.key}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="consent-approval-key"
                      type="password"
                      inputMode="numeric"
                      dir="ltr"
                      maxLength={8}
                      placeholder="12345678"
                      value={approvalKey}
                      onChange={(e) =>
                        setApprovalKey(e.target.value.replace(/\D/g, '').slice(0, 8))
                      }
                      className="w-full ps-10 pe-4 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleDeny}
                    disabled={submitting || isMissingParams}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? copy.denying : copy.deny}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || isBlockedClient}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <span>{submitting ? copy.approving : copy.approve}</span>
                    {rtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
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
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
          Loading authorization request...
        </div>
      }
    >
      <OAuthConsentForm />
    </Suspense>
  );
}
