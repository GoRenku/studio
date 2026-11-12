import path from 'node:path';
import { createProjectFileLink, type DownloadLinkDependencies } from './download-links.js';
import type { ToolProject } from './project-context.js';

/** Characters of answers a batch returns inline; answers past this come back as files. */
export const ANSWERS_INLINE_BUDGET = 100_000;

/** Where saved answers live in a project: one folder per batch run, one file per command. */
export const ANSWERS_FOLDER = 'tmp/answers';

/** A command's answer saved as a file, with a one-hour download link to it. */
export interface CommandAnswer {
  path: string;
  url: string;
  expiresAt: string;
  characters: number;
}

/** The project-relative path of the answer to command `index` of batch run `runId`. */
export function answerPath(runId: string, index: number): string {
  return `${ANSWERS_FOLDER}/${runId}/${index}.txt`;
}

export function answerFile(project: ToolProject, runId: string, index: number): string {
  return path.join(project.projectFolder, ...answerPath(runId, index).split('/'));
}

/** Links a saved answer for download, using the same stored links as renku_download. */
export async function linkCommandAnswer(deps: DownloadLinkDependencies, project: ToolProject, projectId: string, runId: string, index: number, characters: number): Promise<CommandAnswer> {
  const link = await createProjectFileLink(deps, project, projectId, answerPath(runId, index), 'download');
  return { path: link.path, url: link.url, expiresAt: link.expiresAt, characters };
}
