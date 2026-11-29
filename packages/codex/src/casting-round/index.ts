import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ProviderAvailabilityReader } from '@gorenku/studio-core/server';
import type { PanelMediaDelivery } from '../panel-sessions/media-delivery.js';
import type { GenerationCostEstimator } from '../generation-review-estimate.js';
import type { PanelPages } from '../panel-sessions/panel-pages.js';
import { registerPanelAppResource } from '../panel-sessions/panel-resources.js';
import { castingRoundResourceResult } from './diagnostics.js';
import { CASTING_ROUND_URI, registerCastingRoundOpening } from './opening.js';
import { registerCastingRoundResources } from './resources.js';
import { CastingRoundState } from './session-state.js';
import { registerCastingRoundTools } from './tools.js';
import type { PanelStateStorage } from '../panel-sessions/panel-state-storage.js';

export interface CastingRoundOptions {
  pages: PanelPages;
  costEstimator: GenerationCostEstimator;
  providerAvailability: ProviderAvailabilityReader;
  panelState: PanelStateStorage;
  mediaDelivery: PanelMediaDelivery;
  homeDir?: string;
}

export function registerCastingRound(server: McpServer, options: CastingRoundOptions): void {
  const state = new CastingRoundState(options.panelState);
  registerPanelAppResource(server, { uri: CASTING_ROUND_URI, title: 'Casting round', page: 'casting-round', pages: options.pages, displayMode: 'fullscreen', resourceDomains: options.mediaDelivery.resourceDomains }, castingRoundResourceResult);
  registerCastingRoundOpening(server, state, { estimator: options.costEstimator, providerAvailability: options.providerAvailability }, options.homeDir);
  registerCastingRoundTools(server, state, options.homeDir);
  registerCastingRoundResources(server, state, options.mediaDelivery, options.homeDir);
}
