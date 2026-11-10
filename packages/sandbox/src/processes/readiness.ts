import { isStructuredError } from '@gorenku/studio-diagnostics';

export type SandboxState = { state: 'restoring' } | { state: 'ready' } | { state: 'failed'; error: { code: string; message: string; suggestion?: string } };

/** Whether the sandbox has finished restoring and started its servers, as the Durable Object sees it. */
export class Readiness {
  private current: SandboxState = { state: 'restoring' };

  read(): SandboxState {
    return this.current;
  }

  ready(): void {
    this.current = { state: 'ready' };
  }

  fail(error: unknown): void {
    this.current = {
      state: 'failed',
      error: isStructuredError(error)
        ? { code: error.code, message: error.message, suggestion: error.suggestion }
        : { code: 'SANDBOX_START_FAILED', message: error instanceof Error ? error.message : String(error) },
    };
  }
}
