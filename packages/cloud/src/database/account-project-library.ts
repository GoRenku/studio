import type { DeletedLibraryProject, ProjectLibrary } from '@gorenku/studio-core/server';

/**
 * The account's Project Library as its AccountObject keeps it: a registry of
 * the account's Projects, each with the summary the library shows, so the
 * library is listed without opening every Project. The AccountObject's
 * registry implements it; a ProjectObject reaches it through a Durable Object
 * stub.
 */
export interface AccountProjectLibrary {
  listProjects(): Promise<ProjectLibrary>;
  /** Deletes the Project, its database and its files. */
  deleteProject(projectName: string): Promise<DeletedLibraryProject>;
}
