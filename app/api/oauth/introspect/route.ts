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
    return NextResponse.json({ active: false }, { status: 400 });
  }

  const tokenRecord = oauthStore.getTokenByAccessToken(token);
  if (!tokenRecord) {
    return NextResponse.json({ active: false });
  }

  return NextResponse.json({
    active: true,
    client_id: tokenRecord.clientId,
    scope: tokenRecord.scopes.join(' '),
    exp: Math.floor(new Date(tokenRecord.expiresAt).getTime() / 1000),
    iat: Math.floor(new Date(tokenRecord.createdAt).getTime() / 1000),
  });
}
