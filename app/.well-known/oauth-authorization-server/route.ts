import { NextRequest, NextResponse } from 'next/server';
import {
  buildAuthorizationServerMetadata,
  resolvePublicOrigin,
} from '@/lib/oauth-protocol';
import { oauthStore } from '@/lib/oauth-store';
import { getCorsHeaders } from '@/lib/runtime-guardrails';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(req.headers.get('origin'), oauthStore.getAllowedCorsOrigins(), 'GET, OPTIONS'),
  });
}

export async function GET(req: NextRequest) {
  const origin = resolvePublicOrigin(req.nextUrl.origin, process.env.APP_URL);
  const cors = getCorsHeaders(req.headers.get('origin'), oauthStore.getAllowedCorsOrigins(), 'GET, OPTIONS');
  return NextResponse.json(buildAuthorizationServerMetadata(origin), {
    headers: {
      ...cors,
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  });
}
