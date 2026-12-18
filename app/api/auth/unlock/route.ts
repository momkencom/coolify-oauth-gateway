import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { isValidEightDigitKey } from '@/lib/oauth-crypto';

export async function POST(req: NextRequest) {
  if (!oauthStore.isApprovalKeyConfigured()) {
    return NextResponse.json(
      { error: 'bootstrap_required', error_description: 'Configure your gateway and 8-digit approval key first.' },
      { status: 400 }
    );
  }

  try {
    const body = await req.json();
    const approvalKey = typeof body.approvalKey === 'string' ? body.approvalKey : '';

    if (!isValidEightDigitKey(approvalKey)) {
      return NextResponse.json(
        { error: 'invalid_key', error_description: 'Enter a valid 8-digit numeric approval access key.' },
        { status: 400 }
      );
    }

    const check = oauthStore.verifyApprovalKeyWithLockout(approvalKey, '/api/auth/unlock', 'Gateway Admin');
    if (check.locked) {
      return NextResponse.json(
        {
          error: 'too_many_requests',
          error_description: `Too many failed approval key attempts. Try again in ${check.retryAfterSeconds} seconds.`,
          retryAfterSeconds: check.retryAfterSeconds,
        },
        { status: 429, headers: { 'Retry-After': String(check.retryAfterSeconds) } }
      );
    }

    if (!check.ok) {
      return NextResponse.json(
        {
          error: 'unauthorized',
          error_description: `Invalid 8-digit approval access key (${check.attemptsRemaining} attempts remaining before temporary lockout).`,
          attemptsRemaining: check.attemptsRemaining,
        },
        { status: 401 }
      );
    }

    const sessionToken = oauthStore.issueAdminSessionToken();
    return NextResponse.json({
      sessionToken,
      config: oauthStore.getUpstreamConfigPublic(),
    });
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}
