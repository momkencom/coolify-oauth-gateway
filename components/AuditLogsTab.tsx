'use client';

import React, { useState } from 'react';
import { AuditLog } from '@/types/coolify';
import { ShieldAlert, CheckCircle2, XCircle, Clock, Search } from 'lucide-react';

const initialLogs: AuditLog[] = [
  {
    id: 'log_1',
    timestamp: '2026-12-16T19:30:00.000Z',
    clientName: 'ChatGPT (OpenAI Custom GPT)',
    action: 'MCP Tool Execution: list_servers',
    endpoint: '/api/mcp',
    status: 'success',
    details: 'Successfully retrieved 3 online Coolify servers for AI inspection.',
  },
  {
    id: 'log_2',
    timestamp: '2026-12-16T19:15:00.000Z',
    clientName: 'Claude Desktop (MCP Client)',
    action: 'Token Exchange (Authorization Code)',
    endpoint: '/api/oauth/token',
    status: 'success',
    details: 'Issued access token with scopes: coolify:read, coolify:write, mcp:execute.',
  },
  {
    id: 'log_3',
    timestamp: '2026-12-16T18:30:00.000Z',
    clientName: 'ChatGPT (OpenAI Custom GPT)',
    action: 'Token Introspection',
    endpoint: '/api/oauth/introspect',
    status: 'success',
    details: 'Token verified active for client coolify_gpt_client_849201.',
  }
];

export default function AuditLogsTab() {
  const [logs] = useState<AuditLog[]>(initialLogs);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredLogs = logs.filter(l => 
    l.clientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    l.action.toLowerCase().includes(searchQuery.toLowerCase()) ||
    l.details.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Security Audit & Activity Logs</h2>
          <p className="text-sm text-slate-500 mt-1">
            Real-time trail of OAuth2 authentication requests, token exchanges, scope grants, and MCP tool executions.
          </p>
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Search audit logs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 pr-4 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 w-full sm:w-64"
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3.5 px-6">Status</th>
                <th className="py-3.5 px-6">Timestamp</th>
                <th className="py-3.5 px-6">AI Client</th>
                <th className="py-3.5 px-6">Action</th>
                <th className="py-3.5 px-6">Endpoint</th>
                <th className="py-3.5 px-6">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No matching audit logs found.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="py-4 px-6">
                      {log.status === 'success' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Success
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200">
                          <XCircle className="w-3.5 h-3.5" />
                          Error
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-6 text-xs text-slate-500 font-mono">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-4 px-6 font-semibold text-slate-900">
                      {log.clientName}
                    </td>
                    <td className="py-4 px-6 font-mono text-xs text-indigo-600 font-medium">
                      {log.action}
                    </td>
                    <td className="py-4 px-6 font-mono text-xs text-slate-600">
                      {log.endpoint}
                    </td>
                    <td className="py-4 px-6 text-xs text-slate-600 max-w-xs truncate" title={log.details}>
                      {log.details}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
