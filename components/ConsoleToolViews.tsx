'use client';

import React from 'react';
import AuditAndSessionsTab from './AuditAndSessionsTab';
import OAuthFlowSimulator from './OAuthFlowSimulator';
import McpProtocolTester from './McpProtocolTester';
import { useGatewayConsole } from './EnterpriseConsoleShell';
import { useI18n } from './I18nProvider';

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

export function SimulatorRouteView() {
  const { adminToken, clients, origin, fetchClients, openRegisterModal } = useGatewayConsole();
  const { t } = useI18n();
  return (
    <div className="space-y-6" data-testid="simulator-route-view">
      <div className="max-w-3xl space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
          {t('simulatorHeading')}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          {t('simulatorSubheading')}
        </p>
      </div>
      <OAuthFlowSimulator
        adminToken={adminToken}
        clients={clients}
        origin={origin}
        onTokensChanged={() => void fetchClients()}
        onRegisterClient={openRegisterModal}
      />
    </div>
  );
}

export function McpTesterRouteView() {
  const { adminToken, clients, gatewayConfig, fetchClients } = useGatewayConsole();
  const { t } = useI18n();
  return (
    <div className="space-y-6" data-testid="mcp-tester-route-view">
      <div className="max-w-3xl space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
          {t('mcpHeading')}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          {t('mcpSubheading')}
        </p>
      </div>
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
