import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, IBM_Plex_Mono, Noto_Sans_Arabic } from 'next/font/google';
import { I18nProvider } from '@/components/I18nProvider';
import { ThemeProvider } from '@/components/ThemeProvider';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-mono',
  display: 'swap',
});

const notoArabic = Noto_Sans_Arabic({
  subsets: ['arabic'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-arabic',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Coolify Enterprise Gateway — OAuth2 & MCP Control Plane',
  description:
    'Enterprise OAuth2 and Model Context Protocol gateway for managing AI client integrations, live security auditing, token revocation, and Coolify infrastructure access.',
  openGraph: {
    title: 'Coolify Enterprise Gateway — OAuth2 & MCP Control Plane',
    description:
      'Enterprise OAuth2 and Model Context Protocol gateway for managing AI client integrations, live security auditing, token revocation, and Coolify infrastructure access.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Coolify Enterprise Gateway — OAuth2 & MCP Control Plane',
    description:
      'Enterprise OAuth2 and Model Context Protocol gateway for managing AI client integrations, live security auditing, token revocation, and Coolify infrastructure access.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      dir="ltr"
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${ibmPlexMono.variable} ${notoArabic.variable}`}
    >
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-slate-50 text-slate-900 selection:bg-indigo-100 selection:text-indigo-900"
      >
        <ThemeProvider>
          <I18nProvider>{children}</I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
