import { NextRequest } from 'next/server';
import { proxyCoolifyRestRequest } from '@/lib/rest-proxy';

async function handleApiProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  return proxyCoolifyRestRequest(req, path, 'api_root');
}

export const GET = handleApiProxy;
export const POST = handleApiProxy;
export const PUT = handleApiProxy;
export const PATCH = handleApiProxy;
export const DELETE = handleApiProxy;
export const HEAD = handleApiProxy;
