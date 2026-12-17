'use client';

import React, { useState } from 'react';
import { OAuthToken } from '@/types/coolify';
import { Key, Trash2, ShieldCheck, Clock, RefreshCw, Copy, Check } from 'lucide-react';

const initialTokens: OAuthToken[] = [
  {
    id: 'token_1',
    clientId: 'coolify_gpt_client_849201',
    clientName: 'ChatGPT (OpenAI Custom GPT)',
    accessToken: 'at_live_coolify_sec_9918273645',
    refreshToken: 'rt_live_coolify_sec_1122334455',
    scopes: ['coolify:read', 'coolify:write', 'coolify:deploy', 'servers:manage', 'mcp:execute'],
    expiresAt: '2027-01-16T19:30:00.000Z',
    createdAt: '2026-12-14T19:30:00.000Z',
  },
  {
    id: 'token_2',
    clientId: 'coolify_claude_desktop_394821',
    clientName: 'Claude Desktop (MCP Client)',
    accessToken: 'at_live_claude_mcp_5566778899',
    refreshToken: 'rt_live_claude_mcp_9988776655',
    scopes: ['coolify:read', 'coolify:write', 'mcp:execute'],
    expiresAt: '2027-01-16T19:30:00.000Z',
    createdAt: '2026-12-15T19:30:00.000Z',
  }
];

export default function TokenManagerTab() {
  const [tokens, setTokens] = useState<OAuthToken[]>(initialTokens);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleRevoke = (id: string) => {
    setTokens(tokens.filter(t => t.id !== id));
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Active Access Tokens & Sessions</h2>
        <p className="text-sm text-slate-500 mt-1">
          Monitor and revoke active Bearer tokens issued to ChatGPT, Claude, and AI clients for secure Coolify API and MCP server access.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3.5 px-6">AI Client</th>
                <th className="py-3.5 px-6">Access Token</th>
                <th className="py-3.5 px-6">Scopes</th>
                <th className="py-3.5 px-6">Expires In</th>
                <th className="py-3.5 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {tokens.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No active tokens found. All tokens have been revoked or expired.
                  </td>
                </tr>
              ) : (
                tokens.map((token) => (
                  <tr key={token.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <span className="font-semibold text-slate-900 block">{token.clientName}</span>
                          <span className="text-xs text-slate-400 font-mono">ID: {token.clientId}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-6 font-mono text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-700 bg-slate-100 px-2 py-1 rounded-md">{token.accessToken.substring(0, 16)}...</span>
                        <button
                          onClick={() => handleCopy(token.accessToken, token.id)}
                          className="text-slate-400 hover:text-indigo-600 p-1"
                          title="Copy Full Token"
                        >
                          {copiedKey === token.id ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                    </td>
                    <td className="py-4 px-6">
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {token.scopes.map((scope, idx) => (
                          <span key={idx} className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-mono">
                            {scope}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-1.5 text-xs text-slate-600">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>30 Days (Active)</span>
                      </div>
                    </td>
                    <td className="py-4 px-6 text-right">
                      <button
                        onClick={() => handleRevoke(token.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 font-medium text-xs rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Revoke Token
                      </button>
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
