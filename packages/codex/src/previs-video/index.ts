import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerPanelAppResource } from '../panel-sessions/panel-resources.js';
import { registerPrevisVideoChoiceTools } from './chooser/choice.js';
import { PrevisVideoChooserState } from './chooser/chooser-state.js';
import { PREVIS_VIDEO_CHOOSER_URI, registerPrevisVideoChooserOpening } from './chooser/open.js';
import { registerPrevisVideoChooserResources } from './chooser/resources.js';
import { previsVideoResourceResult } from './diagnostics.js';

export interface PrevisVideoOptions {
  chooserHtml: string;
  homeDir?: string;
}

export function registerPrevisVideo(server: McpServer, options: PrevisVideoOptions): void {
  const choosers = new PrevisVideoChooserState();
  registerPanelAppResource(server, { uri: PREVIS_VIDEO_CHOOSER_URI, title: 'Choose a previs video', file: options.chooserHtml, displayMode: 'inline' }, previsVideoResourceResult);
  registerPrevisVideoChooserOpening(server, choosers, options.homeDir);
  registerPrevisVideoChoiceTools(server, choosers);
  registerPrevisVideoChooserResources(server, choosers, options.homeDir);
  const previousClose = server.server.onclose;
  server.server.onclose = () => {
    previousClose?.();
    choosers.expire();
  };
}
