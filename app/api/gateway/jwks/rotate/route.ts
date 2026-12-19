import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken } from '@/lib/gateway-utils';
import { clampGraceHours } from '@/lib/runtime-guardrails';

export async function POST(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json(
      { error: 'unauthorized', error_description: 'Unlock gateway with your 8-digit approval key first.' },
      { status: 401 }
    );
  }

  let graceHours = 24;
  try {
    const rawText = await req.text();
    if (rawText.trim()) {
      const body = JSON.parse(rawText) as { graceHours?: unknown };
      if (body.graceHours !== undefined) {
        graceHours = clampGraceHours(body.graceHours, 24);
      }
    }
  } catch {
    return NextResponse.json(
      { error: 'invalid_json', error_description: 'Request body must be valid JSON.' },
      { status: 400 }
    );
  }

  const rotated = oauthStore.rotateJwksKey(graceHours);
  return NextResponse.json({
    ok: true,
    graceHours,
    jwksStatus: rotated.jwksStatus,
    publicJwks: rotated.publicJwks,
  });
}
