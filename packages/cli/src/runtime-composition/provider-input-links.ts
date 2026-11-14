import { currentRenkuEdition, type ProviderInputLinkIssuer } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';

/**
 * The provider-input link issuer of this run's edition. In Renku Cloud the
 * object that runs the command passes its issuer with the run. On a person's
 * own computer there is none: Renku's own generation uploads files to the
 * provider itself.
 */
export function resolveProviderInputLinkIssuer(issuer: ProviderInputLinkIssuer | undefined): ProviderInputLinkIssuer | null {
  if (currentRenkuEdition() !== 'cloud') {
    return null;
  }
  if (!issuer) {
    throw new StructuredError({
      code: 'CLI_PROVIDER_INPUT_LINKS_MISSING',
      message: 'This Renku Cloud run has no provider-input link issuer.',
      suggestion: 'Renku Cloud passes its provider-input link issuer to every command it runs; run the command through renku_command.',
    });
  }
  return issuer;
}
