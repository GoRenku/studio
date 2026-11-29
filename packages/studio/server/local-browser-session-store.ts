import {
  isLiveStudioBrowserSession,
  writeLocalStudioBrowserSessions,
  type RenkuConfigPathOptions,
  type StudioBrowserSession,
  type StudioProjectRef,
} from '@gorenku/studio-core/server';

/** A tab that closed this long ago is forgotten. */
const CLOSED_SESSION_KEPT_MS = 24 * 60 * 60_000;

/**
 * The tabs connected to this local Studio server, kept in memory and written
 * whole to the presence file that `renku studio current` reads from another
 * process. Writes wait until the server knows its runtime descriptor, which
 * names the server instance the file belongs to, and run one at a time.
 */
export class LocalStudioBrowserSessionStore {
  readonly #sessions = new Map<string, StudioBrowserSession>();
  #serverInstanceId: string | null = null;
  #writing: Promise<void> = Promise.resolve();

  readonly #options: RenkuConfigPathOptions;

  constructor(options: RenkuConfigPathOptions) {
    this.#options = options;
  }

  read(browserSessionId: string): StudioBrowserSession | null {
    return this.#sessions.get(browserSessionId) ?? null;
  }

  /** The Projects live tabs show, each once. */
  shownProjects(now = new Date()): StudioProjectRef[] {
    const projects = new Map<string, StudioProjectRef>();
    for (const session of this.#sessions.values()) {
      if (session.projectRef && isLiveStudioBrowserSession(session, now)) {
        projects.set(session.projectRef.id, session.projectRef);
      }
    }
    return [...projects.values()];
  }

  async save(session: StudioBrowserSession): Promise<void> {
    this.#sessions.set(session.browserSessionId, session);
    await this.#write();
  }

  /** The server claimed its runtime descriptor: from now on the file belongs to this instance. */
  async attachServer(serverInstanceId: string): Promise<void> {
    this.#serverInstanceId = serverInstanceId;
    await this.#write();
  }

  #write(): Promise<void> {
    this.#writing = this.#writing.catch(() => undefined).then(async () => {
      if (this.#serverInstanceId === null) {
        return;
      }
      const now = Date.now();
      for (const [id, session] of this.#sessions) {
        if (session.closedAt !== null && now - Date.parse(session.closedAt) > CLOSED_SESSION_KEPT_MS) {
          this.#sessions.delete(id);
        }
      }
      await writeLocalStudioBrowserSessions(
        { serverInstanceId: this.#serverInstanceId, updatedAt: new Date(now).toISOString(), sessions: [...this.#sessions.values()] },
        this.#options
      );
    });
    return this.#writing;
  }
}
