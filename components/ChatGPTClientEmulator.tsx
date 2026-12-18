'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Bot,
  Send,
  Key,
  Terminal,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  Layers,
  ArrowRight,
} from 'lucide-react';
import { useI18n } from './I18nProvider';
import { useGatewayConsole } from './EnterpriseConsoleShell';
import { generatePkcePair } from '@/lib/mcp-tester-utils';
import { generateOAuthState, nextRpcId } from '@/lib/oauth-simulator-utils';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant' | 'system' | 'tool';
  text: string;
  timestamp: string;
  toolCall?: {
    name: string;
    args: Record<string, unknown>;
    result?: unknown;
    status: 'pending' | 'success' | 'error';
  };
}

export default function ChatGPTClientEmulator() {
  const { t } = useI18n();
  const { clients, origin, adminToken } = useGatewayConsole();

  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const effectiveClientId = selectedClientId || (clients[0] ? clients[0].clientId : '');
  const [accessToken, setAccessToken] = useState<string>('');
  const [tokenScope, setTokenScope] = useState<string>('');
  const [handshakeStatus, setHandshakeStatus] = useState<'idle' | 'authorizing' | 'exchanging' | 'connected' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Chat conversation state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState<string>('');
  const [isExecutingTool, setIsExecutingTool] = useState<boolean>(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleConnectChatGPT = async () => {
    setHandshakeStatus('authorizing');
    setErrorMessage(null);
    const client = clients.find((c) => c.clientId === effectiveClientId);
    if (!client) {
      setHandshakeStatus('error');
      setErrorMessage('Select an authorized OAuth2 client first.');
      return;
    }

    try {
      const pkce = await generatePkcePair();
      const redirectUri = client.redirectUris[0] || `${origin}/oauth/callback`;

      // Request authorization code from API
      const authRes = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          client_id: client.clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: client.scopes.join(' '),
          state: generateOAuthState(),
          code_challenge: pkce.codeChallenge,
          code_challenge_method: 'S256',
          resource: `${origin}/server/mcp`,
          approval_mode: 'admin_session',
        }),
      });

      const authData = await authRes.json();
      if (!authRes.ok) {
        throw new Error(authData.error_description || authData.error || 'Authorization failed');
      }

      setHandshakeStatus('exchanging');

      // Exchange code for token
      const tokenRes = await fetch('/api/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: client.clientId,
          code: authData.code,
          redirect_uri: redirectUri,
          code_verifier: pkce.codeVerifier,
          resource: `${origin}/server/mcp`,
        }),
      });

      const tokenData = await tokenRes.json();
      if (!tokenRes.ok) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
      }

      setAccessToken(tokenData.access_token);
      setTokenScope(tokenData.scope || client.scopes.join(' '));
      setHandshakeStatus('connected');

      const initialId = 'msg_' + nextRpcId();
      setMessages([
        {
          id: initialId,
          sender: 'assistant',
          text: `Hello! I am ChatGPT connected to your Coolify Gateway via OAuth2 (${client.name}). My Model Context Protocol (MCP) toolset is active and authenticated with scope [${tokenData.scope || client.scopes.join(' ')}]. How can I manage your servers or applications today?`,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    } catch (err: unknown) {
      setHandshakeStatus('error');
      setErrorMessage(err instanceof Error ? err.message : 'ChatGPT OAuth2 handshake failed.');
    }
  };

  const handleSendMessage = async (customPrompt?: string) => {
    const textToSend = customPrompt || inputText;
    if (!textToSend.trim()) return;

    if (!accessToken) {
      setErrorMessage('Please connect and authorize ChatGPT with an OAuth2 Bearer token first.');
      return;
    }

    const userMsgId = 'msg_' + nextRpcId();
    const newMessages: ChatMessage[] = [
      ...messages,
      {
        id: userMsgId,
        sender: 'user',
        text: textToSend,
        timestamp: new Date().toLocaleTimeString(),
      },
    ];
    setMessages(newMessages);
    if (!customPrompt) setInputText('');

    const lower = textToSend.toLowerCase();
    let toolName = 'list_servers';
    let toolArgs: Record<string, unknown> = {};

    if (lower.includes('app') || lower.includes('applications') || lower.includes('service')) {
      toolName = 'list_applications';
    } else if (lower.includes('server') || lower.includes('servers') || lower.includes('nodes')) {
      toolName = 'list_servers';
    } else if (lower.includes('status') || lower.includes('health') || lower.includes('gateway')) {
      toolName = 'get_gateway_status';
    } else if (lower.includes('deploy') || lower.includes('restart')) {
      toolName = 'deploy_application';
      toolArgs = { uuid: 'sample_app_uuid_123' };
    }

    setIsExecutingTool(true);

    const assistantMsgId = 'msg_' + nextRpcId();

    setMessages([
      ...newMessages,
      {
        id: assistantMsgId,
        sender: 'assistant',
        text: `Consulting Coolify MCP Gateway via tool \`${toolName}\` using OAuth2 Bearer token...`,
        timestamp: new Date().toLocaleTimeString(),
        toolCall: {
          name: toolName,
          args: toolArgs,
          status: 'pending',
        },
      },
    ]);

    try {
      const rpcBody = {
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name: toolName, arguments: toolArgs },
        id: nextRpcId(),
      };

      const res = await fetch('/server/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(rpcBody),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error?.message || `Gateway returned HTTP ${res.status}`);
      }

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === assistantMsgId) {
            return {
              ...m,
              text: `Successfully executed MCP tool \`${toolName}\` via Coolify Gateway.`,
              toolCall: {
                name: toolName,
                args: toolArgs,
                result: data,
                status: 'success',
              },
            };
          }
          return m;
        })
      );
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'MCP execution failed';
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === assistantMsgId) {
            return {
              ...m,
              text: `MCP Tool execution failed: ${errMsg}`,
              toolCall: {
                name: toolName,
                args: toolArgs,
                result: { error: errMsg },
                status: 'error',
              },
            };
          }
          return m;
        })
      );
    } finally {
      setIsExecutingTool(false);
    }
  };

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-16" data-testid="chatgpt-emulator-view">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
            <Bot className="w-3.5 h-3.5" />
            <span>ChatGPT GPTs Integration Emulator</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            ChatGPT Custom Connector & MCP Testing
          </h1>
          <p className="text-sm text-slate-600">
            Test how ChatGPT connects to your Coolify gateway via OAuth2 Authorization Code flow and Model Context Protocol (MCP) Streamable HTTP transport.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/simulator"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 shadow-sm transition-colors"
          >
            <Layers className="w-4 h-4 text-slate-500" />
            <span>OAuth2 Flow Simulator</span>
          </Link>
          <Link
            href="/mcp-tester"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white shadow-sm transition-colors"
          >
            <Terminal className="w-4 h-4" />
            <span>MCP Protocol Inspector</span>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Connector Configuration & Auth Handshake */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Key className="w-4 h-4 text-indigo-600" />
              <span>1. ChatGPT Connector Handshake</span>
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Select Authorized OAuth2 Client
                </label>
                <select
                  value={effectiveClientId}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.clientId}>
                      {c.name} ({c.clientId})
                    </option>
                  ))}
                </select>
                {clients.length === 0 && (
                  <p className="text-xs text-amber-600 mt-1">
                    No clients registered. Create one in the{' '}
                    <Link href="/clients" className="underline font-medium">
                      Clients Directory
                    </Link>
                    .
                  </p>
                )}
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs font-mono text-slate-700">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">MCP Stream Endpoint:</span>
                  <span className="text-slate-900 font-semibold">{origin}/server/mcp</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Auth Server Metadata:</span>
                  <span className="text-slate-900 font-semibold">{origin}/.well-known/oauth-authorization-server</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Protected Resource:</span>
                  <span className="text-slate-900 font-semibold">{origin}/.well-known/oauth-protected-resource/server/mcp</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleConnectChatGPT}
                disabled={handshakeStatus === 'authorizing' || handshakeStatus === 'exchanging' || clients.length === 0}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-sm font-medium shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {handshakeStatus === 'authorizing' || handshakeStatus === 'exchanging' ? (
                  <>
                    <RotateCcw className="w-4 h-4 animate-spin" />
                    <span>Performing PKCE & Token Exchange...</span>
                  </>
                ) : handshakeStatus === 'connected' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                    <span>ChatGPT Connected & Authorized</span>
                  </>
                ) : (
                  <>
                    <Bot className="w-4 h-4" />
                    <span>Authorize ChatGPT Connector</span>
                  </>
                )}
              </button>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-red-500 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {handshakeStatus === 'connected' && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-emerald-900">Active Bearer Token</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-200 text-emerald-800">
                      Scope: {tokenScope}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-white border border-emerald-200 text-[11px] font-mono text-slate-700 break-all">
                    {accessToken}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Quick Prompt Suggestions */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              <span>Suggested ChatGPT Prompts</span>
            </h3>
            <div className="space-y-2">
              {[
                'List all active Coolify servers',
                'Show deployed applications and services',
                'Check gateway upstream health and status',
                'Deploy sample application to production',
              ].map((promptText, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(promptText)}
                  disabled={handshakeStatus !== 'connected' || isExecutingTool}
                  className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50 text-xs text-slate-700 font-medium transition-all flex items-center justify-between group disabled:opacity-50 cursor-pointer"
                >
                  <span>{promptText}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 transition-colors" />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Emulated ChatGPT Chat Interface */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm flex flex-col h-[640px]">
          {/* Chat Top Bar */}
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-sm">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900">ChatGPT (Coolify Assistant GPT)</div>
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${handshakeStatus === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'}`} />
                  <span>{handshakeStatus === 'connected' ? 'Connected via MCP Streamable HTTP' : 'Waiting for OAuth2 Handshake'}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMessages([])}
                className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 transition-colors"
                title="Clear Chat"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages Container */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-slate-50/50">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                  <Bot className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-900">Ready to chat with your Coolify infrastructure</h3>
                  <p className="text-xs text-slate-500 max-w-sm">
                    Authorize the ChatGPT connector on the left to start executing MCP tool calls securely through the OAuth2 gateway.
                  </p>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.sender === 'assistant' && (
                    <div className="w-8 h-8 rounded-xl bg-emerald-600 shrink-0 flex items-center justify-center text-white shadow-sm">
                      <Bot className="w-4 h-4" />
                    </div>
                  )}
                  <div
                    className={`max-w-[80%] rounded-2xl px-4 py-3 space-y-2.5 text-xs sm:text-sm ${
                      msg.sender === 'user'
                        ? 'bg-indigo-600 text-white rounded-br-xs'
                        : 'bg-white border border-slate-200 text-slate-900 rounded-bl-xs shadow-xs'
                    }`}
                  >
                    <div>{msg.text}</div>

                    {msg.toolCall && (
                      <div className="mt-2 rounded-xl bg-slate-900 text-slate-100 p-3 font-mono text-[11px] space-y-2 overflow-x-auto border border-slate-800">
                        <div className="flex items-center justify-between text-slate-400 border-b border-slate-800 pb-1.5">
                          <span className="flex items-center gap-1.5 text-indigo-400 font-semibold">
                            <Terminal className="w-3.5 h-3.5" />
                            <span>MCP Tool: {msg.toolCall.name}</span>
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] ${
                            msg.toolCall.status === 'success' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' :
                            msg.toolCall.status === 'error' ? 'bg-red-950 text-red-300 border border-red-800' :
                            'bg-amber-950 text-amber-300 border border-amber-800 animate-pulse'
                          }`}>
                            {msg.toolCall.status}
                          </span>
                        </div>
                        {msg.toolCall.result !== undefined && (
                          <pre className="text-[10px] text-emerald-300 max-h-48 overflow-y-auto p-1.5 rounded bg-black/40">
                            {JSON.stringify(msg.toolCall.result, null, 2)}
                          </pre>
                        )}
                      </div>
                    )}

                    <div className={`text-[10px] text-right ${msg.sender === 'user' ? 'text-indigo-200' : 'text-slate-400'}`}>
                      {msg.timestamp}
                    </div>
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Input Footer */}
          <div className="p-4 bg-white border-t border-slate-200">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-3"
            >
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={accessToken ? "Ask ChatGPT to list servers, applications, or health..." : "Authorize ChatGPT above to start chatting..."}
                disabled={!accessToken || isExecutingTool}
                className="flex-1 px-4 py-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 disabled:bg-slate-100 disabled:cursor-not-allowed"
              />
              <button
                type="submit"
                disabled={!accessToken || !inputText.trim() || isExecutingTool}
                className="p-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white shadow-sm transition-colors shrink-0 cursor-pointer"
              >
                <Send className="w-5 h-5" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
