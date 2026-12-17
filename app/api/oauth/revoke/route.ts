import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';

export async function POST(req: NextRequest) {
  let token: string | null = null;
  const contentType = req.headers.get('content-type') || '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const formData = await req.formData();
    token = formData.get('token') as string;
  } else {
    try {
      const body = await req.json();
      token = body.token;
    } catch (e) {}
  }

  if (!token) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const tokenRecord = oauthStore.getTokenByAccessToken(token);
  if (tokenRecord) {
    oauthStore.revokeToken(tokenRecord.id);
  }

  return NextResponse.json({ success: true });
}
