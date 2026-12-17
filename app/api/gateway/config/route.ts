import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken, UpstreamTargetType, validateUpstreamConfig } from '@/lib/gateway-utils';

export async function GET() {
  return NextResponse.json({ config: oauthStore.getUpstreamConfigPublic() });
}

export async function POST(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json(
      { error: 'unauthorized', error_description: 'Unlock gateway with your 8-digit approval key first.' },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    const targetType =
      typeof body.targetType === 'string'
        ? (body.targetType as UpstreamTargetType | 'auto')
        : undefined;
    const targetUrl = typeof body.targetUrl === 'string' ? body.targetUrl : '';
    const apiToken = typeof body.apiToken === 'string' ? body.apiToken : '';

    const validation = validateUpstreamConfig({
      targetType,
      targetUrl,
      apiToken,
    });

    if (!validation.valid || !validation.normalizedUrl) {
      return NextResponse.json(
        { error: 'validation_error', errors: validation.errors },
        { status: 400 }
      );
    }

    const config = oauthStore.setUpstreamConfig(
      validation.resolvedTargetType,
      validation.normalizedUrl,
      apiToken.trim()
    );

    return NextResponse.json({ config }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json(
      { error: 'unauthorized', error_description: 'Unlock gateway with your 8-digit approval key first.' },
      { status: 401 }
    );
  }

  const config = oauthStore.clearUpstreamConfig();
  return NextResponse.json({ config }, { status: 200 });
}
