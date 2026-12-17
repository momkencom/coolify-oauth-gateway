import OAuthClientsWorkspace from '@/components/OAuthClientsWorkspace';
import { oauthStore } from '@/lib/oauth-store';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function Page() {
  const initialGatewayConfig = oauthStore.getUpstreamConfigPublic();
  if (oauthStore.needsBootstrap()) redirect('/setup');
  return <OAuthClientsWorkspace initialGatewayConfig={initialGatewayConfig} />;
}
