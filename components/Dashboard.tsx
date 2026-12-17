'use client';

import React, { useState } from 'react';
import { 
  Shield, Key, Terminal, GitBranch, Play, Activity, 
  Server, Cpu, Database, CheckCircle2, Lock, Sparkles, Layers 
} from 'lucide-react';
import OAuthClientsManager from './OAuthClientsManager';
import TokenManagerTab from './TokenManagerTab';
import McpServerTab from './McpServerTab';
import CoolifyCodebaseTab from './CoolifyCodebaseTab';
import SimulatorTab from './SimulatorTab';
import AuditLogsTab from './AuditLogsTab';

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<'overview' | 'clients' | 'tokens' | 'mcp' | 'codebase' | 'simulator' | 'audit'>('overview');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/25">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-slate-900 text-base leading-snug flex items-center gap-2">
                Coolify OAuth2 & MCP Server Hub
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  v1.0 Production
                </span>
              </h1>
              <p className="text-xs text-slate-500">Secure OAuth2 authentication & Model Context Protocol for ChatGPT & AI clients</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setActiveTab('simulator')}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs rounded-xl shadow-xs transition-all cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Test OAuth & MCP Flow
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex space-x-1 overflow-x-auto border-t border-slate-100 scrollbar-none">
          {[
            { id: 'overview', label: 'Overview', icon: Activity },
            { id: 'clients', label: 'OAuth Clients', icon: Shield },
            { id: 'tokens', label: 'Token Manager', icon: Key },
            { id: 'mcp', label: 'MCP Server', icon: Terminal },
            { id: 'codebase', label: 'Coolify GitHub Review', icon: GitBranch },
            { id: 'simulator', label: 'Live Simulator', icon: Play },
            { id: 'audit', label: 'Audit Logs', icon: Database },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 py-3 px-4 border-b-2 font-medium text-xs sm:text-sm transition-all whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'border-indigo-600 text-indigo-600 bg-indigo-50/50'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50/50'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-indigo-600' : 'text-slate-400'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {activeTab === 'overview' && (
          <div className="space-y-8">
            {/* Hero Welcome Banner */}
            <div className="bg-gradient-to-r from-indigo-900 via-slate-900 to-indigo-950 text-white rounded-3xl p-8 shadow-xl relative overflow-hidden">
              <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
              <div className="max-w-2xl space-y-4 relative z-10">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  ChatGPT & Claude AI Infrastructure Integration
                </span>
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                  Secure OAuth2 & MCP Gateway for Coolify
                </h2>
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
                  Empower ChatGPT, Claude, and AI coding agents to connect securely to your Coolify self-hosted servers using industry-standard OAuth2 authorization flows, granular scope permissions, and Model Context Protocol (MCP) server endpoints.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    onClick={() => setActiveTab('simulator')}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-xl shadow-md transition-all cursor-pointer inline-flex items-center gap-2"
                  >
                    <Play className="w-4 h-4" />
                    Launch Interactive Simulator
                  </button>
                  <button
                    onClick={() => setActiveTab('mcp')}
                    className="px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-medium text-sm rounded-xl transition-all cursor-pointer border border-white/10 inline-flex items-center gap-2"
                  >
                    <Terminal className="w-4 h-4" />
                    View MCP Server Tools
                  </button>
                </div>
              </div>
            </div>

            {/* Quick Metrics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Registered AI Clients</span>
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <Shield className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4 flex items-baseline justify-between">
                  <span className="text-3xl font-extrabold text-slate-900">3</span>
                  <span className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> 100% Active
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">ChatGPT, Claude Desktop, Cursor AI</p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Active Access Tokens</span>
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <Key className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4 flex items-baseline justify-between">
                  <span className="text-3xl font-extrabold text-slate-900">2</span>
                  <span className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Secure Bearer
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">Scoped permissions enforced</p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Coolify Servers</span>
                  <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center">
                    <Server className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4 flex items-baseline justify-between">
                  <span className="text-3xl font-extrabold text-slate-900">3</span>
                  <span className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Online
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">Hetzner, DigitalOcean, Lambda Labs</p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">MCP Tools Available</span>
                  <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                    <Terminal className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-4 flex items-baseline justify-between">
                  <span className="text-3xl font-extrabold text-slate-900">5</span>
                  <span className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> JSON-RPC 2.0
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">Servers, apps, deployments</p>
              </div>
            </div>

            {/* Architecture Highlights */}
            <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm space-y-6">
              <h3 className="text-lg font-bold text-slate-900">How Coolify OAuth2 & MCP Integration Works</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-2 p-5 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-sm">1</div>
                  <h4 className="font-semibold text-slate-900 text-base">OAuth2 Authorization Code Grant</h4>
                  <p className="text-slate-600 text-sm">
                    AI clients like ChatGPT and Claude securely authenticate using Authorization Code flow with PKCE, prompting users to grant specific Coolify permissions.
                  </p>
                </div>
                <div className="space-y-2 p-5 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-sm">2</div>
                  <h4 className="font-semibold text-slate-900 text-base">Model Context Protocol (MCP)</h4>
                  <p className="text-slate-600 text-sm">
                    AI models interact with Coolify via structured JSON-RPC 2.0 tool calls (`list_servers`, `deploy_application`, `get_system_metrics`) protected by OAuth Bearer tokens.
                  </p>
                </div>
                <div className="space-y-2 p-5 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-sm">3</div>
                  <h4 className="font-semibold text-slate-900 text-base">Coolify Codebase Integration</h4>
                  <p className="text-slate-600 text-sm">
                    Built to integrate directly with <span className="font-mono text-indigo-600">coolifyio/coolify</span> Laravel backend controllers and Sanctum token middleware.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'clients' && <OAuthClientsManager />}
        {activeTab === 'tokens' && <TokenManagerTab />}
        {activeTab === 'mcp' && <McpServerTab />}
        {activeTab === 'codebase' && <CoolifyCodebaseTab />}
        {activeTab === 'simulator' && <SimulatorTab />}
        {activeTab === 'audit' && <AuditLogsTab />}
      </main>
    </div>
  );
}
