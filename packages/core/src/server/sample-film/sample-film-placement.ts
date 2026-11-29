import type { SampleFilmInstallationReport } from '../../client/index.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import { ProjectDataError } from '../project-data-error.js';
import { SAMPLE_FILM_PROJECT_NAME } from './sample-film-release.js';
import type { PlacedSampleFilm } from './sample-film-source.js';

/**
 * Whether the account's Project Library lists the sample film. Renku Cloud
 * keeps its library apart from any folder, so the library is asked; a Project
 * of the sample's name is the sample, as a folder of that name is on a
 * person's computer.
 */
export async function isPlacedSampleFilmInLibrary(input: RenkuConfigPathOptions): Promise<boolean> {
  const library = await currentCoreHost().projects.listProjects(input);
  return library.projects.some((project) => project.projectName === SAMPLE_FILM_PROJECT_NAME);
}

/**
 * The installation report of a sample film Renku Cloud placed, or found in
 * the library: its title and folder as the library shows them. Renku Cloud
 * brought the placed database to its own schema while placing it.
 */
export async function reportPlacedSampleFilm(
  input: RenkuConfigPathOptions,
  placed: PlacedSampleFilm
): Promise<SampleFilmInstallationReport> {
  const library = await currentCoreHost().projects.listProjects(input);
  const sample = library.projects.find((project) => project.projectName === SAMPLE_FILM_PROJECT_NAME);
  if (!sample) {
    throw new ProjectDataError(
      'SAMPLE_FILM_PLACEMENT_FAILED',
      'Renku Cloud placed the sample film, but the Project Library does not list it.',
      { suggestion: 'Open the sample film again in a moment.' }
    );
  }
  return {
    outcome: placed.outcome,
    projectName: SAMPLE_FILM_PROJECT_NAME,
    projectPath: sample.folderPath,
    title: sample.title,
    version: placed.version,
    warnings: [],
  };
}
