import { NextRequest, NextResponse } from 'next/server';
import { getProtectedResourceMetadata } from '@/lib/oauth-metadata';

export async function GET(req: NextRequest) {
  return NextResponse.json(
    getProtectedResourceMetadata(req.nextUrl.origin, process.env.APP_URL),
    { headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=600' } }
  );
}
