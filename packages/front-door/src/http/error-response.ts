import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';

/** Serializes a front door failure the same way Studio and the CLI report structured errors. */
export function errorResponse(status: number, error: StructuredError, headers: HeadersInit = {}): Response {
  return Response.json(
    { error: { code: error.code, message: error.message, issues: error.issues, suggestion: error.suggestion } },
    { status, headers }
  );
}

/**
 * Structured errors thrown inside a Durable Object arrive through RPC as plain
 * errors that keep their code and suggestion; this restores them.
 */
export function asStructuredError(error: unknown): StructuredError | null {
  if (isStructuredError(error)) {
    return error;
  }
  const remote = error as { code?: unknown; message?: unknown; suggestion?: unknown };
  if (typeof remote?.code === 'string' && remote.code.startsWith('FRONT_DOOR_') && typeof remote.message === 'string') {
    return new StructuredError({ code: remote.code, message: remote.message, suggestion: typeof remote.suggestion === 'string' ? remote.suggestion : undefined });
  }
  return null;
}
