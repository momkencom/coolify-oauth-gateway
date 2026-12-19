'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  ShieldCheck,
  Activity,
  Terminal,
  Settings,
  Menu,
  X,
  Plus,
  Lock,
  KeyRound,
  Languages,
  Shield,
  Sun,
  Moon,
} from 'lucide-react';
import { UpstreamConfigPublic } from '@/lib/gateway-utils';
import { ClientWithTokenCount } from './RegisterClientModal';
import RegisterClientModal from './RegisterClientModal';
import RotateApprovalKeyModal from './RotateApprovalKeyModal';
import UnlockGatewayCard from './UnlockGatewayCard';
import UpstreamSetupGate from './UpstreamSetupGate';
import { useI18n } from './I18nProvider';
import { useTheme } from './ThemeProvider';
import { MessageKey } from '@/lib/i18n';

const emptySubscribe = () => () => {};
const ADMIN_TOKEN_EVENT = 'coolify-admin-token-change';

function subscribeAdminToken(onStoreChange: () => void) {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(ADMIN_TOKEN_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(ADMIN_TOKEN_EVENT, onStoreChange);
  };
}

function getClientAdminToken(): string | null {
  try {
    return sessionStorage.getItem('coolify_admin_token') || null;
  } catch {
    return null;
  }
}

function getServerAdminToken(): string | null {
  return null;
}

function getClientOrigin(): string {
  return window.location.origin;
}

function getServerOrigin(): string {
  return 'https://coolify.example.com';
}

interface GatewayConsoleContextValue {
  gatewayConfig: UpstreamConfigPublic;
  setGatewayConfig: React.Dispatch<React.SetStateAction<UpstreamConfigPublic>>;
  adminToken: string;
  origin: string;
  clients: ClientWithTokenCount[];
  setClients: React.Dispatch<React.SetStateAction<ClientWithTokenCount[]>>;
  clientsLoading: boolean;
  clientsError: string | null;
  fetchClients: (tokenOverride?: string | null) => Promise<void>;
  lockGateway: () => void;
  openRegisterModal: () => void;
  openRotateKeyModal: () => void;
}

const GatewayConsoleContext = createContext<GatewayConsoleContextValue | null>(null);

export function useGatewayConsole(): GatewayConsoleContextValue {
  const ctx = useContext(GatewayConsoleContext);
  if (!ctx) {
    throw new Error('useGatewayConsole must be used within EnterpriseConsoleShell');
  }
  return ctx;
}

interface NavItem {
  href: string;
  labelKey: MessageKey;
  shortLabelKey?: MessageKey;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/', labelKey: 'navOverview', shortLabelKey: 'navShortOverview', icon: LayoutDashboard },
  { href: '/clients', labelKey: 'navClients', shortLabelKey: 'navShortClients', icon: ShieldCheck },
  { href: '/audit', labelKey: 'navAudit', shortLabelKey: 'navShortAudit', icon: Activity },
  { href: '/mcp-tester', labelKey: 'navMcpTester', shortLabelKey: 'navShortMcpTester', icon: Terminal },
  { href: '/settings', labelKey: 'navSettings', shortLabelKey: 'navShortSettings', icon: Settings },
];

const MOBILE_BOTTOM_HREFS = new Set(['/', '/clients', '/audit', '/mcp-tester', '/settings']);

interface EnterpriseConsoleShellProps {
  initialGatewayConfig: UpstreamConfigPublic;
  children: React.ReactNode;
}

