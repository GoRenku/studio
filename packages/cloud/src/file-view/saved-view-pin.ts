import { SAMPLE_LIBRARY_SCOPE, readPublishedSampleFilm } from '../sample-library/sample-library.js';
import { readAccountProjects } from '../storage/account-files.js';
import type { AccountScope } from '../storage/bucket-layout.js';

/**
 * The saves the sandbox's saved view shows for one whole wake. Fixed when the
 * sandbox starts and handed both to the container and to the file view, so
 * the folder never changes under the sandbox's change layer.
 */
export interface SavedViewPin {
  /** Temporary files stored after this time are left out of the view. */
  pinnedAt: number;
  projects: PinnedProject[];
}

export interface PinnedProject {
  projectFolder: string;
  projectId: string;
  saveId: string;
  /** `account`: the person's own save. `sample-library`: the sample film, shown before it is placed in the account. */
  source: 'account' | 'sample-library';
}

/** What the file view is registered with for one sandbox. */
export interface FileViewProps extends AccountScope {
  pin: SavedViewPin;
}

/**
 * Each of the account's projects at its latest save, plus the published sample
 * film when the account has no project in the sample's folder yet: opening the
 * sample then only places it in the account, and its files are already in view.
 */
export async function pinSavedView(env: Env, scope: AccountScope, now = Date.now()): Promise<SavedViewPin> {
  const projects: PinnedProject[] = [];
  for (const { latest } of await readAccountProjects(env, scope)) {
    if (latest) {
      projects.push({ projectFolder: latest.projectFolder, projectId: latest.projectId, saveId: latest.saveId, source: 'account' });
    }
  }
  const sample = await readPublishedSampleFilm(env);
  if (sample && !projects.some((project) => project.projectFolder === sample.projectFolder)) {
    projects.push({ projectFolder: sample.projectFolder, projectId: sample.projectId, saveId: sample.saveId, source: 'sample-library' });
  }
  return { pinnedAt: now, projects };
}

/** The storage scope a pinned project's files are read from. */
export function pinnedProjectScope(project: PinnedProject, account: AccountScope): AccountScope {
  return project.source === 'sample-library' ? SAMPLE_LIBRARY_SCOPE : account;
}
