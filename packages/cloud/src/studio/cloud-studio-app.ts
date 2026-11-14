import { createStudioServerApp, type StudioServerApp } from '@gorenku/studio/server-app';
import type { StudioRuntimeToken } from '@gorenku/studio/server-runtime-token';
import { createProviderComposition } from '@gorenku/studio-cli/provider-composition';

/**
 * Studio's server routes as the cloud objects run them: the cloud edition,
 * the account's Studio API token, and the providers the cloud reaches
 * through the person's AI app.
 */
export function createCloudStudioApp(token: StudioRuntimeToken): StudioServerApp {
  return createStudioServerApp({ token, edition: 'cloud', ...createProviderComposition({ edition: 'cloud' }) });
}
