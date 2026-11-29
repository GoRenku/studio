import type { ProjectSummary } from '../../client/index.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { readProjectFromSession } from './full-project.js';

/** What the Project Library shows of one open Project. */
export function readProjectLibrarySummary(input: { session: DatabaseSession; projectFolder: string }): ProjectSummary {
  const project = readProjectFromSession(input);
  return {
    projectName: project.projectName,
    title: project.title,
    folderPath: input.projectFolder,
    coverImage: project.coverImage,
    logline: project.logline,
    counts: project.counts,
    validationError: null,
  };
}
