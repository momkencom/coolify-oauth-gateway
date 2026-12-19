import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken } from '@/lib/gateway-utils';
import {
  buildAuthorizationServerMetadata,
  buildOidcDiscoveryMetadata,
  resolvePublicOrigin,
} from '@/lib/oauth-protocol';
import { getCanonicalMcpResource } from '@/lib/oauth-crypto';
import { getProtectedResourceMetadata } from '@/lib/oauth-metadata';
import {
  ConformanceCheckResult,
  ConformanceReport,
  evaluateJwksDocument,
  summarizeConformanceChecks,
} from '@/lib/conformance-checker';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };

async function probeLocalEndpoint(
  baseUrl: string,
  path: string,
  init?: RequestInit
): Promise<{ status: number; headers: Headers; text: string; latencyMs: number } | null> {
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      cache: 'no-store',
      signal: controller.signal,
    });
    const text = await res.text();
    return {
      status: res.status,
      headers: res.headers,
      text,
      latencyMs: Math.max(1, Date.now() - started),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json(
      { error: 'unauthorized', error_description: 'Admin session token required.' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const issuer = resolvePublicOrigin(req.nextUrl.origin, process.env.APP_URL);
  const canonicalResource = getCanonicalMcpResource(req.nextUrl.origin, process.env.APP_URL);
  // Fixed loopback base to verify live Next.js route wiring without accepting user URLs.
  const localBase = `http://127.0.0.1:${process.env.PORT || '3000'}`;

  const checks: ConformanceCheckResult[] = [];

  // 1. OAuth2 Authorization Server Metadata
  {
    const started = Date.now();
    const expected = buildAuthorizationServerMetadata(issuer);
    const live = await probeLocalEndpoint(localBase, '/.well-known/oauth-authorization-server');
    if (live && live.status === 200) {
      try {
        const parsed = JSON.parse(live.text) as Record<string, unknown>;
        const hasPkce =
          Array.isArray(parsed.code_challenge_methods_supported) &&
          parsed.code_challenge_methods_supported.includes('S256');
        const hasJwks = typeof parsed.jwks_uri === 'string' && parsed.jwks_uri.endsWith('/.well-known/jwks.json');
        const hasCc =
          Array.isArray(parsed.grant_types_supported) &&
          parsed.grant_types_supported.includes('client_credentials');
        checks.push({
          id: 'auth-meta',
          labelKey: 'confCheckAuthMeta',
          endpoint: '/.well-known/oauth-authorization-server',
          status: hasPkce && hasJwks && hasCc ? 'pass' : 'warn',
          detail:
            hasPkce && hasJwks && hasCc
              ? `HTTP 200 · PKCE S256, jwks_uri, and client_credentials advertised.`
              : `HTTP 200 · Missing one or more recommended fields (S256/jwks_uri/client_credentials).`,
          latencyMs: live.latencyMs,
        });
      } catch {
        checks.push({
          id: 'auth-meta',
          labelKey: 'confCheckAuthMeta',
          endpoint: '/.well-known/oauth-authorization-server',
          status: 'fail',
          detail: 'Endpoint returned invalid JSON.',
          latencyMs: live.latencyMs,
        });
      }
    } else {
      checks.push({
        id: 'auth-meta',
        labelKey: 'confCheckAuthMeta',
        endpoint: '/.well-known/oauth-authorization-server',
        status: expected.jwks_uri ? 'warn' : 'fail',
        detail: live ? `HTTP ${live.status}` : 'Loopback probe unreachable.',
        latencyMs: Math.max(1, Date.now() - started),
      });
    }
  }

  // 2. OIDC Discovery
  {
    const started = Date.now();
    const fallback = buildOidcDiscoveryMetadata(issuer);
    const live = await probeLocalEndpoint(localBase, '/.well-known/openid-configuration');
    if (live && live.status === 200) {
      try {
        const parsed = JSON.parse(live.text) as Record<string, unknown>;
        const supportsRs256 =
          Array.isArray(parsed.id_token_signing_alg_values_supported) &&
          parsed.id_token_signing_alg_values_supported.includes('RS256');
        checks.push({
          id: 'oidc',
          labelKey: 'confCheckOidc',
          endpoint: '/.well-known/openid-configuration',
          status: supportsRs256 ? 'pass' : 'warn',
          detail: supportsRs256
            ? 'HTTP 200 · RS256 signing algorithm and claims advertised.'
            : 'HTTP 200 · RS256 not listed in discovery metadata.',
          latencyMs: live.latencyMs,
        });
      } catch {
        checks.push({
          id: 'oidc',
          labelKey: 'confCheckOidc',
          endpoint: '/.well-known/openid-configuration',
          status: 'fail',
          detail: 'OIDC metadata returned invalid JSON.',
          latencyMs: live.latencyMs,
        });
      }
    } else {
      checks.push({
        id: 'oidc',
        labelKey: 'confCheckOidc',
        endpoint: '/.well-known/openid-configuration',
        status: fallback.id_token_signing_alg_values_supported.includes('RS256') ? 'warn' : 'fail',
        detail: live ? `HTTP ${live.status}` : 'Loopback probe unreachable.',
        latencyMs: Math.max(1, Date.now() - started),
      });
    }
  }

  // 3. Public JWKS Safety
  {
    const started = Date.now();
    const live = await probeLocalEndpoint(localBase, '/.well-known/jwks.json');
    if (live && live.status === 200) {
      try {
        const parsed = JSON.parse(live.text);
        const evalRes = evaluateJwksDocument(parsed);
        checks.push({
          id: 'jwks',
          labelKey: 'confCheckJwks',
          endpoint: '/.well-known/jwks.json',
          status: evalRes.status,
          detail: evalRes.detail,
          latencyMs: live.latencyMs,
        });
      } catch {
        checks.push({
          id: 'jwks',
          labelKey: 'confCheckJwks',
          endpoint: '/.well-known/jwks.json',
          status: 'fail',
          detail: 'JWKS returned invalid JSON.',
          latencyMs: live.latencyMs,
        });
      }
    } else {
      const localEval = evaluateJwksDocument(oauthStore.getPublicJwks());
      checks.push({
        id: 'jwks',
        labelKey: 'confCheckJwks',
        endpoint: '/.well-known/jwks.json',
        status: localEval.status === 'fail' ? 'fail' : 'warn',
        detail: localEval.detail,
        latencyMs: Math.max(1, Date.now() - started),
      });
    }
  }

  // 4. Protected Resource Metadata (RFC 9728)
  {
    const started = Date.now();
    const live = await probeLocalEndpoint(
      localBase,
      '/.well-known/oauth-protected-resource/mcp'
    );
    if (live && live.status === 200) {
      try {
        const parsed = JSON.parse(live.text) as Record<string, unknown>;
        const ok =
          typeof parsed.resource === 'string' &&
          parsed.resource.endsWith('/mcp') &&
          !parsed.resource.endsWith('/server/mcp') &&
          Array.isArray(parsed.authorization_servers) &&
          parsed.authorization_servers.length > 0;
        checks.push({
          id: 'prm',
          labelKey: 'confCheckPrm',
          endpoint: '/.well-known/oauth-protected-resource/mcp',
          status: ok ? 'pass' : 'warn',
          detail: ok
            ? `HTTP 200 · Resource bound to /mcp with authorization server.`
            : 'HTTP 200 · Resource or authorization_servers missing.',
          latencyMs: live.latencyMs,
        });
      } catch {
        checks.push({
          id: 'prm',
          labelKey: 'confCheckPrm',
          endpoint: '/.well-known/oauth-protected-resource/mcp',
          status: 'fail',
          detail: 'RFC 9728 metadata returned invalid JSON.',
          latencyMs: live.latencyMs,
        });
      }
    } else {
      const built = getProtectedResourceMetadata(req.nextUrl.origin, process.env.APP_URL);
      checks.push({
        id: 'prm',
        labelKey: 'confCheckPrm',
        endpoint: '/.well-known/oauth-protected-resource/mcp',
        status: built.resource.endsWith('/mcp') ? 'warn' : 'fail',
        detail: live ? `HTTP ${live.status}` : 'Loopback probe unreachable.',
        latencyMs: Math.max(1, Date.now() - started),
      });
    }
  }

  // 5. /mcp 401 Auth Challenge
  {
    const started = Date.now();
    const live = await probeLocalEndpoint(localBase, '/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', params: {}, id: 1 }),
    });
    const wwwAuth = live?.headers.get('www-authenticate') || '';
    const hasMetaChallenge = wwwAuth.toLowerCase().includes('resource_metadata');
    checks.push({
      id: 'mcp-gate',
      labelKey: 'confCheckMcpGate',
      endpoint: '/mcp',
      status: live?.status === 401 && hasMetaChallenge ? 'pass' : live?.status === 401 ? 'warn' : 'fail',
      detail:
        live?.status === 401 && hasMetaChallenge
          ? 'HTTP 401 with RFC 9728 WWW-Authenticate resource_metadata header.'
          : live?.status === 401
            ? 'HTTP 401 returned, but WWW-Authenticate lacks resource_metadata.'
            : live
              ? `Expected 401, received HTTP ${live.status}.`
              : 'Loopback probe unreachable.',
      latencyMs: live?.latencyMs ?? Math.max(1, Date.now() - started),
    });
  }

  // 6. /api 401 Auth Gate
  {
    const started = Date.now();
    const live = await probeLocalEndpoint(localBase, '/api/version');
    checks.push({
      id: 'rest-gate',
      labelKey: 'confCheckRestGate',
      endpoint: '/api/version',
      status: live?.status === 401 ? 'pass' : 'fail',
      detail:
        live?.status === 401
          ? 'HTTP 401 · Unauthenticated REST proxy traffic rejected.'
          : live
            ? `Expected 401, received HTTP ${live.status}.`
            : 'Loopback probe unreachable.',
      latencyMs: live?.latencyMs ?? Math.max(1, Date.now() - started),
    });
  }

  // 7. Introspection Auth Gate
  {
    const started = Date.now();
    const live = await probeLocalEndpoint(localBase, '/api/oauth/introspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'token=probe',
    });
    checks.push({
      id: 'introspect-gate',
      labelKey: 'confCheckIntrospectGate',
      endpoint: '/api/oauth/introspect',
      status: live?.status === 401 ? 'pass' : 'fail',
      detail:
        live?.status === 401
          ? 'HTTP 401 · Unauthenticated token introspection rejected.'
          : live
            ? `Expected 401, received HTTP ${live.status}.`
            : 'Loopback probe unreachable.',
      latencyMs: live?.latencyMs ?? Math.max(1, Date.now() - started),
    });
  }

  // 8. RS256 JWT Self-Sign & Verify Round-Trip
  {
    const started = Date.now();
    try {
      const probe = oauthStore.signAndVerifyEphemeralJwtProbe(issuer, canonicalResource);
      checks.push({
        id: 'jwt-signing',
        labelKey: 'confCheckJwtSigning',
        endpoint: 'JWKS RS256 Sign/Verify',
        status: probe.verified ? 'pass' : 'fail',
        detail: probe.verified
          ? `Signed and verified ephemeral ${probe.alg} JWT (kid: ${probe.kid}).`
          : 'RS256 signature verification failed.',
        latencyMs: Math.max(1, Date.now() - started),
      });
    } catch (err) {
      checks.push({
        id: 'jwt-signing',
        labelKey: 'confCheckJwtSigning',
        endpoint: 'JWKS RS256 Sign/Verify',
        status: 'fail',
        detail: err instanceof Error ? err.message : 'JWT signing probe failed.',
        latencyMs: Math.max(1, Date.now() - started),
      });
    }
  }

  // 9. Gateway Configuration & Registered Clients
  {
    const started = Date.now();
    const configured = oauthStore.isGatewayConfigured();
    const clientCount = oauthStore.getClients().length;
    checks.push({
      id: 'upstream-config',
      labelKey: 'confCheckUpstream',
      endpoint: 'SQLite Gateway Config',
      status: configured && clientCount > 0 ? 'pass' : configured ? 'warn' : 'fail',
      detail: configured
        ? `Upstream configured · ${clientCount} OAuth2 client(s) registered.`
        : 'Upstream Coolify URL or API token not configured.',
      latencyMs: Math.max(1, Date.now() - started),
    });
  }

  const report: ConformanceReport = {
    checkedAt: new Date().toISOString(),
    issuer,
    summary: summarizeConformanceChecks(checks),
    checks,
  };

  return NextResponse.json(report, { headers: NO_STORE_HEADERS });
}
