import { NextRequest, NextResponse } from 'next/server';
import { oauthStore } from '@/lib/oauth-store';
import { validateClientInput } from '@/lib/client-utils';
import { extractBearerToken } from '@/lib/gateway-utils';
import { MAX_RATE_LIMIT_PER_MINUTE, MIN_RATE_LIMIT_PER_MINUTE } from '@/lib/runtime-guardrails';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = oauthStore.getClientById(id);
  if (!existing) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  try {
    const body = await req.json();

    if (body.action === 'rotate_secret') {
      const updated = oauthStore.rotateClientSecret(id);
      if (updated) {
        oauthStore.addAuditLog({
          id: 'log_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16),
          timestamp: new Date().toISOString(),
          clientName: updated.name,
          action: 'Client Secret Rotated',
          endpoint: `/api/clients/${id}`,
          status: 'success',
          details: `Rotated client secret for ${updated.clientId}.`,
        });
      }
      return NextResponse.json({
        client: updated ? { ...updated, activeTokenCount: oauthStore.getActiveTokensCountForClient(updated.clientId) } : null,
      });
    }

    const name = typeof body.name === 'string' ? body.name : existing.name;
    const description = typeof body.description === 'string' ? body.description : existing.description;
    const redirectUrisText = Array.isArray(body.redirectUris)
      ? body.redirectUris.join('\n')
      : typeof body.redirectUrisText === 'string'
      ? body.redirectUrisText
      : existing.redirectUris.join('\n');
    const scopes = Array.isArray(body.scopes) ? body.scopes : existing.scopes;
    const grants = Array.isArray(body.grants) ? body.grants : existing.grants;

    const validation = validateClientInput({
      name,
      description,
      redirectUrisText,
      scopes,
      grants,
    });

    if (!validation.valid) {
      return NextResponse.json(
        { error: 'validation_error', errors: validation.errors },
        { status: 400 }
      );
    }

    const status =
      body.status === 'paused' || body.status === 'quarantined' || body.status === 'active'
        ? body.status
        : existing.status;
    const readOnlyMode =
      typeof body.readOnlyMode === 'boolean' ? body.readOnlyMode : existing.readOnlyMode;
    const allowedTools: string[] | undefined = Array.isArray(body.allowedTools)
      ? Array.from(new Set<string>(body.allowedTools.map((t: unknown) => String(t).trim()).filter(Boolean)))
      : existing.allowedTools;

    let rateLimitPerMinute = existing.rateLimitPerMinute ?? 0;
    if (body.rateLimitPerMinute !== undefined) {
      const parsedLimit =
        body.rateLimitPerMinute === null || body.rateLimitPerMinute === ''
          ? 0
          : Number(body.rateLimitPerMinute);
      if (
        !Number.isFinite(parsedLimit) ||
        !Number.isInteger(parsedLimit) ||
        (parsedLimit !== 0 &&
          (parsedLimit < MIN_RATE_LIMIT_PER_MINUTE || parsedLimit > MAX_RATE_LIMIT_PER_MINUTE))
      ) {
        return NextResponse.json(
          {
            error: 'validation_error',
            errors: {
              rateLimitPerMinute: `Rate limit must be 0 (use gateway default) or an integer between ${MIN_RATE_LIMIT_PER_MINUTE} and ${MAX_RATE_LIMIT_PER_MINUTE} req/min.`,
            },
          },
          { status: 400 }
        );
      }
      rateLimitPerMinute = parsedLimit;
    }

    const updated = oauthStore.updateClient(id, {
      name: name.trim(),
      description: description.trim(),
      redirectUris: validation.parsedRedirectUris,
      scopes,
      grants,
      isTrusted: typeof body.isTrusted === 'boolean' ? body.isTrusted : existing.isTrusted,
      status,
      readOnlyMode,
      allowedTools,
      rateLimitPerMinute,
    });

    if (updated) {
      oauthStore.addAuditLog({
        id: 'log_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16),
        timestamp: new Date().toISOString(),
        clientName: updated.name,
        action: 'Client Updated',
        endpoint: `/api/clients/${id}`,
        status: 'success',
        details: `Updated configuration for ${updated.clientId} (status: ${updated.status}, readOnly: ${Boolean(updated.readOnlyMode)}, rateLimit: ${updated.rateLimitPerMinute || 'default'}/min, tools: ${updated.allowedTools?.length ? updated.allowedTools.join(',') : 'all'}).`,
      });
    }

    return NextResponse.json({
      client: updated ? { ...updated, activeTokenCount: oauthStore.getActiveTokensCountForClient(updated.clientId) } : null,
    });
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const adminToken = extractBearerToken(req.headers.get('authorization'));
  if (!oauthStore.verifyAdminSessionToken(adminToken)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = oauthStore.getClientById(id);
  const deleted = oauthStore.deleteClient(id);
  if (!deleted) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  if (existing) {
    oauthStore.addAuditLog({
      id: 'log_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16),
      timestamp: new Date().toISOString(),
      clientName: existing.name,
      action: 'Client Deleted',
      endpoint: `/api/clients/${id}`,
      status: 'success',
      details: `Revoked and deleted OAuth2 client ${existing.clientId} along with all active tokens.`,
    });
  }
  return NextResponse.json({ success: true });
}
