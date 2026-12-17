import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const origin = process.env.APP_URL?.replace(/\/+$/, '') || req.nextUrl.origin;

  return NextResponse.json({
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    introspection_endpoint: `${origin}/api/oauth/introspect`,
    scopes_supported: [
      'coolify:read',
      'coolify:write',
      'coolify:deploy',
      'servers:manage',
      'databases:manage',
      'mcp:execute',
    ],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic', 'none'],
    code_challenge_methods_supported: ['S256', 'plain'],
  });
}
