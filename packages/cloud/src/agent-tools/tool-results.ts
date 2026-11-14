import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { agentFailure } from '../commands/command-failure.js';

export function toolError(code: string, message: string, suggestion?: string): StructuredError {
  return new StructuredError({ code, message, suggestion });
}

export function toolResult(structured: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(structured) }], structuredContent: structured };
}

/** Runs a tool body and reports any failure as a structured tool error the agent can act on. */
export async function guardedTool(operation: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await operation();
  } catch (error) {
    const failure = agentFailure(error);
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: failure }) }], structuredContent: { error: failure } };
  }
}
