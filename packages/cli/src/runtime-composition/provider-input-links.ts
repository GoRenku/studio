import {
  createProviderInputLinkClient,
  readRenkuEdition,
  type ProviderInputLinkIssuer,
} from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';

/**
 * The provider-input link issuer of this runtime's edition. In Renku Cloud
 * the sandbox issues links through `RENKU_PROVIDER_INPUT_LINKS_URL`, which it
 * sets for every process. On a person's own computer there is none: Renku's
 * own generation uploads files to the provider itself.
 */
export function createProviderInputLinkIssuer(
  url: string | undefined = process.env.RENKU_PROVIDER_INPUT_LINKS_URL,
): ProviderInputLinkIssuer | null {
  if (readRenkuEdition() !== 'cloud') {
    return null;
  }
  if (!url) {
    throw new StructuredError({
      code: 'CLI_PROVIDER_INPUT_LINKS_URL_MISSING',
      message: 'Renku Cloud has no provider-input link service: RENKU_PROVIDER_INPUT_LINKS_URL is not set.',
      suggestion: 'The Renku Cloud sandbox sets RENKU_PROVIDER_INPUT_LINKS_URL for every process it starts; start renku from the sandbox.',
    });
  }
  return createProviderInputLinkClient(url);
}
