export function extractAuthorizationCode(response: unknown): string | null {
  if (!response || typeof response !== 'object') return null;
  const payload = response as { code?: unknown; redirectTo?: unknown };
  if (typeof payload.code === 'string' && payload.code.trim()) {
    return payload.code.trim();
  }
  if (typeof payload.redirectTo === 'string') {
    try {
      return new URL(payload.redirectTo, 'https://gateway.invalid').searchParams.get('code');
    } catch {
      return null;
    }
  }
  return null;
}

export interface McpSchemaProperty {
  type?: string;
  description?: string;
}

export interface McpInputSchema {
  type?: string;
  properties?: Record<string, McpSchemaProperty>;
  required?: string[];
}

export function buildJsonRpcRequest(
  method: string,
  params: Record<string, unknown> = {},
  id: number | string = 1
) {
  return {
    jsonrpc: '2.0' as const,
    method: method.trim(),
    params,
    id,
  };
}

export function buildJsonRpcNotification(
  method: string,
  params?: Record<string, unknown>
) {
  return params && Object.keys(params).length > 0
    ? { jsonrpc: '2.0' as const, method: method.trim(), params }
    : { jsonrpc: '2.0' as const, method: method.trim() };
}

export function parseJsonParams(rawText: string): {
  ok: boolean;
  params: Record<string, unknown>;
  error?: string;
} {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: true, params: {} };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        params: {},
        error: 'JSON-RPC params must be a JSON object.',
      };
    }
    return { ok: true, params: parsed as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      params: {},
      error: 'Invalid JSON syntax in parameters.',
    };
  }
}

export function buildDefaultToolArgs(
  inputSchema?: McpInputSchema
): Record<string, string | boolean> {
  const defaults: Record<string, string | boolean> = {};
  const props = inputSchema?.properties;
  if (!props) return defaults;

  for (const [key, prop] of Object.entries(props)) {
    if (prop.type === 'boolean') {
      defaults[key] = false;
    } else if (key === 'app_id') {
      defaults[key] = 'app_saas_dashboard';
    } else if (key === 'server_id') {
      defaults[key] = 'srv_production_01';
    } else {
      defaults[key] = '';
    }
  }
  return defaults;
}

export function coerceToolArgs(
  inputSchema: McpInputSchema | undefined,
  draftValues: Record<string, string | boolean>
): { ok: boolean; args: Record<string, unknown>; missingRequired: string[] } {
  const props = inputSchema?.properties || {};
  const required = inputSchema?.required || [];
  const args: Record<string, unknown> = {};
  const missingRequired: string[] = [];

  for (const [key, prop] of Object.entries(props)) {
    const rawVal = draftValues[key];
    if (prop.type === 'boolean') {
      args[key] = Boolean(rawVal);
      continue;
    }

    const strVal = typeof rawVal === 'string' ? rawVal.trim() : '';
    if (!strVal) {
      if (required.includes(key)) {
        missingRequired.push(key);
      }
      continue;
    }

    if (prop.type === 'number' || prop.type === 'integer') {
      const num = Number(strVal);
      if (!Number.isNaN(num)) {
        args[key] = num;
        continue;
      }
    }

    args[key] = strVal;
  }

  for (const reqKey of required) {
    if (!(reqKey in args) && !missingRequired.includes(reqKey)) {
      missingRequired.push(reqKey);
    }
  }

  return {
    ok: missingRequired.length === 0,
    args,
    missingRequired,
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function generatePkcePair(): Promise<{
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256' | 'plain';
}> {
  const randomBytes = new Uint8Array(32);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }

  const codeVerifier = bytesToBase64Url(randomBytes);

  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const encoded = new TextEncoder().encode(codeVerifier);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return {
      codeVerifier,
      codeChallenge: bytesToBase64Url(new Uint8Array(digest)),
      codeChallengeMethod: 'S256',
    };
  }

  return {
    codeVerifier,
    codeChallenge: codeVerifier,
    codeChallengeMethod: 'plain',
  };
}
