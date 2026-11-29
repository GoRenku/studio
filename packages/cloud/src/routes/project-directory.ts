/** How long a Worker isolate trusts a Project name → project id lookup. */
export const PROJECT_DIRECTORY_ENTRY_MS = 60_000;

export interface ProjectDirectoryKey {
  accountId: string;
  projectName: string;
}

/**
 * The front door's per-isolate memory of which ProjectObject holds each
 * Project name, so most Studio requests cost one object call. Only found
 * Projects are remembered. An entry outlives a deletion on another isolate
 * for at most its lifetime; the deleted object then answers 421 and the
 * front door forgets the entry and asks again.
 */
export class ProjectDirectory {
  readonly #entries = new Map<string, { projectId: string; until: number }>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  async projectId(key: ProjectDirectoryKey, resolve: () => Promise<string | null>): Promise<string | null> {
    const name = entryName(key);
    const entry = this.#entries.get(name);
    if (entry && entry.until > this.#now()) return entry.projectId;
    const projectId = await resolve();
    if (projectId === null) this.#entries.delete(name);
    else this.#entries.set(name, { projectId, until: this.#now() + PROJECT_DIRECTORY_ENTRY_MS });
    return projectId;
  }

  forget(key: ProjectDirectoryKey): void {
    this.#entries.delete(entryName(key));
  }
}

function entryName(key: ProjectDirectoryKey): string {
  return `${key.accountId}/${key.projectName}`;
}
