import type { ProjectSummary } from '@gorenku/studio-core/server';

/**
 * Keeps the account's library summary of this Project current: after a
 * change, the summary is read again and sent to the AccountObject when it
 * differs from the one sent last. A restarted object sends its first summary
 * once more.
 */
export class LibrarySummaryReporter {
  readonly #read: () => ProjectSummary | null;
  readonly #send: (summary: ProjectSummary) => Promise<void>;
  #lastSent: string | null = null;

  constructor(input: { read: () => ProjectSummary | null; send: (summary: ProjectSummary) => Promise<void> }) {
    this.#read = input.read;
    this.#send = input.send;
  }

  async reportIfChanged(): Promise<void> {
    const summary = this.#read();
    if (!summary) return;
    const text = JSON.stringify(summary);
    if (text === this.#lastSent) return;
    await this.#send(summary);
    this.#lastSent = text;
  }
}
