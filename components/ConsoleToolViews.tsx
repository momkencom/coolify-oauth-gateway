'use client';

import React from 'react';
import AuditAndSessionsTab from './AuditAndSessionsTab';
import McpProtocolTester from './McpProtocolTester';
import { useGatewayConsole } from './EnterpriseConsoleShell';

export function AuditRouteView() {
  const { adminToken, clients, fetchClients } = useGatewayConsole();
  return (
    <AuditAndSessionsTab
      adminToken={adminToken}
      clients={clients}
      onTokensChanged={() => void fetchClients()}
    />
  );
}

export function McpTesterRouteView() {
  const { adminToken, clients, gatewayConfig, fetchClients } = useGatewayConsole();
  return (
    <div data-testid="mcp-tester-route-view">
      <McpProtocolTester
        adminToken={adminToken}
        clients={clients}
        upstreamType={gatewayConfig.targetType}
        upstreamUrl={gatewayConfig.targetUrl}
        onTokensChanged={() => void fetchClients()}
      />
    </div>
  );
}
