import { linkDefaultModelListIfUnlinked, recordRenkuConfig, runWithCoreHost, type CoreHost } from '@gorenku/studio-core/server';
import { cloudStorageRoot } from '../database/cloud-project-locations.js';

/** The media-producer Skill's Default Model List, from the Skills bundled into the Worker. */
export const BUNDLED_DEFAULT_MODEL_LIST = 'skill:media-producer/references/default-models.json';

/**
 * Sets the account up when its AccountObject starts, as the container did at
 * start: the account's Renku config, whose storage root only names the
 * account's Project Library (each Project lives in its own ProjectObject),
 * and the bundled Default Model List. What is set up already stays as it is,
 * so a list the person's agent linked survives restarts.
 */
export async function setUpAccount(input: { accountId: string; coreHost: CoreHost }): Promise<void> {
  await runWithCoreHost(input.coreHost, async () => {
    await recordRenkuConfig(cloudStorageRoot(input.accountId));
    await linkDefaultModelListIfUnlinked({ file: BUNDLED_DEFAULT_MODEL_LIST });
  });
}
