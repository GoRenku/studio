import type { CloudStorageClient } from '@gorenku/studio-core/server/cloud-saves';
import { isStructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectFolderLayout } from '../../project-folders/folder-layout.js';
import type { SavedViewPin } from '../../project-folders/saved-view-pin.js';
import { restoreSavedProject } from '../../saver/restore.js';
import type { Saver } from '../../saver/saver.js';
import type { ControlRoute } from '../control-process.js';
import { isLoopbackRequest, writeJson, writeJsonError } from '../http-listener.js';

/** Where Renku in the container asks for the sample film; Core reads it from RENKU_SAMPLE_FILM_PLACEMENT_URL. */
export const SAMPLE_FILM_PLACEMENT_PATH = '/sample-film';

export interface SampleFilmPlacementDependencies {
  storage: CloudStorageClient;
  saver: Saver;
  layout: ProjectFolderLayout;
  /** The saves this wake shows; null until the sandbox has read them at start. */
  wake: { pin: SavedViewPin | null };
}

/**
 * POST /sample-film: the sample film this wake shows from the sample library
 * becomes the account's project. Storage copies it into the account; the
 * sandbox writes only its database, and the Saver continues from its file
 * list. Only processes inside the container may ask.
 */
export function sampleFilmPlacementRoute(deps: SampleFilmPlacementDependencies): ControlRoute {
  return async (request, response) => {
    if (!isLoopbackRequest(request)) {
      writeJsonError(response, 403, 'SANDBOX_CONTROL_LOOPBACK_ONLY', `${SAMPLE_FILM_PLACEMENT_PATH} is answered only inside the sandbox.`);
      return;
    }
    if (!deps.wake.pin) {
      writeJsonError(response, 503, 'SANDBOX_NOT_READY', 'The sandbox is still starting.');
      return;
    }
    const shown = deps.wake.pin.projects.find((project) => project.source === 'sample-library');
    if (!shown) {
      writeJsonError(response, 409, 'SANDBOX_SAMPLE_FILM_NOT_SHOWN', 'This wake of Renku Cloud does not show the sample film: none was published when it started, or the account already has a project in its folder.');
      return;
    }
    try {
      const placed = await deps.storage.placeSampleFilm({ projectId: shown.projectId, saveId: shown.saveId });
      deps.saver.adoptProject(placed.projectFolder, await restoreSavedProject(deps.storage, deps.layout.storageRoot, placed));
      writeJson(response, 200, { projectFolder: placed.projectFolder });
    } catch (error) {
      if (!isStructuredError(error)) {
        throw error;
      }
      writeJsonError(response, error.code === 'FRONT_DOOR_SAMPLE_FILM_EXISTS' ? 409 : 502, error.code, error.message);
    }
  };
}