export default function EnterpriseConsoleShell({
  initialGatewayConfig,
  children,
}: EnterpriseConsoleShellProps) {
  const pathname = usePathname();
  const { locale, dir, toggleLocale, t } = useI18n();
  const { theme, toggleTheme } = useTheme();

  const [gatewayConfig, setGatewayConfig] = useState<UpstreamConfigPublic>(initialGatewayConfig);
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const adminToken = useSyncExternalStore(
    subscribeAdminToken,
    getClientAdminToken,
    getServerAdminToken
  );
  const origin = useSyncExternalStore(emptySubscribe, getClientOrigin, getServerOrigin);

  const [clients, setClients] = useState<ClientWithTokenCount[]>([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [clientsError, setClientsError] = useState<string | null>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showRotateKeyModal, setShowRotateKeyModal] = useState(false);

  const setAdminToken = useCallback((token: string | null) => {
    try {
      if (token) sessionStorage.setItem('coolify_admin_token', token);
      else sessionStorage.removeItem('coolify_admin_token');
    } catch {
      // ignore storage restriction
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(ADMIN_TOKEN_EVENT));
    }
  }, []);

  const fetchClients = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride ?? adminToken;
      if (!token) return;
      setClientsLoading(true);
      setClientsError(null);
      try {
        const res = await fetch('/api/clients', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          setAdminToken(null);
          setClients([]);
          return;
        }
        if (!res.ok) throw new Error('Failed to load clients');
        const data = await res.json();
        setClients(Array.isArray(data.clients) ? data.clients : []);
      } catch {
        setClientsError(t('clientsLoadError'));
      } finally {
        setClientsLoading(false);
      }
    },
    [adminToken, setAdminToken, t]
  );

  useEffect(() => {
    let ignore = false;
    if (!adminToken) return;
    fetch('/api/clients', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then((res) => {
        if (res.status === 401) {
          setAdminToken(null);
          return null;
        }
        return res.json();
      })
      .then((data) => {
        if (!ignore && data?.clients) {
          setClients(data.clients);
        }
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [adminToken, setAdminToken]);

  const lockGateway = useCallback(() => {
    setAdminToken(null);
    setClients([]);
    setShowRegisterModal(false);
    setShowRotateKeyModal(false);
    setMobileMenuOpen(false);
  }, [setAdminToken]);

  const currentNav =
    NAV_ITEMS.find((item) =>
      item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)
    ) ?? NAV_ITEMS[0];

  const needsSetup = !gatewayConfig.configured || !gatewayConfig.approvalKeyConfigured;
  const isUnlocked = Boolean(adminToken);

  if (!mounted) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading gateway console...
      </div>
    );
  }

  if (needsSetup) {
    return (
      <div dir={dir} lang={locale} className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              {t('brandName')}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t('themeSwitchToLight') : t('themeSwitchToDark')}
              title={theme === 'dark' ? t('themeSwitchToLight') : t('themeSwitchToDark')}
              data-testid="shell-theme-toggle"
              className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5" />
              {t('switchLang')}
            </button>
          </div>
        </header>
        <main className="flex-1 px-4 sm:px-6 py-6">
          <UpstreamSetupGate
            initialTargetType={gatewayConfig.targetType ?? 'coolify_api'}
            initialTargetUrl={gatewayConfig.targetUrl ?? ''}
            requireApprovalKeySetup={!gatewayConfig.approvalKeyConfigured}
            adminToken={adminToken}
            onConfigured={(config, sessionToken) => {
              const activeToken = sessionToken ?? adminToken;
              setGatewayConfig(config);
              if (sessionToken) setAdminToken(sessionToken);
              if (activeToken) void fetchClients(activeToken);
            }}
          />
        </main>
      </div>
    );
  }

  if (!isUnlocked) {
    return (
      <div dir={dir} lang={locale} className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              {t('brandName')}
            </span>
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="hidden sm:inline text-sm font-medium text-slate-600 truncate">
              {t('brandSection')}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t('themeSwitchToLight') : t('themeSwitchToDark')}
              title={theme === 'dark' ? t('themeSwitchToLight') : t('themeSwitchToDark')}
              data-testid="shell-theme-toggle"
              className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5" />
              {t('switchLang')}
            </button>
          </div>
        </header>
        <main className="flex-1 flex flex-col justify-center">
          <UnlockGatewayCard
            config={gatewayConfig}
            onUnlocked={(sessionToken, config) => {
              setAdminToken(sessionToken);
              setGatewayConfig(config);
              void fetchClients(sessionToken);
            }}
          />
        </main>
      </div>
    );
  }

  const renderSidebarLinks = (onNavigate?: () => void) => (
    <nav aria-label="Primary sidebar navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive =
          item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap ${
              isActive
                ? 'bg-indigo-50/90 text-indigo-700 font-semibold'
                : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 font-medium'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  isActive ? 'text-indigo-600' : 'text-slate-400'
                }`}
              />
              <span className="truncate">{t(item.labelKey)}</span>
            </span>
            {item.href === '/clients' && (
              <span
                className={`text-xs font-mono tabular-nums ${
                  isActive ? 'text-indigo-700' : 'text-slate-400'
                }`}
              >
                {clients.length}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  const mobileBottomItems = NAV_ITEMS.filter((item) => MOBILE_BOTTOM_HREFS.has(item.href));

  return (
    <GatewayConsoleContext.Provider
      value={{
        gatewayConfig,
        setGatewayConfig,
        adminToken: adminToken!,
        origin,
        clients,
        setClients,
        clientsLoading,
        clientsError,
        fetchClients,
        lockGateway,
        openRegisterModal: () => setShowRegisterModal(true),
        openRotateKeyModal: () => setShowRotateKeyModal(true),
      }}
    >
      <div
        dir={dir}
        lang={locale}
        className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row"
      >
        {/* Desktop Persistent Sidebar (lg+) */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-e border-slate-200 sticky top-0 h-screen">
          <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <Link
                href="/"
                className="block text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate"
              >
                {t('brandName')}
              </Link>
              <span className="block text-[11px] font-medium text-slate-500 truncate">
                {t('brandSection')}
              </span>
            </div>
          </div>

          {renderSidebarLinks()}

          <div className="p-4 border-t border-slate-200 space-y-3 shrink-0">
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-emerald-700">
                {t('gatewayActiveLabel')}
              </div>
              <div
                dir="ltr"
                title={gatewayConfig.targetUrl || ''}
                className="text-xs font-mono text-slate-600 truncate"
              >
                {gatewayConfig.targetUrl}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowRotateKeyModal(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>{t('rotateKey')}</span>
              </button>
              <button
                type="button"
                onClick={lockGateway}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{t('lockGateway')}</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Tablet & Mobile Slide-Over Sidebar Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Mobile navigation drawer"
              className="relative z-10 w-72 max-w-[85vw] bg-white h-full border-e border-slate-200 shadow-2xl flex flex-col"
            >
              <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <Shield className="w-4 h-4" />
                  </div>
                  <span className="text-base font-bold tracking-tight text-slate-900 truncate">
                    {t('brandName')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label={t('closeMenu')}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {renderSidebarLinks(() => setMobileMenuOpen(false))}

              <div className="p-4 border-t border-slate-200 space-y-3 shrink-0">
                <div
                  dir="ltr"
                  className="text-xs font-mono text-slate-500 truncate"
                >
                  {gatewayConfig.targetUrl}
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setShowRotateKeyModal(true);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('rotateKey')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={lockGateway}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('lockGateway')}</span>
                  </button>
                </div>
              </div>
            </aside>
          </div>
        )}

        {/* Main Workspace Column */}
        <div className="flex-1 min-w-0 flex flex-col min-h-screen">
          {/* Top Bar Contract Header */}
          <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label={t('openMenu')}
                className="lg:hidden p-2 -ms-2 rounded-lg text-slate-600 hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>

              <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
                <Link
                  href="/"
                  className="hidden sm:inline lg:hidden font-semibold text-slate-900 hover:text-indigo-600 transition-colors whitespace-nowrap shrink-0"
                >
                  {t('brandName')}
                </Link>
                <span className="hidden sm:inline lg:hidden text-slate-300" aria-hidden="true">
                  /
                </span>
                <span className="hidden lg:inline text-slate-500 font-medium whitespace-nowrap">
                  {t('brandSection')}
                </span>
                <span className="hidden lg:inline text-slate-300" aria-hidden="true">
                  /
                </span>
                <span className="font-semibold text-slate-900 truncate">
                  {t(currentNav.labelKey)}
                </span>
              </nav>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? t('themeSwitchToLight') : t('themeSwitchToDark')}
                title={theme === 'dark' ? t('themeSwitchToLight') : t('themeSwitchToDark')}
                data-testid="shell-theme-toggle"
                className="inline-flex items-center justify-center p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 transition-colors shrink-0 cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={toggleLocale}
                data-testid="shell-language-toggle"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Languages className="w-3.5 h-3.5 shrink-0" />
                <span>{t('switchLang')}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowRegisterModal(true)}
                data-testid="shell-register-cta"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{t('registerClientCta')}</span>
              </button>
            </div>
          </header>

          {/* Route Viewport */}
          <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            {children}
          </main>

          {/* Quiet Enterprise Footer */}
          <footer className="border-t border-slate-200 bg-white px-4 sm:px-6 lg:px-8 py-4 pb-20 lg:pb-4">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
              <p className="leading-relaxed">{t('footerStandard')}</p>
              <span className="font-medium text-slate-600 whitespace-nowrap shrink-0">
                {t('footerDualMode')}
              </span>
            </div>
          </footer>
        </div>

        {/* Mobile & Tablet Fixed Bottom Navigation Bar */}
        <nav
          aria-label="Mobile bottom navigation"
          data-testid="mobile-bottom-nav"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white border-t border-slate-200 grid grid-cols-5"
        >
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 px-1 text-[11px] min-h-[44px] transition-colors ${
                  isActive
                    ? 'text-indigo-600 font-semibold'
                    : 'text-slate-500 hover:text-slate-900 font-medium'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-full">
                  {t(item.shortLabelKey ?? item.labelKey)}
                </span>
              </Link>
            );
          })}
        </nav>

        {/* Global Console Modals */}
        {adminToken && (
          <>
            <RegisterClientModal
              isOpen={showRegisterModal}
              adminToken={adminToken}
              onClose={() => setShowRegisterModal(false)}
              onCreated={(newClient) => {
                setClients((prev) => [newClient, ...prev]);
              }}
            />
            <RotateApprovalKeyModal
              isOpen={showRotateKeyModal}
              adminToken={adminToken}
              onClose={() => setShowRotateKeyModal(false)}
            />
          </>
        )}
      </div>
    </GatewayConsoleContext.Provider>
  );
}
