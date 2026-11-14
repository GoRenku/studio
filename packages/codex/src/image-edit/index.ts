import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';
import type { PanelMediaDelivery } from '../panel-sessions/media-delivery.js';
import type { PanelPages } from '../panel-sessions/panel-pages.js';
import { registerPanelAppResource } from '../panel-sessions/panel-resources.js';
import { imageEditResourceResult } from './diagnostics.js';
import { IMAGE_EDIT_URI, registerImageEditOpening } from './opening.js';
import { registerImageEditSessionResources } from './resources.js';
import { ImageEditState } from './session-state.js';
import { registerImageEditTargetChoiceTools } from './target-chooser/choice.js';
import { ImageEditTargetChooserState } from './target-chooser/chooser-state.js';
import { IMAGE_EDIT_TARGET_CHOOSER_URI, registerImageEditTargetChooserOpening } from './target-chooser/open.js';
import { registerImageEditTargetChooserResources } from './target-chooser/resources.js';
import { registerImageEditTools } from './tools.js';
import type { PanelStateStorage } from '../panel-sessions/panel-state-storage.js';

export interface ImageEditOptions {
  pages: PanelPages;
  panelState: PanelStateStorage;
  mediaDelivery: PanelMediaDelivery;
  providerCatalog: ProviderCatalog;
  homeDir?: string;
}

export function registerImageEdit(server: McpServer, options: ImageEditOptions): void {
  const sessions = new ImageEditState(options.panelState);
  const choosers = new ImageEditTargetChooserState(options.panelState);
  registerPanelAppResource(server, { uri: IMAGE_EDIT_URI, title: 'Image edit', page: 'image-edit', pages: options.pages, displayMode: 'fullscreen', resourceDomains: options.mediaDelivery.resourceDomains }, imageEditResourceResult);
  registerPanelAppResource(server, { uri: IMAGE_EDIT_TARGET_CHOOSER_URI, title: 'Choose an image to edit', page: 'image-edit-target-chooser', pages: options.pages, displayMode: 'inline', resourceDomains: options.mediaDelivery.resourceDomains }, imageEditResourceResult);
  registerImageEditOpening(server, sessions, options.providerCatalog, options.homeDir);
  registerImageEditTools(server, sessions, options.providerCatalog, options.homeDir);
  registerImageEditSessionResources(server, sessions, options.mediaDelivery, options.homeDir);
  registerImageEditTargetChooserOpening(server, choosers, options.homeDir);
  registerImageEditTargetChoiceTools(server, choosers);
  registerImageEditTargetChooserResources(server, choosers, options.mediaDelivery, options.homeDir);
}
