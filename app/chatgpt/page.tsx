import EnterpriseConsoleShell from '@/components/EnterpriseConsoleShell';
import ChatGPTClientEmulator from '@/components/ChatGPTClientEmulator';
import { oauthStore } from '@/lib/oauth-store';

export default function ChatGPTPage() {
  const gatewayConfig = oauthStore.getUpstreamConfigPublic();
  return (
    <EnterpriseConsoleShell initialGatewayConfig={gatewayConfig}>
      <ChatGPTClientEmulator />
    </EnterpriseConsoleShell>
  );
}
