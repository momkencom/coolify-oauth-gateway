import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { extractBearerToken } from '@/lib/gateway-utils';
import { validateSecuritySettingsInput } from '@/lib/security-policy';

export async function GET(req: NextRequest) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json(
      { error: 'unauthorized', error_description: 'Unlock gateway with your 8-digit approval key first.' },
      { status: 401 }
    );
  }

  return NextResponse.json({
    securitySettings: oauthStore.getSecuritySettings(),
    lockoutStatus: oauthStore.getApprovalLockoutStatus(),
    jwksStatus: oauthStore.getJwksStatus(),
    webhookDeliveries: oauthStore.getWebhookDeliveries(),
  });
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

    if (body?.action === 'test_webhook') {
      const result = await oauthStore.sendTestWebhook();
      return NextResponse.json(
        {
          ok: result.ok,
          status: result.status,
          attempts: result.attempts,
          error: result.error,
          securitySettings: oauthStore.getSecuritySettings(),
          webhookDeliveries: oauthStore.getWebhookDeliveries(),
        },
        { status: result.ok ? 200 : 400 }
      );
    }

    const validation = validateSecuritySettingsInput(body ?? {});
    if (!validation.valid) {
      return NextResponse.json(
        { error: 'validation_error', errors: validation.errors },
        { status: 400 }
      );
    }

    const securitySettings = oauthStore.setSecuritySettings(validation.normalized);
    return NextResponse.json({
      securitySettings,
      config: oauthStore.getUpstreamConfigPublic(),
      jwksStatus: oauthStore.getJwksStatus(),
      webhookDeliveries: oauthStore.getWebhookDeliveries(),
    });
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}
