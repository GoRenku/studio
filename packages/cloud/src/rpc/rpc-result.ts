import { isStructuredError, StructuredError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';

/** A structured error as it crosses a Durable Object RPC call. */
export interface SerializedStructuredError {
  code: string;
  message: string;
  issues: DiagnosticIssue[];
  suggestion?: string;
}

/**
 * What every RPC method of the cloud objects answers. Workers RPC keeps only
 * a thrown error's message, so a structured error travels as a value.
 */
export type RpcResult<T> = { ok: true; value: T } | { ok: false; error: SerializedStructuredError };

/**
 * Runs an RPC method's work in the called object. A structured error becomes
 * the failed result; any other error is thrown as it is, because it is a
 * defect rather than an answer.
 */
export async function answerRpc<T>(work: () => T | Promise<T>): Promise<RpcResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (!isStructuredError(error)) throw error;
    return {
      ok: false,
      error: { code: error.code, message: error.message, issues: error.issues, ...(error.suggestion === undefined ? {} : { suggestion: error.suggestion }) },
    };
  }
}

/** The value of an RPC call, or its structured error thrown again on the calling side. */
export async function unwrapRpc<T>(call: Promise<RpcResult<T>>): Promise<T> {
  const result = await call;
  if (result.ok) return result.value;
  throw new StructuredError(result.error);
}
