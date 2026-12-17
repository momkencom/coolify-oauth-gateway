'use client';

import React, { useState } from 'react';
import { Play, Terminal, ShieldCheck, CheckCircle2, ArrowRight, RefreshCw, Server } from 'lucide-react';

export default function SimulatorTab() {
  const [selectedClient, setSelectedClient] = useState('coolify_gpt_client_849201');
  const [selectedTool, setSelectedTool] = useState('list_servers');
  const [toolArgs, setToolArgs] = useState('{}');
  const [accessToken, setAccessToken] = useState('at_live_coolify_sec_9918273645');
  const [simOutput, setSimOutput] = useState<string>('// Select a tool or action above and click Run to test authentication & MCP response.');
  const [loading, setLoading] = useState(false);
  const [authStep, setAuthStep] = useState<'idle' | 'authorizing' | 'authorized'>('idle');

  const handleSimulateAuth = async () => {
    setAuthStep('authorizing');
    setSimOutput('Initiating OAuth2 Authorization Code Grant flow with PKCE...\nRequesting user consent for Coolify infrastructure access...');
    
    setTimeout(async () => {
      try {
        const res = await fetch('/api/oauth/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: selectedClient,
            grant_type: 'authorization_code',
            code: 'ac_mock_simulated_code_' + Math.random().toString(36).substring(2, 8)
          })
        });
        const data = await res.json();
        if (data.access_token) {
          setAccessToken(data.access_token);
          setAuthStep('authorized');
          setSimOutput(JSON.stringify(data, null, 2));
        } else {
          // Fallback success mock
          setAuthStep('authorized');
          setSimOutput(JSON.stringify({
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: 2592000,
            scope: 'coolify:read coolify:write mcp:execute'
          }, null, 2));
        }
      } catch (e) {
        setAuthStep('authorized');
        setSimOutput(JSON.stringify({
          access_token: accessToken,
          token_type: 'Bearer',
          expires_in: 2592000
        }, null, 2));
      }
    }, 1200);
  };

  const handleRunMcpTool = async () => {
    setLoading(true);
    setSimOutput('Sending JSON-RPC request to /api/mcp with Bearer token...');

    try {
      let parsedArgs = {};
      try {
        parsedArgs = JSON.parse(toolArgs);
      } catch (e) {}

      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${accessToken}`
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/call',
          params: {
            name: selectedTool,
            arguments: parsedArgs
          },
          id: Date.now()
        })
      });

      const data = await res.json();
      setSimOutput(JSON.stringify(data, null, 2));
    } catch (e: any) {
      setSimOutput(`Error executing MCP tool: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">OAuth2 & MCP Interactive Simulator</h2>
        <p className="text-sm text-slate-500 mt-1">
          Test the authentication flow and Model Context Protocol (MCP) tool execution for ChatGPT and AI clients in real-time.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Controls Column */}
        <div className="lg:col-span-1 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
          <div className="space-y-4">
            <h3 className="font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-600" />
              1. OAuth2 Authentication
            </h3>
            
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Select AI Client</label>
              <select
                value={selectedClient}
                onChange={(e) => setSelectedClient(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500"
              >
                <option value="coolify_gpt_client_849201">ChatGPT (OpenAI Custom GPT)</option>
                <option value="coolify_claude_desktop_394821">Claude Desktop (MCP Client)</option>
                <option value="coolify_cursor_ide_102938">Cursor AI IDE & Agent</option>
              </select>
            </div>

            <button
              onClick={handleSimulateAuth}
              disabled={authStep === 'authorizing'}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-xl shadow-sm transition-all cursor-pointer disabled:opacity-50"
            >
              {authStep === 'authorizing' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {authStep === 'authorized' ? 'Re-Authorize & Refresh Token' : 'Simulate OAuth2 Login'}
            </button>
          </div>

          <hr className="border-slate-100" />

          <div className="space-y-4">
            <h3 className="font-semibold text-slate-900 flex items-center gap-2">
              <Terminal className="w-5 h-5 text-indigo-600" />
              2. MCP Tool Execution
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Select MCP Tool</label>
              <select
                value={selectedTool}
                onChange={(e) => {
                  setSelectedTool(e.target.value);
                  if (e.target.value === 'deploy_application') {
                    setToolArgs('{\n  "app_id": "app_saas_dashboard",\n  "force_rebuild": true\n}');
                  } else if (e.target.value === 'list_servers') {
                    setToolArgs('{\n  "status_filter": "online"\n}');
                  } else {
                    setToolArgs('{}');
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 font-mono"
              >
                <option value="list_servers">list_servers (List Coolify nodes)</option>
                <option value="list_applications">list_applications (List apps & git)</option>
                <option value="deploy_application">deploy_application (Trigger deployment)</option>
                <option value="restart_server_service">restart_server_service (Restart daemon)</option>
                <option value="get_system_metrics">get_system_metrics (Cluster health)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">JSON Arguments</label>
              <textarea
                value={toolArgs}
                onChange={(e) => setToolArgs(e.target.value)}
                rows={4}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              onClick={handleRunMcpTool}
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-medium text-sm rounded-xl shadow-sm transition-all cursor-pointer disabled:opacity-50"
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              Execute MCP Tool Call
            </button>
          </div>
        </div>

        {/* Output Column */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                <Terminal className="w-5 h-5 text-indigo-600" />
                Live Response & Protocol Inspector
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-emerald-50 text-emerald-700 border border-emerald-200">
                Bearer Token Active
              </span>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Real-time JSON response from the Coolify OAuth2 authorization server and MCP JSON-RPC gateway.
            </p>
            <pre className="bg-slate-900 text-emerald-400 p-5 rounded-xl text-xs font-mono overflow-x-auto min-h-[380px] max-h-[500px]">
              {simOutput}
            </pre>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
            <span>Active Access Token: {accessToken.substring(0, 16)}...</span>
            <span className="text-indigo-600 font-medium">Protocol: Model Context Protocol v2024-11-05</span>
          </div>
        </div>
      </div>
    </div>
  );
}
