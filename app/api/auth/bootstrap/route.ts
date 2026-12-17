import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { UpstreamTargetType, validateUpstreamConfig } from '@/lib/gateway-utils';
import { isValidEightDigitKey } from '@/lib/oauth-crypto';

export async function POST(req: NextRequest) {
  if (!oauthStore.needsBootstrap()) {
    return NextResponse.json(
      {
        error: 'already_configured',
        error_description: 'Gateway is already configured. Unlock with your 8-digit approval key.',
      },
      { status: 403 }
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
    const approvalKey = typeof body.approvalKey === 'string' ? body.approvalKey : '';

    const validation = validateUpstreamConfig({
      targetType,
      targetUrl,
      apiToken,
    });

    const errors: Record<string, string> = { ...validation.errors };
    if (!oauthStore.isApprovalKeyConfigured() && !isValidEightDigitKey(approvalKey)) {
      errors.approvalKey = 'Approval access key must be exactly 8 numeric digits.';
    }

    if (Object.keys(errors).length > 0 || !validation.normalizedUrl) {
      return NextResponse.json({ error: 'validation_error', errors }, { status: 400 });
    }

    const result = oauthStore.claimBootstrapConfig(
      validation.resolvedTargetType,
      validation.normalizedUrl,
      apiToken.trim(),
      approvalKey
    );

    if (!result.ok || !result.config) {
      return NextResponse.json(
        { error: 'validation_error', errors: { approvalKey: result.error || 'Invalid approval key.' } },
        { status: 400 }
      );
    }

    const sessionToken = oauthStore.issueAdminSessionToken();
    return NextResponse.json({ config: result.config, sessionToken }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}
