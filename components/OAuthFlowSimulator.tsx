'use client';

import React, { useState } from 'react';
import {
  Play,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  ShieldCheck,
  KeyRound,
  RefreshCw,
  Ban,
  ArrowRightLeft,
  Plus,
} from 'lucide-react';
import { ClientWithTokenCount } from './RegisterClientModal';
import { useI18n } from './I18nProvider';
import { generatePkcePair } from '@/lib/mcp-tester-utils';
import {
  TokenAuthMethod,
  buildAuthorizationRequestUrl,
  buildTokenExchangeRequest,
  createTraceId,
  createUtcClockLabel,
  elapsedMs,
  formatUtcTimestamp,
  generateOAuthState,
  nextRpcId,
  nowMs,
  parseAuthorizationRedirect,
  redactTokenValue,
} from '@/lib/oauth-simulator-utils';

interface OAuthFlowSimulatorProps {
  adminToken: string;
  clients: ClientWithTokenCount[];
  origin: string;
  onTokensChanged?: () => void;
  onRegisterClient?: () => void;
}

type StageId = 'discovery' | 'authorize' | 'token' | 'lifecycle' | 'resource';

interface StageStatus {
  id: StageId;
  label: string;
  status: 'idle' | 'pass' | 'fail';
  detail: string;
  latencyMs?: number;
}

interface HttpTraceEntry {
  id: string;
  step: string;
  method: 'GET' | 'POST';
  url: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  requestHeaders: string;
  requestBody: string;
  rawRequestHeaders: string;
  rawRequestBody: string;
  responseBody: string;
  rawResponseBody: string;
  timestamp: string;
}

interface IntrospectionState {
  active: boolean;
  clientId?: string;
  scope?: string;
  iat?: number;
  exp?: number;
}

const INITIAL_STAGES: StageStatus[] = [
  { id: 'discovery', label: '1. Discovery & PKCE', status: 'idle', detail: 'Pending run' },
  { id: 'authorize', label: '2. Authorization', status: 'idle', detail: 'Pending consent' },
  { id: 'token', label: '3. Token Exchange', status: 'idle', detail: 'Pending code' },
  { id: 'lifecycle', label: '4. Introspect & Refresh', status: 'idle', detail: 'Pending token' },
  { id: 'resource', label: '5. MCP Verify', status: 'idle', detail: 'Pending token' },
];

