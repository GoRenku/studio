import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';

export function sandboxError(code: string, message: string, suggestion?: string): StructuredError {
  return new StructuredError({ code, message, suggestion });
}

export function toolResult(structured: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(structured) }], structuredContent: structured };
}

/** A failure as the agent reads it: a stable code, the message and, when there are any, the suggestion and issues. */
export function toolFailure(error: unknown): Record<string, unknown> {
  return isStructuredError(error)
    ? { code: error.code, message: error.message, ...(error.suggestion ? { suggestion: error.suggestion } : {}), ...(error.issues.length > 0 ? { issues: error.issues } : {}) }
    : { code: 'SANDBOX_TOOL_FAILED', message: error instanceof Error ? error.message : String(error) };
}

/** Runs a tool body and reports any failure as a structured tool error the agent can act on. */
export async function guardedTool(operation: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await operation();
  } catch (error) {
    const failure = toolFailure(error);
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: failure }) }], structuredContent: { error: failure } };
  }
}
