import type { StructuredError } from '@gorenku/studio-diagnostics';

/** Serializes a front door failure the same way Studio and the CLI report structured errors. */
export function errorResponse(status: number, error: StructuredError, headers: HeadersInit = {}): Response {
  return Response.json(
    { error: { code: error.code, message: error.message, issues: error.issues, suggestion: error.suggestion } },
    { status, headers }
  );
}
