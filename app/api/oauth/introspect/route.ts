import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { evaluateClientLifecycle } from '@/lib/security-policy';

export async function POST(req: NextRequest) {
  let token: string | null = null;
  const contentType = req.headers.get('content-type') || '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const formData = await req.formData();
    token = formData.get('token') as string;
  } else {
    try {
      const body = await req.json();
      token = body.token ?? null;
    } catch {
      // handled below
    }
  }

  if (!token) {
    return NextResponse.json({ active: false }, { status: 400 });
  }

  const verified = oauthStore.verifyStatelessAccessToken(token);
  if (!verified) {
    return NextResponse.json({ active: false });
  }

  const client = oauthStore.getClientByClientId(verified.clientId);
  if (!evaluateClientLifecycle(client).allowed) {
    return NextResponse.json({ active: false });
  }

  return NextResponse.json({
    active: true,
    client_id: verified.clientId,
    scope: verified.scopes.join(' '),
    exp: Math.floor(verified.exp / 1000),
    iat: Math.floor(verified.iat / 1000),
  });
}
