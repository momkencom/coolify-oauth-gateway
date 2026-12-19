export type ConformanceStatus = 'pass' | 'warn' | 'fail';

export interface ConformanceCheckResult {
  id: string;
  labelKey:
    | 'confCheckAuthMeta'
    | 'confCheckOidc'
    | 'confCheckJwks'
    | 'confCheckPrm'
    | 'confCheckMcpGate'
    | 'confCheckRestGate'
    | 'confCheckIntrospectGate'
    | 'confCheckJwtSigning'
    | 'confCheckUpstream';
  endpoint: string;
  status: ConformanceStatus;
  detail: string;
  latencyMs: number;
}

export interface ConformanceReport {
  checkedAt: string;
  issuer: string;
  summary: {
    passed: number;
    warnings: number;
    failed: number;
    total: number;
    overall: ConformanceStatus;
  };
  checks: ConformanceCheckResult[];
}

const PRIVATE_JWK_FIELDS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth'] as const;

export function hasPrivateJwkMaterial(jwk: Record<string, unknown>): boolean {
  return PRIVATE_JWK_FIELDS.some((field) => field in jwk);
}

export function evaluateJwksDocument(doc: unknown): {
  status: ConformanceStatus;
  detail: string;
} {
  if (!doc || typeof doc !== 'object') {
    return { status: 'fail', detail: 'JWKS response is not a JSON object.' };
  }
  const keys = (doc as { keys?: unknown }).keys;
  if (!Array.isArray(keys) || keys.length === 0) {
    return { status: 'fail', detail: 'JWKS contains no public signing keys.' };
  }
  for (const rawKey of keys) {
    if (!rawKey || typeof rawKey !== 'object') {
      return { status: 'fail', detail: 'Invalid JWK entry detected.' };
    }
    const key = rawKey as Record<string, unknown>;
    if (hasPrivateJwkMaterial(key)) {
      return { status: 'fail', detail: 'Private RSA key parameters leaked in JWKS.' };
    }
    if (
      key.kty !== 'RSA' ||
      key.alg !== 'RS256' ||
      typeof key.kid !== 'string' ||
      typeof key.n !== 'string' ||
      typeof key.e !== 'string'
    ) {
      return { status: 'warn', detail: 'JWK is missing recommended RS256 public fields.' };
    }
  }
  const firstKid = (keys[0] as { kid?: string }).kid ?? 'unknown';
  return {
    status: 'pass',
    detail: `${keys.length} RSA public key(s) exported (kid: ${firstKid}), no private fields.`,
  };
}

export function summarizeConformanceChecks(
  checks: ConformanceCheckResult[]
): ConformanceReport['summary'] {
  let passed = 0;
  let warnings = 0;
  let failed = 0;
  for (const check of checks) {
    if (check.status === 'pass') passed += 1;
    else if (check.status === 'warn') warnings += 1;
    else failed += 1;
  }
  const overall: ConformanceStatus =
    failed > 0 ? 'fail' : warnings > 0 ? 'warn' : 'pass';
  return {
    passed,
    warnings,
    failed,
    total: checks.length,
    overall,
  };
}
