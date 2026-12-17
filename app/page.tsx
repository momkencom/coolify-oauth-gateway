import OAuthClientsWorkspace from '@/components/OAuthClientsWorkspace';
import { oauthStore } from '@/lib/oauth-store';

export const dynamic = 'force-dynamic';

export default function Page() {
  const initialClients = oauthStore.getClients().map((c) => ({
    ...c,
    activeTokenCount: oauthStore.getActiveTokensCountForClient(c.clientId),
  }));
  const initialGatewayConfig = oauthStore.getUpstreamConfigPublic();

  return (
    <OAuthClientsWorkspace
      initialClients={initialClients}
      initialGatewayConfig={initialGatewayConfig}
    />
  );
}
