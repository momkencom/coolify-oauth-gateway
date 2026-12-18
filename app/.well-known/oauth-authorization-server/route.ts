import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const configured = process.env.APP_URL?.trim();
  let origin = req.nextUrl.origin;
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        origin = parsed.origin;
      }
    } catch {
      // Use the reverse-proxy request origin when APP_URL is invalid.
    }
  }

  return NextResponse.json({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    introspection_endpoint: `${origin}/api/oauth/introspect`,
    scopes_supported: [
      'coolify:read',
      'coolify:write',
      'coolify:deploy',
      'servers:manage',
      'databases:manage',
      'mcp:execute',
      'offline_access',
    ],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic', 'none'],
    code_challenge_methods_supported: ['S256'],
    resource_parameter_supported: true,
  }, {
    headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=600' },
  });
}