export default function OAuthFlowSimulator({
  adminToken,
  clients,
  origin,
  onTokensChanged,
  onRegisterClient,
}: OAuthFlowSimulatorProps) {
  const { t, locale, dir } = useI18n();
  const firstClient = clients[0] ?? null;

  const [selectedClientId, setSelectedClientId] = useState<string>(firstClient?.clientId ?? '');
  const [selectedRedirectUri, setSelectedRedirectUri] = useState<string>(
    firstClient?.redirectUris[0] ?? ''
  );
  const [selectedScopes, setSelectedScopes] = useState<string[]>(
    firstClient?.scopes ?? ['coolify:read', 'mcp:execute']
  );
  const [resourceUri, setResourceUri] = useState<string>(`${origin}/server/mcp`);
  const [resourceEditedByUser, setResourceEditedByUser] = useState<boolean>(false);
  const [canonicalResource, setCanonicalResource] = useState<string>('');
  const [authMethod, setAuthMethod] = useState<TokenAuthMethod>(
    firstClient?.clientSecret ? 'client_secret_post' : 'none'
  );
  const [approvalMode, setApprovalMode] = useState<'admin_session' | 'approval_key'>(
    'admin_session'
  );
  const [approvalKeyInput, setApprovalKeyInput] = useState<string>('');

  // Cryptographic & OAuth2 artifacts
  const [oauthState, setOauthState] = useState<string>('');
  const [codeVerifier, setCodeVerifier] = useState<string>('');
  const [codeChallenge, setCodeChallenge] = useState<string>('');
  const [discoveryIssuer, setDiscoveryIssuer] = useState<string>('');

  const [authorizationCode, setAuthorizationCode] = useState<string>('');
  const [lastRedirectTo, setLastRedirectTo] = useState<string>('');
  const [redirectStateMatch, setRedirectStateMatch] = useState<boolean | null>(null);

  const [accessToken, setAccessToken] = useState<string>('');
  const [refreshToken, setRefreshToken] = useState<string>('');
  const [tokenScope, setTokenScope] = useState<string>('');
  const [tokenExpiresIn, setTokenExpiresIn] = useState<number | null>(null);
  const [introspection, setIntrospection] = useState<IntrospectionState | null>(null);

  const [stages, setStages] = useState<StageStatus[]>(INITIAL_STAGES);
  const [traces, setTraces] = useState<HttpTraceEntry[]>([]);
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);
  const [runningFullFlow, setRunningFullFlow] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [flowError, setFlowError] = useState<string | null>(null);

  const [showSecrets, setShowSecrets] = useState<boolean>(false);
  const [showTraceSecrets, setShowTraceSecrets] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const effectiveClient =
    clients.find((c) => c.clientId === selectedClientId) ?? clients[0] ?? null;

  const effectiveRedirectUri =
    effectiveClient?.redirectUris.includes(selectedRedirectUri)
      ? selectedRedirectUri
      : effectiveClient?.redirectUris[0] ?? '';

  const effectiveScopes =
    effectiveClient
      ? selectedScopes.filter((s) => effectiveClient.scopes.includes(s))
      : [];

  const updateStage = (
    id: StageId,
    status: 'idle' | 'pass' | 'fail',
    detail: string,
    latencyMs?: number
  ) => {
    setStages((prev) =>
      prev.map((stage) =>
        stage.id === id ? { ...stage, status, detail, latencyMs } : stage
      )
    );
  };

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleClientChange = (nextId: string) => {
    setSelectedClientId(nextId);
    const nextClient = clients.find((c) => c.clientId === nextId) ?? null;
    if (nextClient) {
      setSelectedRedirectUri(nextClient.redirectUris[0] ?? '');
      setSelectedScopes([...nextClient.scopes]);
      setAuthMethod(nextClient.clientSecret ? 'client_secret_post' : 'none');
    } else {
      setSelectedRedirectUri('');
      setSelectedScopes([]);
      setAuthMethod('none');
    }
    setFlowError(null);
  };

  const toggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId)
        ? prev.filter((item) => item !== scopeId)
        : [...prev, scopeId]
    );
  };

  const resetArtifacts = () => {
    setOauthState('');
    setCodeVerifier('');
    setCodeChallenge('');
    setDiscoveryIssuer('');
    setAuthorizationCode('');
    setLastRedirectTo('');
    setRedirectStateMatch(null);
    setAccessToken('');
    setRefreshToken('');
    setTokenScope('');
    setTokenExpiresIn(null);
    setIntrospection(null);
    setStages(INITIAL_STAGES);
    setTraces([]);
    setActiveTraceId(null);
    setFlowError(null);
    setResourceEditedByUser(false);
    if (canonicalResource) {
      setResourceUri(canonicalResource);
    }
  };

  const maskSensitiveJsonText = (raw: string): string => {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const clone: Record<string, unknown> = { ...obj };
        if (typeof clone.access_token === 'string') {
          clone.access_token = redactTokenValue(clone.access_token);
        }
        if (typeof clone.refresh_token === 'string') {
          clone.refresh_token = redactTokenValue(clone.refresh_token);
        }
        if (typeof clone.redirectTo === 'string') {
          try {
            const url = new URL(clone.redirectTo);
            const codeVal = url.searchParams.get('code');
            if (codeVal) {
              url.searchParams.set('code', redactTokenValue(codeVal));
              clone.redirectTo = url.toString();
            }
          } catch {
            // keep redirectTo as-is
          }
        }
        return JSON.stringify(clone, null, 2);
      }
    } catch {
      // non-JSON
    }
    return raw;
  };

  const appendTrace = (entry: Omit<HttpTraceEntry, 'id' | 'timestamp' | 'rawResponseBody'>) => {
    const id = createTraceId();
    const fullEntry: HttpTraceEntry = {
      ...entry,
      id,
      rawResponseBody: entry.responseBody,
      responseBody: maskSensitiveJsonText(entry.responseBody),
      timestamp: createUtcClockLabel(),
    };
    setTraces((prev) => [fullEntry, ...prev].slice(0, 20));
    setActiveTraceId(id);
    return fullEntry;
  };

  const runDiscoveryAndPkce = async (): Promise<{
    state: string;
    codeVerifier: string;
    codeChallenge: string;
    resolvedResource: string;
  } | null> => {
    if (!effectiveClient) {
      setFlowError('Register an OAuth2 client before running the simulator.');
      return null;
    }

    setBusyAction('discovery');
    setFlowError(null);
    const started = nowMs();

    try {
      const [asRes, prRes] = await Promise.all([
        fetch('/.well-known/oauth-authorization-server', { cache: 'no-store' }),
        fetch('/.well-known/oauth-protected-resource/server/mcp', { cache: 'no-store' }),
      ]);

      const asText = await asRes.text();
      const prText = await prRes.text();
      const latencyMs = elapsedMs(started);

      let asJson: { issuer?: string } = {};
      let prJson: { resource?: string } = {};
      try {
        asJson = JSON.parse(asText) as { issuer?: string };
        prJson = JSON.parse(prText) as { resource?: string };
      } catch {
        // leave empty
      }

      const combinedResponse = JSON.stringify(
        {
          authorizationServerMetadata: asJson,
          protectedResourceMetadata: prJson,
        },
        null,
        2
      );

      appendTrace({
        step: '1. OAuth2 Discovery',
        method: 'GET',
        url: '/.well-known/oauth-authorization-server + /oauth-protected-resource/server/mcp',
        status: asRes.ok && prRes.ok ? 200 : asRes.ok ? prRes.status : asRes.status,
        ok: asRes.ok && prRes.ok,
        latencyMs,
        requestHeaders: 'Accept: application/json',
        requestBody: '(no body)',
        rawRequestHeaders: 'Accept: application/json',
        rawRequestBody: '(no body)',
        responseBody: combinedResponse,
      });

      if (!asRes.ok || !prRes.ok) {
        updateStage('discovery', 'fail', `Discovery HTTP ${asRes.ok ? prRes.status : asRes.status}`, latencyMs);
        setFlowError('Failed to load OAuth2 discovery metadata endpoints.');
        return null;
      }

      const pkce = await generatePkcePair();
      const nextState = generateOAuthState();
      const discoveredResource = prJson.resource || `${origin}/server/mcp`;
      const effectiveResource =
        resourceEditedByUser && resourceUri.trim() ? resourceUri.trim() : discoveredResource;

      setOauthState(nextState);
      setCodeVerifier(pkce.codeVerifier);
      setCodeChallenge(pkce.codeChallenge);
      setDiscoveryIssuer(asJson.issuer || origin);
      setCanonicalResource(discoveredResource);
      if (!resourceEditedByUser && prJson.resource) {
        setResourceUri(prJson.resource);
      }

      updateStage('discovery', 'pass', 'Metadata + S256 PKCE ready', latencyMs);
      return {
        state: nextState,
        codeVerifier: pkce.codeVerifier,
        codeChallenge: pkce.codeChallenge,
        resolvedResource: effectiveResource,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Discovery failed.';
      updateStage('discovery', 'fail', message);
      setFlowError(message);
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const runAuthorizeStep = async (
    action: 'approve' | 'deny',
    overrides?: {
      state: string;
      codeChallenge: string;
      resource: string;
    }
  ): Promise<{ code: string | null; ok: boolean }> => {
    if (!effectiveClient || !effectiveRedirectUri) {
      setFlowError('Select an OAuth2 client with a valid redirect URI.');
      return { code: null, ok: false };
    }

    const activeState = overrides?.state ?? oauthState;
    const activeChallenge = overrides?.codeChallenge ?? codeChallenge;
    const activeResource = overrides?.resource ?? resourceUri;

    if (!activeChallenge) {
      setFlowError('Run Step 1 (Discovery & PKCE) first to generate a code_challenge.');
      return { code: null, ok: false };
    }

    if (action === 'approve' && approvalMode === 'approval_key' && !/^\d{8}$/.test(approvalKeyInput.trim())) {
      setFlowError('Enter an 8-digit approval key to test Approval Key mode, or switch to Admin Session.');
      return { code: null, ok: false };
    }

    setBusyAction(action === 'deny' ? 'deny' : 'approve');
    setFlowError(null);
    const started = nowMs();

    const scopeString = effectiveScopes.join(' ');
    const payload = {
      ...(action === 'deny' ? { action: 'deny' } : {}),
      clientId: effectiveClient.clientId,
      redirectUri: effectiveRedirectUri,
      resource: activeResource.trim(),
      scope: scopeString,
      state: activeState,
      codeChallenge: activeChallenge,
      codeChallengeMethod: 'S256',
      ...(action === 'approve' && approvalMode === 'approval_key'
        ? { approvalKey: approvalKeyInput.trim() }
        : {}),
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const maskedHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (action === 'approve' && approvalMode === 'admin_session') {
      headers.Authorization = `Bearer ${adminToken}`;
      maskedHeaders.Authorization = `Bearer ${redactTokenValue(adminToken)}`;
    }

    const maskedPayload = {
      ...payload,
      ...(typeof payload.approvalKey === 'string'
        ? { approvalKey: '••••••••' }
        : {}),
    };

    try {
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const latencyMs = elapsedMs(started);
      const text = await res.text();
      let formatted = text;
      let parsedData: { redirectTo?: string; error?: string; error_description?: string } = {};
      try {
        parsedData = JSON.parse(text) as {
          redirectTo?: string;
          error?: string;
          error_description?: string;
        };
        formatted = JSON.stringify(parsedData, null, 2);
      } catch {
        // keep text
      }

      appendTrace({
        step: action === 'deny' ? '2. Authorization (Deny)' : '2. Authorization (Approve)',
        method: 'POST',
        url: '/api/oauth/authorize',
        status: res.status,
        ok: res.ok,
        latencyMs,
        requestHeaders: JSON.stringify(maskedHeaders, null, 2),
        requestBody: JSON.stringify(maskedPayload, null, 2),
        rawRequestHeaders: JSON.stringify(headers, null, 2),
        rawRequestBody: JSON.stringify(payload, null, 2),
        responseBody: formatted,
      });

      if (!res.ok || !parsedData.redirectTo) {
        const errMsg = parsedData.error_description || parsedData.error || `HTTP ${res.status}`;
        updateStage('authorize', 'fail', errMsg, latencyMs);
        setFlowError(errMsg);
        return { code: null, ok: false };
      }

      setLastRedirectTo(parsedData.redirectTo);
      const parsedRedirect = parseAuthorizationRedirect(parsedData.redirectTo, activeState);
      setRedirectStateMatch(parsedRedirect.stateMatched);

      if (action === 'deny' || parsedRedirect.error) {
        setAuthorizationCode('');
        const detail = parsedRedirect.error
          ? `Denied (${parsedRedirect.error})`
          : 'Authorization denied';
        updateStage('authorize', action === 'deny' ? 'pass' : 'fail', detail, latencyMs);
        return { code: null, ok: action === 'deny' };
      }

      if (!parsedRedirect.code || !parsedRedirect.stateMatched) {
        updateStage('authorize', 'fail', 'Missing code or state mismatch', latencyMs);
        setFlowError('Callback redirect did not include a valid matching state and code.');
        return { code: null, ok: false };
      }

      setAuthorizationCode(parsedRedirect.code);
      updateStage('authorize', 'pass', 'Code issued & state matched', latencyMs);
      return { code: parsedRedirect.code, ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Authorization request failed.';
      updateStage('authorize', 'fail', message);
      setFlowError(message);
      return { code: null, ok: false };
    } finally {
      setBusyAction(null);
    }
  };

  const runTokenExchange = async (overrides?: {
    code: string;
    codeVerifier: string;
    resource: string;
  }): Promise<{ accessToken: string; refreshToken: string } | null> => {
    if (!effectiveClient || !effectiveRedirectUri) {
      setFlowError('Select an OAuth2 client first.');
      return null;
    }

    const codeToUse = (overrides?.code ?? authorizationCode).trim();
    const verifierToUse = (overrides?.codeVerifier ?? codeVerifier).trim();
    const resourceToUse = (overrides?.resource ?? resourceUri).trim();

    if (!codeToUse || !verifierToUse) {
      setFlowError('Both authorization code and PKCE code_verifier are required for token exchange.');
      return null;
    }

    setBusyAction('exchange');
    setFlowError(null);
    const started = nowMs();

    const spec = buildTokenExchangeRequest({
      grantType: 'authorization_code',
      clientId: effectiveClient.clientId,
      clientSecret: effectiveClient.clientSecret,
      authMethod,
      code: codeToUse,
      redirectUri: effectiveRedirectUri,
      codeVerifier: verifierToUse,
      resource: resourceToUse,
    });

    try {
      const res = await fetch('/api/oauth/token', {
        method: 'POST',
        headers: spec.headers,
        body: spec.body,
      });
      const latencyMs = elapsedMs(started);
      const text = await res.text();
      let formatted = text;
      let parsed: {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
        error?: string;
        error_description?: string;
      } = {};
      try {
        parsed = JSON.parse(text) as typeof parsed;
        formatted = JSON.stringify(parsed, null, 2);
      } catch {
        // keep raw
      }

      appendTrace({
        step: '3. Token Exchange (authorization_code)',
        method: 'POST',
        url: '/api/oauth/token',
        status: res.status,
        ok: res.ok && Boolean(parsed.access_token),
        latencyMs,
        requestHeaders: JSON.stringify(spec.maskedHeaders, null, 2),
        requestBody: spec.maskedBody,
        rawRequestHeaders: JSON.stringify(spec.headers, null, 2),
        rawRequestBody: spec.body,
        responseBody: formatted,
      });

      if (!res.ok || !parsed.access_token) {
        const errMsg = parsed.error_description || parsed.error || `HTTP ${res.status}`;
        updateStage('token', 'fail', errMsg, latencyMs);
        setFlowError(errMsg);
        return null;
      }

      setAccessToken(parsed.access_token);
      setRefreshToken(parsed.refresh_token || '');
      setTokenScope(parsed.scope || '');
      setTokenExpiresIn(typeof parsed.expires_in === 'number' ? parsed.expires_in : null);
      setIntrospection(null);
      updateStage('token', 'pass', `Bearer + refresh issued (${res.status})`, latencyMs);
      onTokensChanged?.();

      return {
        accessToken: parsed.access_token,
        refreshToken: parsed.refresh_token || '',
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Token exchange failed.';
      updateStage('token', 'fail', message);
      setFlowError(message);
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const runIntrospect = async (tokenOverride?: string): Promise<IntrospectionState | null> => {
    const tokenToInspect = (tokenOverride ?? accessToken).trim();
    if (!tokenToInspect) {
      setFlowError('Mint or paste an access token before running introspection.');
      return null;
    }

    setBusyAction('introspect');
    setFlowError(null);
    const started = nowMs();

    const body = new URLSearchParams({ token: tokenToInspect }).toString();
    const maskedBody = new URLSearchParams({ token: redactTokenValue(tokenToInspect) }).toString();

    try {
      const res = await fetch('/api/oauth/introspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const latencyMs = elapsedMs(started);
      const text = await res.text();
      let formatted = text;
      let parsed: {
        active?: boolean;
        client_id?: string;
        scope?: string;
        iat?: number;
        exp?: number;
      } = {};
      try {
        parsed = JSON.parse(text) as typeof parsed;
        formatted = JSON.stringify(parsed, null, 2);
      } catch {
        // keep raw
      }

      appendTrace({
        step: '4a. Token Introspection',
        method: 'POST',
        url: '/api/oauth/introspect',
        status: res.status,
        ok: res.ok,
        latencyMs,
        requestHeaders: 'Content-Type: application/x-www-form-urlencoded',
        requestBody: maskedBody,
        rawRequestHeaders: 'Content-Type: application/x-www-form-urlencoded',
        rawRequestBody: body,
        responseBody: formatted,
      });

      const nextState: IntrospectionState = {
        active: Boolean(parsed.active),
        clientId: parsed.client_id,
        scope: parsed.scope,
        iat: parsed.iat,
        exp: parsed.exp,
      };
      setIntrospection(nextState);
      updateStage(
        'lifecycle',
        res.ok ? 'pass' : 'fail',
        parsed.active ? 'Token active' : 'Token inactive / revoked',
        latencyMs
      );
      return nextState;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Introspection failed.';
      updateStage('lifecycle', 'fail', message);
      setFlowError(message);
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const runRefreshGrant = async (overrides?: {
    refreshToken: string;
    resource: string;
  }): Promise<{ accessToken: string; refreshToken: string } | null> => {
    if (!effectiveClient) return null;
    const rtToUse = (overrides?.refreshToken ?? refreshToken).trim();
    const resourceToUse = (overrides?.resource ?? resourceUri).trim();

    if (!rtToUse) {
      setFlowError('No refresh_token available. Complete authorization_code exchange first.');
      return null;
    }

    setBusyAction('refresh');
    setFlowError(null);
    const started = nowMs();

    const spec = buildTokenExchangeRequest({
      grantType: 'refresh_token',
      clientId: effectiveClient.clientId,
      clientSecret: effectiveClient.clientSecret,
      authMethod,
      refreshToken: rtToUse,
      resource: resourceToUse,
    });

    try {
      const res = await fetch('/api/oauth/token', {
        method: 'POST',
        headers: spec.headers,
        body: spec.body,
      });
      const latencyMs = elapsedMs(started);
      const text = await res.text();
      let formatted = text;
      let parsed: {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
        error?: string;
        error_description?: string;
      } = {};
      try {
        parsed = JSON.parse(text) as typeof parsed;
        formatted = JSON.stringify(parsed, null, 2);
      } catch {
        // keep raw
      }

      appendTrace({
        step: '4b. Refresh Token Rotation',
        method: 'POST',
        url: '/api/oauth/token',
        status: res.status,
        ok: res.ok && Boolean(parsed.access_token),
        latencyMs,
        requestHeaders: JSON.stringify(spec.maskedHeaders, null, 2),
        requestBody: spec.maskedBody,
        rawRequestHeaders: JSON.stringify(spec.headers, null, 2),
        rawRequestBody: spec.body,
        responseBody: formatted,
      });

      if (!res.ok || !parsed.access_token) {
        const errMsg = parsed.error_description || parsed.error || `HTTP ${res.status}`;
        updateStage('lifecycle', 'fail', errMsg, latencyMs);
        setFlowError(errMsg);
        return null;
      }

      setAccessToken(parsed.access_token);
      setRefreshToken(parsed.refresh_token || '');
      setTokenScope(parsed.scope || '');
      setTokenExpiresIn(typeof parsed.expires_in === 'number' ? parsed.expires_in : null);
      updateStage('lifecycle', 'pass', 'Token rotated via refresh_token', latencyMs);
      onTokensChanged?.();

      return {
        accessToken: parsed.access_token,
        refreshToken: parsed.refresh_token || '',
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Refresh token exchange failed.';
      updateStage('lifecycle', 'fail', message);
      setFlowError(message);
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const runRevokeToken = async () => {
    const tokenToRevoke = accessToken.trim() || refreshToken.trim();
    if (!tokenToRevoke) {
      setFlowError('No active token to revoke.');
      return;
    }

    setBusyAction('revoke');
    setFlowError(null);
    const started = nowMs();

    const body = new URLSearchParams({ token: tokenToRevoke }).toString();
    const maskedBody = new URLSearchParams({ token: redactTokenValue(tokenToRevoke) }).toString();

    try {
      const res = await fetch('/api/oauth/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const latencyMs = elapsedMs(started);
      const text = await res.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // keep text
      }

      appendTrace({
        step: '4c. Revoke Token',
        method: 'POST',
        url: '/api/oauth/revoke',
        status: res.status,
        ok: res.ok,
        latencyMs,
        requestHeaders: 'Content-Type: application/x-www-form-urlencoded',
        requestBody: maskedBody,
        rawRequestHeaders: 'Content-Type: application/x-www-form-urlencoded',
        rawRequestBody: body,
        responseBody: formatted,
      });

      if (res.ok) {
        setIntrospection({ active: false });
        updateStage('lifecycle', 'pass', 'Token revoked (RFC 7009)', latencyMs);
        onTokensChanged?.();
      } else {
        updateStage('lifecycle', 'fail', `Revoke HTTP ${res.status}`, latencyMs);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Revocation failed.';
      updateStage('lifecycle', 'fail', message);
      setFlowError(message);
    } finally {
      setBusyAction(null);
    }
  };

  const runMcpVerify = async (options?: { tokenOverride?: string; unauthenticated?: boolean }) => {
    const tokenToUse = options?.unauthenticated ? '' : (options?.tokenOverride ?? accessToken).trim();
    if (!options?.unauthenticated && !tokenToUse) {
      setFlowError('Exchange or paste an access token before testing /server/mcp.');
      return;
    }

    setBusyAction(options?.unauthenticated ? 'mcp_unauth' : 'mcp_verify');
    setFlowError(null);
    const started = nowMs();

    const rpcBody = JSON.stringify(
      {
        jsonrpc: '2.0',
        method: 'tools/list',
        params: {},
        id: nextRpcId(),
      },
      null,
      2
    );

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    const maskedHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (tokenToUse) {
      headers.Authorization = `Bearer ${tokenToUse}`;
      maskedHeaders.Authorization = `Bearer ${redactTokenValue(tokenToUse)}`;
    }

    try {
      const res = await fetch('/server/mcp', {
        method: 'POST',
        headers,
        body: rpcBody,
      });
      const latencyMs = elapsedMs(started);
      const text = await res.text();
      let formatted = text;
      let toolsCount: number | null = null;
      try {
        const parsed = JSON.parse(text) as { result?: { tools?: unknown[] } };
        formatted = JSON.stringify(parsed, null, 2);
        if (Array.isArray(parsed?.result?.tools)) {
          toolsCount = parsed.result.tools.length;
        }
      } catch {
        // keep raw
      }

      const expectedUnauthPass = Boolean(options?.unauthenticated && res.status === 401);
      const ok = options?.unauthenticated ? expectedUnauthPass : res.ok;

      appendTrace({
        step: options?.unauthenticated ? '5. MCP Unauthenticated Check' : '5. MCP Resource Verify',
        method: 'POST',
        url: '/server/mcp',
        status: res.status,
        ok,
        latencyMs,
        requestHeaders: JSON.stringify(maskedHeaders, null, 2),
        requestBody: rpcBody,
        rawRequestHeaders: JSON.stringify(headers, null, 2),
        rawRequestBody: rpcBody,
        responseBody: formatted,
      });

      if (options?.unauthenticated) {
        updateStage(
          'resource',
          expectedUnauthPass ? 'pass' : 'fail',
          expectedUnauthPass ? 'Rejected unauthenticated (401)' : `Expected 401, got ${res.status}`,
          latencyMs
        );
      } else {
        updateStage(
          'resource',
          res.ok ? 'pass' : 'fail',
          res.ok
            ? toolsCount !== null
              ? `200 OK · ${toolsCount} MCP tools`
              : `200 OK`
            : `HTTP ${res.status}`,
          latencyMs
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed reaching /server/mcp.';
      updateStage('resource', 'fail', message);
      setFlowError(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunFullEndToEnd = async () => {
    if (!effectiveClient) return;
    resetArtifacts();
    setRunningFullFlow(true);

    try {
      const discovery = await runDiscoveryAndPkce();
      if (!discovery) return;

      const authResult = await runAuthorizeStep('approve', {
        state: discovery.state,
        codeChallenge: discovery.codeChallenge,
        resource: discovery.resolvedResource,
      });
      if (!authResult.ok || !authResult.code) return;

      const tokenPair = await runTokenExchange({
        code: authResult.code,
        codeVerifier: discovery.codeVerifier,
        resource: discovery.resolvedResource,
      });
      if (!tokenPair) return;

      await runIntrospect(tokenPair.accessToken);

      let activeToken = tokenPair.accessToken;
      if (effectiveClient.grants.includes('refresh_token') && tokenPair.refreshToken) {
        const rotated = await runRefreshGrant({
          refreshToken: tokenPair.refreshToken,
          resource: discovery.resolvedResource,
        });
        if (rotated?.accessToken) {
          activeToken = rotated.accessToken;
        }
      }

      await runMcpVerify({ tokenOverride: activeToken });
    } finally {
      setRunningFullFlow(false);
    }
  };

  const activeTrace = traces.find((t) => t.id === activeTraceId) ?? traces[0] ?? null;
  const authorizeUrlPreview =
    effectiveClient && effectiveRedirectUri && codeChallenge
      ? buildAuthorizationRequestUrl({
          origin,
          clientId: effectiveClient.clientId,
          redirectUri: effectiveRedirectUri,
          scope: effectiveScopes.join(' '),
          state: oauthState,
          codeChallenge,
          resource: resourceUri,
        })
      : '';

  const stageLabelMap: Record<StageId, string> = {
    discovery: t('simStep1Title'),
    authorize: t('simStep2Title'),
    token: t('simStep3Title'),
    lifecycle: t('simStep4Title'),
    resource: t('simStep5Title'),
  };

  if (clients.length === 0) {
    return (
      <section
        dir={dir}
        data-testid="oauth-flow-simulator-empty"
        className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4"
      >
        <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
          <ArrowRightLeft className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-md mx-auto">
          <h2 className="text-base font-semibold text-slate-900">
            {t('simNoClientsTitle')}
          </h2>
          <p className="text-sm text-slate-600">
            {t('simNoClientsDesc')}
          </p>
        </div>
        {onRegisterClient && (
          <div className="pt-2">
            <button
              type="button"
              onClick={onRegisterClient}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t('registerClientCta')}
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <div dir={dir} className="space-y-6" data-testid="oauth-flow-simulator">
      {/* Heading & Primary Flow Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            {t('simulatorHeading')}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            {t('simulatorSubheading')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto shrink-0">
          <button
            type="button"
            onClick={resetArtifacts}
            disabled={runningFullFlow || busyAction !== null}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-4 h-4" />
            {t('simReset')}
          </button>

          <button
            type="button"
            data-testid="run-oauth-e2e-btn"
            onClick={() => void handleRunFullEndToEnd()}
            disabled={runningFullFlow || busyAction !== null || !effectiveClient}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-4 h-4" />
            {runningFullFlow ? t('simRunningFull') : t('simRunFull')}
          </button>
        </div>
      </div>

      {/* Simulation Configuration Surface */}
      <section
        aria-label={t('simulatorHeading')}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label
              htmlFor="sim-client-select"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              {t('simClientLabel')}
            </label>
            <select
              id="sim-client-select"
              value={effectiveClient?.clientId ?? ''}
              onChange={(e) => handleClientChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              {clients.map((c) => (
                <option key={c.clientId} value={c.clientId}>
                  {c.name} ({c.clientId})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sim-redirect-select"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              {t('simRedirectLabel')}
            </label>
            <select
              id="sim-redirect-select"
              dir="ltr"
              value={effectiveRedirectUri}
              onChange={(e) => setSelectedRedirectUri(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              {(effectiveClient?.redirectUris ?? []).map((uri) => (
                <option key={uri} value={uri}>
                  {uri}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="sim-resource-input"
                className="block text-xs font-medium text-slate-700"
              >
                {t('simResourceLabel')}
              </label>
              {canonicalResource && resourceUri !== canonicalResource && (
                <button
                  type="button"
                  onClick={() => {
                    setResourceUri(canonicalResource);
                    setResourceEditedByUser(false);
                  }}
                  className="text-[11px] font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer whitespace-nowrap"
                >
                  {t('simUseCanonical')}
                </button>
              )}
            </div>
            <input
              id="sim-resource-input"
              type="text"
              dir="ltr"
              value={resourceUri}
              onChange={(e) => {
                setResourceUri(e.target.value);
                setResourceEditedByUser(true);
              }}
              placeholder={`${origin}/server/mcp`}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <div>
            <label
              htmlFor="sim-auth-method-select"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              {t('simAuthMethodLabel')}
            </label>
            <select
              id="sim-auth-method-select"
              dir="ltr"
              value={authMethod}
              onChange={(e) => setAuthMethod(e.target.value as TokenAuthMethod)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            >
              {effectiveClient?.clientSecret ? (
                <>
                  <option value="client_secret_post">client_secret_post (Form Body)</option>
                  <option value="client_secret_basic">client_secret_basic (Basic Header)</option>
                  <option value="none">none (Test Missing Secret 401)</option>
                </>
              ) : (
                <option value="none">none (Public PKCE Client)</option>
              )}
            </select>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-medium text-slate-700">{t('simRequestedScopes')}:</span>
            {(effectiveClient?.scopes ?? []).map((scope) => (
              <label
                key={scope}
                className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={effectiveScopes.includes(scope)}
                  onChange={() => toggleScope(scope)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                />
                <code dir="ltr" className="font-mono text-slate-900">{scope}</code>
              </label>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowSecrets((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0"
          >
            {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showSecrets ? t('simHideSecrets') : t('simRevealSecrets')}
          </button>
        </div>

        {flowError && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{flowError}</span>
          </div>
        )}
      </section>

      {/* 5-Stage Progress Strip */}
      <section
        aria-label={t('simulatorHeading')}
        className="bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x rtl:divide-x-reverse divide-slate-200"
      >
        {stages.map((stage) => (
          <div key={stage.id} className="p-4 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-500 truncate">{stageLabelMap[stage.id]}</span>
              {stage.latencyMs !== undefined && (
                <span className="font-mono tabular-nums text-slate-400 shrink-0" dir="ltr">
                  {stage.latencyMs}ms
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs font-semibold min-w-0">
              {stage.status === 'pass' && (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700 truncate">{stage.detail}</span>
                </>
              )}
              {stage.status === 'fail' && (
                <>
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span className="text-red-700 truncate">{stage.detail}</span>
                </>
              )}
              {stage.status === 'idle' && (
                <span className="text-slate-500 font-normal truncate">
                  {locale === 'ar' ? 'في انتظار التشغيل' : stage.detail}
                </span>
              )}
            </div>
          </div>
        ))}
      </section>

      {/* Two-Column Stepper + Live Wire Trace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Step-by-Step Interactive Controls */}
        <section
          aria-label={t('simulatorHeading')}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200"
        >
          {/* Step 1: Discovery & PKCE */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {t('simStep1Title')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('simStep1Desc')}
                </p>
              </div>
              <button
                type="button"
                data-testid="sim-step-discovery-btn"
                onClick={() => void runDiscoveryAndPkce()}
                disabled={runningFullFlow || busyAction !== null}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'discovery' ? t('simStep1Busy') : t('simStep1Btn')}
              </button>
            </div>

            {codeChallenge && (
              <div className="pt-2 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">{locale === 'ar' ? 'المُصدر' : 'Issuer'}</span>
                  <code dir="ltr" className="font-mono text-slate-900 truncate">{discoveryIssuer}</code>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">State</span>
                  <code dir="ltr" className="font-mono text-slate-900 truncate">{oauthState}</code>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Challenge (S256)</span>
                  <code dir="ltr" className="font-mono text-slate-900 truncate max-w-[230px]">
                    {codeChallenge}
                  </code>
                </div>
                {authorizeUrlPreview && (
                  <div className="pt-1 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(authorizeUrlPreview, 'auth_url')}
                      className="inline-flex items-center gap-1.5 text-indigo-600 hover:text-indigo-700 font-medium cursor-pointer"
                    >
                      {copiedKey === 'auth_url' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedKey === 'auth_url' ? t('simCopiedAuthUrl') : t('simCopyAuthUrl')}
                    </button>
                    <a
                      href={authorizeUrlPreview}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
                    >
                      {t('simOpenConsent')}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 2: Authorization Consent */}
          <div className="p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {t('simStep2Title')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('simStep2Desc')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="sim-approval-mode"
                  checked={approvalMode === 'admin_session'}
                  onChange={() => setApprovalMode('admin_session')}
                  className="text-indigo-600 focus:ring-indigo-600"
                />
                {t('simModeAdmin')}
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="sim-approval-mode"
                  checked={approvalMode === 'approval_key'}
                  onChange={() => setApprovalMode('approval_key')}
                  className="text-indigo-600 focus:ring-indigo-600"
                />
                {t('simModeKey')}
              </label>
            </div>

            {approvalMode === 'approval_key' && (
              <div>
                <label htmlFor="sim-approval-key-input" className="sr-only">
                  {t('simModeKey')}
                </label>
                <input
                  id="sim-approval-key-input"
                  type="password"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={8}
                  value={approvalKeyInput}
                  onChange={(e) => setApprovalKeyInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder={t('simKeyPlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="sim-step-approve-btn"
                onClick={() => void runAuthorizeStep('approve')}
                disabled={runningFullFlow || busyAction !== null || !codeChallenge}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {busyAction === 'approve' ? t('simApprovingBtn') : t('simApproveBtn')}
              </button>
              <button
                type="button"
                data-testid="sim-step-deny-btn"
                onClick={() => void runAuthorizeStep('deny')}
                disabled={runningFullFlow || busyAction !== null || !codeChallenge}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'deny' ? t('simDenyingBtn') : t('simDenyBtn')}
              </button>
            </div>

            {lastRedirectTo && (
              <div className="pt-2 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">{t('simStateVerify')}</span>
                  <span className={redirectStateMatch ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                    {redirectStateMatch ? t('simMatched') : t('simMismatch')}
                  </span>
                </div>
                <div dir="ltr" className="font-mono text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2 break-all">
                  {lastRedirectTo}
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Token Exchange */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {t('simStep3Title')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('simStep3Desc')}
                </p>
              </div>
              <button
                type="button"
                data-testid="sim-step-exchange-btn"
                onClick={() => void runTokenExchange()}
                disabled={runningFullFlow || busyAction !== null || !authorizationCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {busyAction === 'exchange' ? t('simExchangingBtn') : t('simExchangeBtn')}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="sim-code-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                  {t('simAuthCodeLabel')}
                </label>
                <input
                  id="sim-code-input"
                  type="text"
                  dir="ltr"
                  value={authorizationCode}
                  onChange={(e) => setAuthorizationCode(e.target.value)}
                  placeholder="code..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
              <div>
                <label htmlFor="sim-verifier-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                  {t('simVerifierLabel')}
                </label>
                <input
                  id="sim-verifier-input"
                  type="text"
                  dir="ltr"
                  value={codeVerifier}
                  onChange={(e) => setCodeVerifier(e.target.value)}
                  placeholder="code_verifier..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
            </div>

            {accessToken && (
              <div className="pt-2 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 shrink-0">{t('simAccessToken')}</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <code dir="ltr" className="font-mono text-slate-900 truncate max-w-[200px]">
                      {showSecrets ? accessToken : redactTokenValue(accessToken)}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(accessToken, 'sim_at')}
                      aria-label={t('simAccessToken')}
                      className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                    >
                      {copiedKey === 'sim_at' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                {refreshToken && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 shrink-0">{t('simRefreshToken')}</span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <code dir="ltr" className="font-mono text-slate-900 truncate max-w-[200px]">
                        {showSecrets ? refreshToken : redactTokenValue(refreshToken)}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopy(refreshToken, 'sim_rt')}
                        aria-label={t('simRefreshToken')}
                        className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                      >
                        {copiedKey === 'sim_rt' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 text-slate-500">
                  <span>{t('simGrantedScope')}</span>
                  <code dir="ltr" className="font-mono text-slate-800 truncate">{tokenScope || '—'}</code>
                </div>
                {tokenExpiresIn !== null && (
                  <div className="flex items-center justify-between gap-2 text-slate-500">
                    <span>{t('simExpiresIn')}</span>
                    <span dir="ltr" className="font-mono tabular-nums text-slate-800">{tokenExpiresIn}s</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 4: Token Lifecycle */}
          <div className="p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {t('simStep4Title')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('simStep4Desc')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="sim-step-introspect-btn"
                onClick={() => void runIntrospect()}
                disabled={runningFullFlow || busyAction !== null || !accessToken}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'introspect' ? t('simIntrospectBusy') : t('simIntrospectBtn')}
              </button>

              <button
                type="button"
                data-testid="sim-step-refresh-btn"
                onClick={() => void runRefreshGrant()}
                disabled={runningFullFlow || busyAction !== null || !refreshToken}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {busyAction === 'refresh' ? t('simRefreshBusy') : t('simRefreshBtn')}
              </button>

              <button
                type="button"
                data-testid="sim-step-revoke-btn"
                onClick={() => void runRevokeToken()}
                disabled={runningFullFlow || busyAction !== null || (!accessToken && !refreshToken)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Ban className="w-3.5 h-3.5" />
                {busyAction === 'revoke' ? t('simRevokeBusy') : t('simRevokeBtn')}
              </button>
            </div>

            {introspection && (
              <div className="pt-2 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">{t('simStatusLabel')}</span>
                  <span className={introspection.active ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                    {introspection.active ? t('simActiveStatus') : t('simRevokedStatus')}
                  </span>
                </div>
                {introspection.active && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">{t('simIssuedAt')}</span>
                      <span dir="ltr" className="font-mono tabular-nums text-slate-700">
                        {formatUtcTimestamp(introspection.iat)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">{t('simExpiresAt')}</span>
                      <span dir="ltr" className="font-mono tabular-nums text-slate-700">
                        {formatUtcTimestamp(introspection.exp)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Step 5: Live Resource Verification */}
          <div className="p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {t('simStep5Title')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('simStep5Desc')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="sim-step-mcp-btn"
                onClick={() => void runMcpVerify()}
                disabled={runningFullFlow || busyAction !== null || !accessToken}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'mcp_verify' ? t('simVerifyingMcpBtn') : t('simVerifyMcpBtn')}
              </button>
              <button
                type="button"
                data-testid="sim-step-unauth-btn"
                onClick={() => void runMcpVerify({ unauthenticated: true })}
                disabled={runningFullFlow || busyAction !== null}
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'mcp_unauth' ? t('simTestingUnauthBtn') : t('simTestUnauthBtn')}
              </button>
            </div>
          </div>
        </section>

        {/* Right Column: Live HTTP Wire Trace & Inspector */}
        <section
          aria-label={t('simTraceTitle')}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-900">{t('simTraceTitle')}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-500 font-mono tabular-nums">
                {traces.length} {locale === 'ar' ? 'طلب' : traces.length === 1 ? 'request' : 'requests'}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showTraceSecrets}
                  onChange={(e) => setShowTraceSecrets(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600"
                />
                {t('simTraceShowSecrets')}
              </label>

              {traces.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTraces([]);
                    setActiveTraceId(null);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  {t('simTraceClear')}
                </button>
              )}
            </div>
          </div>

          {traces.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">
                {t('simTraceEmptyTitle')}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {t('simTraceEmptyDesc')}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {/* Trace List */}
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                {traces.map((trace) => {
                  const isSelected = activeTrace?.id === trace.id;
                  return (
                    <button
                      key={trace.id}
                      type="button"
                      onClick={() => setActiveTraceId(trace.id)}
                      className={`w-full text-start px-5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-indigo-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div dir="ltr" className="min-w-0 flex items-center gap-2.5 text-xs">
                        <span
                          className={`font-mono font-semibold shrink-0 ${
                            trace.ok ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {trace.status}
                        </span>
                        <span className="font-mono text-slate-500 shrink-0">{trace.method}</span>
                        <span className="font-medium text-slate-900 truncate">{trace.step}</span>
                      </div>
                      <div dir="ltr" className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                        <span>{trace.latencyMs}ms</span>
                        <span aria-hidden="true">·</span>
                        <span>{trace.timestamp}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Trace Detail */}
              {activeTrace && (
                <div className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div dir="ltr" className="flex items-center gap-2 min-w-0">
                      {activeTrace.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <span className="font-mono font-semibold text-slate-900">
                        {activeTrace.method}
                      </span>
                      <code className="font-mono text-slate-700 truncate">{activeTrace.url}</code>
                    </div>
                    <div dir="ltr" className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      <span className={activeTrace.ok ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                        HTTP {activeTrace.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeTrace.latencyMs}ms</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      {t('simReqHeaderBody')}
                    </div>
                    <pre dir="ltr" className="bg-slate-900 text-slate-100 p-3.5 rounded-lg text-xs font-mono whitespace-pre-wrap break-words overflow-x-auto max-h-44">
                      {`${showTraceSecrets ? activeTrace.rawRequestHeaders : activeTrace.requestHeaders}\n\n${showTraceSecrets ? activeTrace.rawRequestBody : activeTrace.requestBody}`}
                    </pre>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">
                        {t('simResBody')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            showTraceSecrets ? activeTrace.rawResponseBody : activeTrace.responseBody,
                            'trace_res'
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        {copiedKey === 'trace_res' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedKey === 'trace_res' ? t('copied') : t('simCopyRes')}
                      </button>
                    </div>
                    <pre dir="ltr" className="bg-slate-900 text-slate-100 p-3.5 rounded-lg text-xs font-mono whitespace-pre-wrap break-words overflow-x-auto max-h-72">
                      {showTraceSecrets ? activeTrace.rawResponseBody : activeTrace.responseBody}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
