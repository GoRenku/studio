/** Work that must finish before the sandbox may sleep: command runs, saves and project archives. */
export type BusyWork = 'command' | 'save' | 'archive';

export class BusyState {
  private readonly running = new Map<BusyWork, number>();

  /** Marks work as started; call the returned function when it ends. */
  begin(work: BusyWork): () => void {
    this.running.set(work, (this.running.get(work) ?? 0) + 1);
    let ended = false;
    return () => {
      if (!ended) {
        ended = true;
        this.running.set(work, (this.running.get(work) ?? 1) - 1);
      }
    };
  }

  isBusy(): boolean {
    return [...this.running.values()].some((count) => count > 0);
  }

  describe(): Record<BusyWork, number> {
    return { command: this.running.get('command') ?? 0, save: this.running.get('save') ?? 0, archive: this.running.get('archive') ?? 0 };
  }
}
