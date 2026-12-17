import FirstSetupPage from '@/components/FirstSetupPage';
import { oauthStore } from '@/lib/oauth-store';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function SetupPage() {
  if (!oauthStore.needsBootstrap()) redirect('/');
  return <FirstSetupPage />;
}
