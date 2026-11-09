import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import type { PrevisVideoConsumeResult } from '../contracts.js';
import { previsVideoToolResult } from '../diagnostics.js';
import { previsVideoConsumeSchema, previsVideoRespondSchema } from '../schemas.js';
import { findPrevisVideoCandidate, type PrevisVideoChooserState } from './chooser-state.js';

export function registerPrevisVideoChoiceTools(server: McpServer, state: PrevisVideoChooserState): void {
  registerAppTool(server, 'previs.video.respond', {
    title: 'Record the chosen previs video', inputSchema: previsVideoRespondSchema,
    _meta: { ui: { visibility: ['app'] } },
    annotations: { openWorldHint: false, destructiveHint: false },
  }, (input) => previsVideoToolResult(async () => ({ content: [], structuredContent: { chooser: state.respond(input.chooserId, input.choice) } })));
  registerAppTool(server, 'previs.video.consume', {
    title: 'Consume the chosen previs video', inputSchema: previsVideoConsumeSchema,
    description: 'Consume the user\'s previs video choice once. chosen returns the exact Previs revision and coverage video (null for the cut) with its name to say back; canceled means stop quietly; alreadyConsumed means do nothing.',
    _meta: { ui: { visibility: ['model'] } },
    annotations: { openWorldHint: false, destructiveHint: false },
  }, (input) => previsVideoToolResult(async () => ({ content: [], structuredContent: { ...consumePrevisVideoChoice(state, input.chooserId) } })));
}

export function consumePrevisVideoChoice(state: PrevisVideoChooserState, chooserId: string): PrevisVideoConsumeResult {
  const choice = state.consume(chooserId);
  if (!choice) return { status: 'alreadyConsumed', chooserId };
  if (choice.status === 'canceled') return { status: 'canceled', chooserId };
  const record = state.record(chooserId);
  const candidate = findPrevisVideoCandidate(record.candidates, choice)!;
  return {
    status: 'chosen',
    chooserId,
    project: record.projectRef.name,
    shotPlanId: record.shotPlanId,
    previsRevisionId: candidate.previsRevisionId,
    coverageVideoId: candidate.coverageVideoId,
    name: candidate.name,
  };
}
