import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';

/**
 * The account's current authoring Project: an account document, read and
 * written through the host in both editions. Opening a Project as the
 * current one checks its database, in database/lifecycle/current-project.ts.
 */
const CURRENT_PROJECT_DOCUMENT = 'currentProject' as const;

export interface CurrentProject {
  projectName: string;
  projectId: string;
  projectFolder: string;
  databasePath: string;
  schemaGeneration: number;
  updatedAt: string;
}

export interface CurrentProjectReport extends CurrentProject {
  status: 'set' | 'unchanged' | 'closed';
}

export async function readCurrentProject(
  input: RenkuConfigPathOptions = {}
): Promise<CurrentProjectReport | null> {
  const currentProject = await readCurrentProjectDescriptor(input);
  if (!currentProject) {
    return null;
  }
  return { ...currentProject, status: 'unchanged' };
}

export async function closeCurrentProject(
  input: RenkuConfigPathOptions = {}
): Promise<CurrentProjectReport | null> {
  const currentProject = await readCurrentProjectDescriptor(input);
  if (!currentProject) {
    return null;
  }
  await currentCoreHost().account(input).removeDocument(CURRENT_PROJECT_DOCUMENT);
  return { ...currentProject, status: 'closed' };
}

export async function readCurrentProjectDescriptor(
  input: RenkuConfigPathOptions = {}
): Promise<CurrentProject | null> {
  const contents = await currentCoreHost().account(input).readDocument(CURRENT_PROJECT_DOCUMENT);
  if (contents === null) {
    return null;
  }
  const parsed = JSON.parse(contents) as CurrentProject;
  if (!parsed.projectName || !parsed.projectFolder || !parsed.databasePath) {
    return null;
  }
  return parsed;
}

export async function writeCurrentProjectDescriptor(
  input: RenkuConfigPathOptions,
  descriptor: CurrentProject
): Promise<void> {
  await currentCoreHost().account(input).writeDocument(CURRENT_PROJECT_DOCUMENT, `${JSON.stringify(descriptor, null, 2)}\n`);
}
