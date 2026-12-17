import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { UpstreamTargetType, validateUpstreamConfig } from '@/lib/gateway-utils';

export async function GET() {
  return NextResponse.json({ config: oauthStore.getUpstreamConfigPublic() });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const targetType = body.targetType as UpstreamTargetType;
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
      targetType,
      validation.normalizedUrl,
      apiToken.trim()
    );

    return NextResponse.json({ config }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}

export async function DELETE() {
  const config = oauthStore.clearUpstreamConfig();
  return NextResponse.json({ config }, { status: 200 });
}
