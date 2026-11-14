import { CONTROL_PORT } from './control-process.js';
import { PROVIDER_INPUT_LINKS_PATH } from './control-routes/provider-input-links.js';
import { SAMPLE_FILM_PLACEMENT_PATH } from './control-routes/sample-film-placement.js';

/**
 * The environment of the cloud edition. Studio and the MCP server run in this
 * process, and every renku command, ffmpeg or tar run it starts inherits it,
 * so it is set once here, before anything starts.
 */
export function applyCloudEnvironment(publicOrigin: string): void {
  Object.assign(process.env, {
    RENKU_EDITION: 'cloud',
    RENKU_PUBLIC_ORIGIN: publicOrigin,
    RENKU_PROVIDER_INPUT_LINKS_URL: `http://127.0.0.1:${CONTROL_PORT}${PROVIDER_INPUT_LINKS_PATH}`,
    RENKU_SAMPLE_FILM_PLACEMENT_URL: `http://127.0.0.1:${CONTROL_PORT}${SAMPLE_FILM_PLACEMENT_PATH}`,
  });
}
