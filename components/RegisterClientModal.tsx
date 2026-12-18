'use client';

import React, { useState } from 'react';
import { X, AlertCircle } from 'lucide-react';
import { AVAILABLE_SCOPES, validateClientInput } from '@/lib/client-utils';
import { getScopeDescription } from '@/lib/scope-policy';
import { OAuthClient } from '@/types/coolify';
import { useI18n } from './I18nProvider';

export interface ClientWithTokenCount extends OAuthClient {
  activeTokenCount?: number;
}

interface RegisterClientModalProps {
  isOpen: boolean;
  adminToken: string;
  onClose: () => void;
  onCreated: (client: ClientWithTokenCount) => void;
}

const CLIENT_PRESETS = [
  {
    id: 'chatgpt',
    label: 'ChatGPT Action',
    name: 'ChatGPT Custom GPT',
    description: 'OpenAI Custom GPT connecting via OAuth2 Authorization Code + PKCE.',
    redirectUrisText: 'https://chatgpt.com/aip/auth/oauth_callback\nhttps://chat.openai.com/aip/auth/oauth_callback',
    scopes: ['coolify:read', 'coolify:write', 'coolify:deploy', 'mcp:execute'],
  },
  {
    id: 'claude',
    label: 'Claude MCP',
    name: 'Claude Desktop MCP',
    description: 'Local Model Context Protocol bridge for Claude Desktop.',
    redirectUrisText: 'http://localhost:3000/oauth/callback\nhttp://127.0.0.1:8080/callback',
    scopes: ['coolify:read', 'coolify:write', 'mcp:execute'],
  },
  {
    id: 'cursor',
    label: 'Cursor IDE',
    name: 'Cursor AI Agent',
    description: 'IDE agent integration for preview deployments and database inspection.',
    redirectUrisText: 'vscode://coolify.cursor-extension/auth\nhttps://cursor.com/auth/callback',
    scopes: ['coolify:read', 'coolify:deploy', 'databases:manage'],
  },
];

export default function RegisterClientModal({
  isOpen,
  adminToken,
  onClose,
  onCreated,
}: RegisterClientModalProps) {
  const { t, dir, locale } = useI18n();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [redirectUrisText, setRedirectUrisText] = useState(
    'https://chatgpt.com/aip/auth/oauth_callback'
  );
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    'coolify:read',
    'coolify:deploy',
    'mcp:execute',
  ]);
  const [grants, setGrants] = useState<
    ('authorization_code' | 'refresh_token' | 'client_credentials')[]
  >(['authorization_code', 'refresh_token']);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const applyPreset = (presetId: string) => {
    const preset = CLIENT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setName(preset.name);
    setDescription(preset.description);
    setRedirectUrisText(preset.redirectUrisText);
    setSelectedScopes(preset.scopes);
    setErrors({});
    setSubmitError(null);
  };

  const toggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((s) => s !== scopeId) : [...prev, scopeId]
    );
  };

  const toggleGrant = (
    grant: 'authorization_code' | 'refresh_token' | 'client_credentials'
  ) => {
    setGrants((prev) =>
      prev.includes(grant) ? prev.filter((g) => g !== grant) : [...prev, grant]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const validation = validateClientInput({
      name,
      description,
      redirectUrisText,
      scopes: selectedScopes,
      grants,
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);

    try {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name,
          description,
          redirectUris: validation.parsedRedirectUris,
          scopes: selectedScopes,
          grants,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.errors) {
          setErrors(data.errors);
        } else {
          setSubmitError(t('registerModalError'));
        }
        return;
      }

      onCreated(data.client);
      setName('');
      setDescription('');
      setRedirectUrisText('https://chatgpt.com/aip/auth/oauth_callback');
      setSelectedScopes(['coolify:read', 'coolify:deploy', 'mcp:execute']);
      setGrants(['authorization_code', 'refresh_token']);
      onClose();
    } catch {
      setSubmitError(t('registerModalNetworkError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-client-title"
    >
      <div className="bg-white rounded-xl max-w-xl w-full border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="register-client-title" className="text-lg font-semibold text-slate-900">
              {t('registerModalTitle')}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('registerModalSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('registerModalClose')}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-5 overflow-y-auto">
          <div>
            <span className="block text-xs font-medium text-slate-500 mb-2">
              {t('registerModalTemplates')}
            </span>
            <div className="flex flex-wrap gap-2">
              {CLIENT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {submitError && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <div>
            <label htmlFor="client-name-input" className="block text-sm font-medium text-slate-800 mb-1.5">
              {t('drawerNameLabel')}
            </label>
            <input
              id="client-name-input"
              type="text"
              placeholder={t('registerModalNamePlaceholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            />
            {errors.name && (
              <p className="text-xs text-red-600 mt-1">{errors.name}</p>
            )}
          </div>

          <div>
            <label htmlFor="client-desc-input" className="block text-sm font-medium text-slate-800 mb-1.5">
              {t('drawerDescLabel')}
            </label>
            <textarea
              id="client-desc-input"
              rows={2}
              placeholder={t('registerModalDescPlaceholder')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            />
          </div>

          <div>
            <label htmlFor="client-redirect-input" className="block text-sm font-medium text-slate-800 mb-1.5">
              {t('drawerRedirectsLabel')}
            </label>
            <textarea
              id="client-redirect-input"
              rows={2}
              dir="ltr"
              value={redirectUrisText}
              onChange={(e) => setRedirectUrisText(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            />
            {errors.redirectUris && (
              <p className="text-xs text-red-600 mt-1">{errors.redirectUris}</p>
            )}
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-800 mb-2">
              {t('registerModalGrants')}
            </span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'authorization_code', label: t('registerModalGrantAuthCode') },
                  { id: 'refresh_token', label: t('registerModalGrantRefresh') },
                  { id: 'client_credentials', label: t('registerModalGrantClientCreds') },
                ] as const
              ).map((g) => (
                <label
                  key={g.id}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={grants.includes(g.id)}
                    onChange={() => toggleGrant(g.id)}
                    className="rounded text-indigo-600 focus:ring-indigo-600"
                  />
                  <span>{g.label}</span>
                </label>
              ))}
            </div>
            {errors.grants && (
              <p className="text-xs text-red-600 mt-1">{errors.grants}</p>
            )}
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-800 mb-2">
              {t('registerModalScopes')}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {AVAILABLE_SCOPES.map((scope) => (
                <label
                  key={scope.id}
                  className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedScopes.includes(scope.id)}
                    onChange={() => toggleScope(scope.id)}
                    className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-600"
                  />
                  <div className="min-w-0">
                    <div dir="ltr" className="text-xs font-mono font-medium text-slate-900">
                      {scope.label}
                    </div>
                    <div className="text-xs text-slate-500 leading-snug">
                      {getScopeDescription(scope.id, locale)}
                    </div>
                  </div>
                </label>
              ))}
            </div>
            {errors.scopes && (
              <p className="text-xs text-red-600 mt-1">{errors.scopes}</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors cursor-pointer"
            >
              {t('cancelBtn')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? t('registerModalSubmitting') : t('registerModalSubmit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
