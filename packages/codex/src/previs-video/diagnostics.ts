import { StructuredError } from '@gorenku/studio-diagnostics';
import type { CallToolResult, ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import { panelResourceResult, panelToolResult } from '../panel-sessions/panel-results.js';

export type PrevisVideoErrorCode =
  | 'CODEX_PREVIS_VIDEO_INVALID'
  | 'CODEX_PREVIS_VIDEO_NOT_FOUND'
  | 'CODEX_PREVIS_VIDEO_UNSUPPORTED';

export function previsVideoError(code: PrevisVideoErrorCode, message: string, suggestion?: string): StructuredError {
  return new StructuredError({ code, message, suggestion });
}

export function previsVideoToolResult(operation: () => Promise<CallToolResult>): Promise<CallToolResult> {
  return panelToolResult(operation, runtimeFailure);
}

export function previsVideoResourceResult(operation: () => Promise<ReadResourceResult>): Promise<ReadResourceResult> {
  return panelResourceResult(operation, runtimeFailure);
}

function runtimeFailure(): StructuredError {
  return previsVideoError('CODEX_PREVIS_VIDEO_INVALID', 'The local previs video chooser runtime failed.', 'Check the local runtime diagnostics.');
}
