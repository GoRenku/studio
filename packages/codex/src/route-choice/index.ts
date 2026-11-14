import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ProviderAvailabilityReader } from '@gorenku/studio-core/server';
import type { PanelMediaDelivery } from '../panel-sessions/media-delivery.js';
import type { PanelPages } from '../panel-sessions/panel-pages.js';
import { registerPanelAppResource } from '../panel-sessions/panel-resources.js';
import { RouteChooserState } from './choice-state.js';
import { routeChoiceResourceResult } from './diagnostics.js';
import { ROUTE_CHOOSER_URI, registerRouteChooserOpening } from './opening.js';
import { registerRouteChooserResources } from './resources.js';
import { registerRouteChoiceTools } from './tools.js';
import type { PanelStateStorage } from '../panel-sessions/panel-state-storage.js';

export interface RouteChoiceOptions {
  pages: PanelPages;
  panelState: PanelStateStorage;
  mediaDelivery: PanelMediaDelivery;
  providerAvailability: ProviderAvailabilityReader;
  homeDir?: string;
}

export function registerRouteChoice(server: McpServer, options: RouteChoiceOptions): void {
  const state = new RouteChooserState(options.panelState);
  registerPanelAppResource(server, { uri: ROUTE_CHOOSER_URI, title: 'Choose provider and model', page: 'route-chooser', pages: options.pages, displayMode: 'inline', resourceDomains: options.mediaDelivery.resourceDomains }, routeChoiceResourceResult);
  registerRouteChooserOpening(server, state, options.providerAvailability, options.homeDir);
  registerRouteChoiceTools(server, state, options.homeDir);
  registerRouteChooserResources(server, state);
}
