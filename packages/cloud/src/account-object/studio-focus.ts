import { createStudioCoordinationService, runWithCoreHost, type CoreHost } from '@gorenku/studio-core/server';

/**
 * The name of the Project that Studio's current focus describes, which Core
 * reads from the Studio tabs' presence without opening the Project; null
 * when no live Studio tab shows a Project in Movie Studio.
 */
export async function readFocusedProjectName(coreHost: CoreHost): Promise<string | null> {
  return await runWithCoreHost(coreHost, async () => (await createStudioCoordinationService().readStudioFocusedProject())?.name ?? null);
}
