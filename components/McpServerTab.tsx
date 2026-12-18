'use client';

import React, { useState } from 'react';
import { mcpTools } from '@/lib/mcp-catalog';
import { Cpu, Terminal, Copy, Check, BookOpen, Layers, Server } from 'lucide-react';

export default function McpServerTab() {
  const [copiedSection, setCopiedSection] = useState<string | null>(null);

  const handleCopy = (text: string, section: string) => {
    navigator.clipboard.writeText(text);
    setCopiedSection(section);
    setTimeout(() => setCopiedSection(null), 2000);
  };

  const claudeConfigJson = JSON.stringify({
    mcpServers: {
      coolify: {
        command: "npx",
        args: ["-y", "@coolify/mcp-server"],
        env: {
          COOLIFY_API_URL: "https://app.coolify.io/api/v1",
          COOLIFY_OAUTH_TOKEN: "at_live_coolify_sec_9918273645"
        }
      }
    }
  }, null, 2);

  const chatgptOpenApiYaml = `openapi: 3.1.0
info:
  title: Coolify MCP & AI Gateway API
  description: Secure Model Context Protocol server for managing Coolify infrastructure via ChatGPT.
  version: 1.0.0
servers:
  - url: https://ais-dev-qbovaivovd4bgxq3qag4ew-521036026458.europe-west2.run.app/api
paths:
  /mcp:
    post:
      summary: Execute MCP Tool (list_servers, deploy_application, etc.)
      operationId: executeMcpTool
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                jsonrpc:
                  type: string
                  example: "2.0"
                method:
                  type: string
                  example: "tools/call"
                params:
                  type: object
                  properties:
                    name:
                      type: string
                      example: "list_servers"
                    arguments:
                      type: object
                id:
                  type: integer
                  example: 1
      responses:
        '200':
          description: Successful execution result`;

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Model Context Protocol (MCP) Server</h2>
        <p className="text-sm text-slate-500 mt-1">
          Connect ChatGPT, Claude, and AI clients securely using Model Context Protocol JSON-RPC endpoints and OAuth2 authentication.
        </p>
      </div>

      {/* MCP Tools Grid */}
      <div>
        <h3 className="text-base font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <Terminal className="w-5 h-5 text-indigo-600" />
          Available MCP Tools for AI Clients ({mcpTools.length})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {mcpTools.map((tool) => (
            <div key={tool.name} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:border-indigo-300 transition-all">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100">
                  {tool.name}
                </span>
                <span className="text-xs text-slate-400 font-mono">JSON-RPC 2.0</span>
              </div>
              <p className="text-sm text-slate-600 mt-3">{tool.description}</p>
              
              {tool.inputSchema.required && tool.inputSchema.required.length > 0 && (
                <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">Required Parameters:</span>
                  <span className="font-mono text-indigo-600">{tool.inputSchema.required.join(', ')}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Configuration Guides for ChatGPT & Claude */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Claude Desktop Config */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                <Layers className="w-5 h-5 text-indigo-600" />
                Claude Desktop Configuration
              </h3>
              <button
                onClick={() => handleCopy(claudeConfigJson, 'claude')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors"
              >
                {copiedSection === 'claude' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                Copy Config
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Add this configuration to your Claude Desktop config file (`claude_desktop_config.json`) to connect Claude directly to Coolify.
            </p>
            <pre className="bg-slate-900 text-slate-100 p-4 rounded-xl text-xs font-mono overflow-x-auto">
              {claudeConfigJson}
            </pre>
          </div>
        </div>

        {/* ChatGPT Custom GPT Action schema */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-900 flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-indigo-600" />
                ChatGPT Custom Actions OpenAPI Schema
              </h3>
              <button
                onClick={() => handleCopy(chatgptOpenApiYaml, 'chatgpt')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors"
              >
                {copiedSection === 'chatgpt' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                Copy Schema
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Paste this OpenAPI schema into your OpenAI Custom GPT Action configuration with OAuth2 authentication.
            </p>
            <pre className="bg-slate-900 text-slate-100 p-4 rounded-xl text-xs font-mono overflow-x-auto max-h-[220px]">
              {chatgptOpenApiYaml}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
