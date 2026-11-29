import { readRequiredJsonInput } from '../command-io.js';
import { appendStudioResourceChangedEvent } from '../studio-resource-event-command.js';
import type { MediaImportCommandInput } from './command.js';
import { resolveProviderCatalog } from '../../runtime-composition/provider-composition.js';

/** `media import --file <mediaImportList>`: every import of the list, checked first and written together. */
export async function importMediaList(input: MediaImportCommandInput) {
  const { runtime } = input;
  const report = await runtime.projectDataService.importMediaList({
    projectName: runtime.projectName,
    homeDir: runtime.homeDir,
    providerCatalog: resolveProviderCatalog(runtime.providerCatalog),
    document: await readRequiredJsonInput(input.flags.file, 'media import'),
  });
  await appendStudioResourceChangedEvent({ runtime, report, command: 'media import' });
  return report;
}
