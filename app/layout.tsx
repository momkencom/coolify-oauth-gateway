import type { Metadata } from 'next';
import './globals.css';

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
    <html lang="en">
      <body suppressHydrationWarning className="font-sans antialiased bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}
