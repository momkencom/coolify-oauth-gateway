'use client';

import React, { useState, useEffect } from 'react';
import { OAuthClient } from '@/types/coolify';
import { Shield, Plus, Key, Copy, Check, Trash2, Globe, Cpu } from 'lucide-react';

const initialClientsList: OAuthClient[] = [
  {
    id: 'client_chatgpt',
    clientId: 'coolify_gpt_client_849201',
    clientSecret: 'cs_live_9f8e7d6c5b4a3z2y1w',
    name: 'ChatGPT (OpenAI Custom GPT)',
    description: 'Secure connection for OpenAI ChatGPT custom actions to manage Coolify servers and deployments.',
    redirectUris: ['https://chatgpt.com/aip/auth/oauth_callback', 'https://chat.openai.com/aip/auth/oauth_callback'],
    grants: ['authorization_code', 'refresh_token'],
    scopes: ['coolify:read', 'coolify:write', 'coolify:deploy', 'servers:manage', 'mcp:execute'],
    isTrusted: true,
    createdAt: '2026-11-16T19:30:00.000Z',
  },
  {
    id: 'client_claude',
    clientId: 'coolify_claude_desktop_394821',
    clientSecret: 'cs_live_3a4b5c6d7e8f9g0h1i',
    name: 'Claude Desktop (MCP Client)',
    description: 'Model Context Protocol connector for Claude Desktop app to interact with Coolify infra via local MCP bridge.',
    redirectUris: ['http://localhost:3000/oauth/callback', 'http://127.0.0.1:8080/callback'],
    grants: ['authorization_code', 'refresh_token'],
    scopes: ['coolify:read', 'coolify:write', 'mcp:execute'],
    isTrusted: true,
    createdAt: '2026-12-01T19:30:00.000Z',
  },
  {
    id: 'client_cursor',
    clientId: 'coolify_cursor_ide_102938',
    clientSecret: 'cs_live_1z2y3x4w5v6u7t8s9r',
    name: 'Cursor AI IDE & Agent',
    description: 'AI code editor extension for provisioning preview environments and managing Coolify deployments directly.',
    redirectUris: ['vscode://coolify.cursor-extension/auth', 'https://cursor.com/auth/callback'],
    grants: ['authorization_code', 'refresh_token', 'client_credentials'],
    scopes: ['coolify:read', 'coolify:deploy', 'databases:manage'],
    isTrusted: false,
    createdAt: '2026-12-11T19:30:00.000Z',
  }
];

export default function OAuthClientsManager() {
  const [clients, setClients] = useState<OAuthClient[]>(initialClientsList);
  const [loading, setLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New client form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [redirectUri, setRedirectUri] = useState('https://chatgpt.com/aip/auth/oauth_callback');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    'coolify:read', 'coolify:write', 'coolify:deploy', 'mcp:execute'
  ]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCreateClient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name) return;

    const newClient: OAuthClient = {
      id: 'client_' + Math.random().toString(36).substr(2, 9),
      clientId: 'coolify_ai_' + Math.random().toString(36).substring(2, 10),
      clientSecret: 'cs_live_' + Math.random().toString(36).substring(2, 15),
      name,
      description: description || 'Custom AI Client integration',
      redirectUris: [redirectUri],
      grants: ['authorization_code', 'refresh_token'],
      scopes: selectedScopes,
      isTrusted: false,
      createdAt: new Date().toISOString(),
    };

    setClients([newClient, ...clients]);
    setName('');
    setDescription('');
    setShowCreateModal(false);
  };

  const handleDelete = (id: string) => {
    setClients(clients.filter(c => c.id !== id));
  };

  const toggleScope = (scope: string) => {
    if (selectedScopes.includes(scope)) {
      setSelectedScopes(selectedScopes.filter(s => s !== scope));
    } else {
      setSelectedScopes([...selectedScopes, scope]);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">OAuth2 Clients & AI Integrations</h2>
          <p className="text-sm text-slate-500 mt-1">
            Manage authorized AI clients (ChatGPT, Claude, Cursor) connecting securely to Coolify via OAuth2 and Model Context Protocol.
          </p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-xl shadow-sm transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Register New OAuth Client
        </button>
      </div>

      {/* Clients Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {clients.map((client) => (
          <div key={client.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between hover:border-indigo-300 transition-all">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900 text-base">{client.name}</h3>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 mt-0.5">
                      {client.isTrusted ? 'Verified Partner' : 'Standard App'}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => handleDelete(client.id)}
                  className="text-slate-400 hover:text-red-600 p-1 rounded-lg transition-colors"
                  title="Revoke Client"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <p className="text-sm text-slate-600 mt-3 line-clamp-2">{client.description}</p>

              {/* Credentials Box */}
              <div className="mt-4 space-y-2 bg-slate-50 rounded-xl p-3 border border-slate-100 font-mono text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-sans font-medium">Client ID:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-800 truncate max-w-[140px]">{client.clientId}</span>
                    <button
                      onClick={() => handleCopy(client.clientId, client.id + '_id')}
                      className="text-slate-400 hover:text-indigo-600 p-0.5"
                      title="Copy Client ID"
                    >
                      {copiedId === client.id + '_id' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-sans font-medium">Client Secret:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-800 truncate max-w-[140px]">••••••••••••</span>
                    <button
                      onClick={() => handleCopy(client.clientSecret, client.id + '_sec')}
                      className="text-slate-400 hover:text-indigo-600 p-0.5"
                      title="Copy Client Secret"
                    >
                      {copiedId === client.id + '_sec' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Scopes */}
              <div className="mt-4">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Authorized Scopes</span>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {client.scopes.map((scope, idx) => (
                    <span key={idx} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-mono">
                      {scope}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
              <span>Created: {new Date(client.createdAt).toLocaleDateString()}</span>
              <span className="text-indigo-600 font-medium">OAuth 2.0 + PKCE</span>
            </div>
          </div>
        ))}
      </div>

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Register New AI OAuth Client</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-xl"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleCreateClient} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Client Name / AI Tool</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Gemini Code Assist / Custom Agent"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  placeholder="What is this AI client used for?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">OAuth Redirect URI</label>
                <input
                  type="url"
                  required
                  value={redirectUri}
                  onChange={(e) => setRedirectUri(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Select Scopes & Permissions</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    'coolify:read', 'coolify:write', 'coolify:deploy',
                    'servers:manage', 'databases:manage', 'mcp:execute'
                  ].map((scope) => (
                    <label key={scope} className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs font-mono">
                      <input
                        type="checkbox"
                        checked={selectedScopes.includes(scope)}
                        onChange={() => toggleScope(scope)}
                        className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                      />
                      <span className="text-slate-700">{scope}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium shadow-sm"
                >
                  Generate Credentials
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
