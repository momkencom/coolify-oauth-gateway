import { NextRequest } from 'next/server';
import { proxyCoolifyRestRequest } from '@/lib/rest-proxy';

async function handleServerApiProxy(
  req: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  const { path } = await context.params;
  return proxyCoolifyRestRequest(req, path || [], 'server_api');
}

export const GET = handleServerApiProxy;
export const POST = handleServerApiProxy;
export const PUT = handleServerApiProxy;
export const PATCH = handleServerApiProxy;
export const DELETE = handleServerApiProxy;
export const HEAD = handleServerApiProxy;
export const OPTIONS = handleServerApiProxy;
