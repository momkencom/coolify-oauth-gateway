import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken } from '@/lib/gateway-utils';
import { summarizeClientUsage } from '@/lib/security-policy';

export async function GET(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const clientId = req.nextUrl.searchParams.get('clientId')?.trim() || '';
  const statusFilter = req.nextUrl.searchParams.get('status')?.trim() || 'all';

  const allLogs = oauthStore.getAuditLogs();
  let logs = allLogs;
  if (clientId) {
    const client = oauthStore.getClientByClientId(clientId);
    logs = logs.filter(
      (log) =>
        (client && log.clientName === client.name) ||
        log.details.includes(clientId)
    );
  }
  if (statusFilter && statusFilter !== 'all') {
    logs = logs.filter((log) => log.status === statusFilter);
  }

  const activeTokens = oauthStore.getActiveTokens(clientId || undefined);
  const usageStats = summarizeClientUsage(
    oauthStore.getClients(),
    allLogs,
    oauthStore.getActiveTokens()
  );

  return NextResponse.json({
    logs,
    activeTokens,
    usageStats,
  });
}
