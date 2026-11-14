import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { describeRouteChoice, type ProviderAvailabilityReader } from '@gorenku/studio-core/server';
import { assertGenerationReviewCapability } from '../generation-review-capabilities.js';
import type { RouteChooseInput, RouteChooser } from './contracts.js';
import type { RouteChooserState } from './choice-state.js';
import { routeChoiceToolResult } from './diagnostics.js';
import { routeChooseSchema } from './schemas.js';

export const ROUTE_CHOOSER_URI = 'ui://renku/route-chooser';

export function registerRouteChooserOpening(server: McpServer, state: RouteChooserState, providerAvailability: ProviderAvailabilityReader, homeDir?: string): void {
  registerAppTool(server, 'generation.route.choose', {
    title: 'Ask which provider and model to use',
    description: 'Show the Route Chooser inline, preselected from the generation type default, so the user confirms or changes the provider and model for this generation. Pass the Skill\'s default-models.json path; the chooser reads it as it opens. Return immediately and end the turn; the choice arrives as a message.',
    inputSchema: routeChooseSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: ROUTE_CHOOSER_URI, visibility: ['model'] } },
  }, (input) => routeChoiceToolResult(async () => {
    assertGenerationReviewCapability(server);
    const chooser = await openRouteChooser(state, input, providerAvailability, homeDir);
    return {
      content: [{ type: 'text' as const, text: `Route Chooser ${chooser.choiceId} is open. End the turn now and wait. The user's choice arrives as a message; consume it once with generation.route.consume.` }],
      structuredContent: { chooser },
    };
  }));
}

export async function openRouteChooser(state: RouteChooserState, input: RouteChooseInput, providerAvailability: ProviderAvailabilityReader, homeDir?: string): Promise<RouteChooser> {
  const { projectRef, options } = await describeRouteChoice({
    projectName: input.project,
    purpose: input.purpose,
    generationType: input.generationType,
    defaultModelList: input.defaultModelList,
    suggested: input.suggested,
    providerAvailability,
    // Codex panels run on the person's own computer, where Renku does not name the AI app.
    aiApp: null,
    homeDir,
  });
  return state.create({ choiceId: randomUUID(), ...options }, projectRef);
}
