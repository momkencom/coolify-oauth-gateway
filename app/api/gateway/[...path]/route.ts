import { NextRequest } from 'next/server';
import { proxyCoolifyRestRequest } from '@/lib/rest-proxy';

async function handleGatewayProxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  return proxyCoolifyRestRequest(req, path, 'gateway_alias');
}

export const GET = handleGatewayProxy;
export const POST = handleGatewayProxy;
export const PUT = handleGatewayProxy;
export const PATCH = handleGatewayProxy;
export const DELETE = handleGatewayProxy;
export const HEAD = handleGatewayProxy;
