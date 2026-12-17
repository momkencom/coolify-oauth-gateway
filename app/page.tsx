import OAuthClientsWorkspace from '@/components/OAuthClientsWorkspace';
import { oauthStore } from '@/lib/oauth-store';

export const dynamic = 'force-dynamic';

export default function Page() {
  const initialGatewayConfig = oauthStore.getUpstreamConfigPublic();

  return <OAuthClientsWorkspace initialGatewayConfig={initialGatewayConfig} />;
}
