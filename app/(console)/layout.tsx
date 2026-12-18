import { redirect } from 'next/navigation';
import { oauthStore } from '@/lib/oauth-store';
import EnterpriseConsoleShell from '@/components/EnterpriseConsoleShell';

export const dynamic = 'force-dynamic';

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const initialGatewayConfig = oauthStore.getUpstreamConfigPublic();
  if (oauthStore.needsBootstrap()) {
    redirect('/setup');
  }
  return (
    <EnterpriseConsoleShell initialGatewayConfig={initialGatewayConfig}>
      {children}
    </EnterpriseConsoleShell>
  );
}
