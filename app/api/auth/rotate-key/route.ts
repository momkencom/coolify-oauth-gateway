import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken } from '@/lib/gateway-utils';

export async function POST(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const currentKey = typeof body.currentKey === 'string' ? body.currentKey.trim() : '';
    const newKey = typeof body.newKey === 'string' ? body.newKey.trim() : '';

    if (!currentKey || !newKey) {
      return NextResponse.json(
        {
          error: 'invalid_request',
          error_description: 'Both current and new 8-digit approval access keys are required.',
        },
        { status: 400 }
      );
    }

    const result = oauthStore.rotateApprovalKey(currentKey, newKey);
    if (!result.ok) {
      if (result.locked) {
        return NextResponse.json(
          {
            error: 'too_many_requests',
            error_description: result.error || 'Too many failed key attempts.',
            retryAfterSeconds: result.retryAfterSeconds,
          },
          { status: 429, headers: { 'Retry-After': String(result.retryAfterSeconds ?? 900) } }
        );
      }
      return NextResponse.json(
        {
          error: 'invalid_key',
          error_description: result.error || 'Unable to rotate approval access key.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}
