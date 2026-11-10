import { DurableObject } from 'cloudflare:workers';
import { StructuredError } from '@gorenku/studio-diagnostics';

/** Container ports, fixed by packages/sandbox. */
export const SANDBOX_PORTS = { studio: 5173, mcp: 5180, control: 5190 } as const;
export type SandboxPortName = keyof typeof SANDBOX_PORTS;

const READY_TIMEOUT_MS = 120_000;
const READY_POLL_MS = 250;

/**
 * One per account: starts that account's container on demand, waits until it
 * reports ready, and forwards requests to one of its ports.
 */
export class RenkuSandbox extends DurableObject<Env> {
  private starting: Promise<void> | undefined;

  async forward(port: SandboxPortName, request: Request): Promise<Response> {
    await this.ensureReady();
    return await this.ctx.container!.getTcpPort(SANDBOX_PORTS[port]).fetch(request);
  }

  private async ensureReady(): Promise<void> {
    if (this.ctx.container!.running && !this.starting) {
      return;
    }
    this.starting ??= this.startAndWait().finally(() => {
      this.starting = undefined;
    });
    await this.starting;
  }

  private async startAndWait(): Promise<void> {
    const container = this.ctx.container!;
    if (!container.running) {
      container.start({ enableInternet: false });
      void container.monitor().catch((error: unknown) => {
        console.error('Renku sandbox container exited with an error', error);
      });
    }
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (await this.reportsReady()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS));
    }
    throw new StructuredError({
      code: 'FRONT_DOOR_SANDBOX_START_TIMEOUT',
      message: `The Renku sandbox did not report ready within ${READY_TIMEOUT_MS / 1000} seconds.`,
      suggestion: 'Reload the page to try again.',
    });
  }

  private async reportsReady(): Promise<boolean> {
    try {
      const response = await this.ctx.container!.getTcpPort(SANDBOX_PORTS.control).fetch('http://sandbox/ready');
      return response.ok;
    } catch {
      // The container's ports refuse connections until its servers listen.
      return false;
    }
  }
}
