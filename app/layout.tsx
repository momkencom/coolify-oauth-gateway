import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono, Noto_Sans_Arabic } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
});

const notoArabic = Noto_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-arabic',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'Coolify — OAuth2 Clients & AI Integrations',
  description:
    'Manage authorized AI clients (ChatGPT, Claude, Cursor) connecting securely to Coolify via OAuth2 and Model Context Protocol.',
  openGraph: {
    title: 'Coolify — OAuth2 Clients & AI Integrations',
    description:
      'Manage authorized AI clients (ChatGPT, Claude, Cursor) connecting securely to Coolify via OAuth2 and Model Context Protocol.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Coolify — OAuth2 Clients & AI Integrations',
    description:
      'Manage authorized AI clients (ChatGPT, Claude, Cursor) connecting securely to Coolify via OAuth2 and Model Context Protocol.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${plusJakarta.variable} ${jetbrainsMono.variable} ${notoArabic.variable}`}>
      <body suppressHydrationWarning className="font-sans antialiased bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}
