import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PanelMediaDelivery } from '../../panel-sessions/media-delivery.js';
import { readPanelMedia } from '../../panel-sessions/media-registry.js';
import { previsVideoError, previsVideoResourceResult } from '../diagnostics.js';
import { PREVIS_VIDEO_MEDIA_SCHEME, type PrevisVideoChooserState } from './chooser-state.js';

export function registerPrevisVideoChooserResources(server: McpServer, state: PrevisVideoChooserState, delivery: PanelMediaDelivery, homeDir?: string): void {
  server.registerResource('Previs video chooser', new ResourceTemplate(`${PREVIS_VIDEO_MEDIA_SCHEME}://{chooserId}`, { list: undefined }), { mimeType: 'application/json' }, (uri, variables) => previsVideoResourceResult(async () => ({
    contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(state.chooser(String(variables.chooserId))) }],
  })));
  server.registerResource('Previs video chooser media', new ResourceTemplate(`${PREVIS_VIDEO_MEDIA_SCHEME}://{chooserId}/media/{mediaId}`, { list: undefined }), {}, (uri) => previsVideoResourceResult(() => readPanelMedia({
    uri: uri.href,
    scheme: PREVIS_VIDEO_MEDIA_SCHEME,
    source: (chooserId) => {
      const record = state.record(chooserId);
      return { projectRef: record.projectRef, media: record.media };
    },
    notFound: () => previsVideoError('CODEX_PREVIS_VIDEO_NOT_FOUND', 'This previs video is not available.'),
    delivery,
    homeDir,
  })));
}
