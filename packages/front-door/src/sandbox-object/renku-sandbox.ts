import { DurableObject } from 'cloudflare:workers';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { FILE_VIEW_API_HOST } from '../file-view/file-view-api.js';
import { pinSavedView, type SavedViewPin } from '../file-view/saved-view-pin.js';
import { LINKS_API_HOST } from '../links/links-api.js';
import { STORAGE_API_HOST } from '../storage/storage-api.js';
import { ActivityLog, IDLE_BEFORE_SLEEP_MS, isBackgroundResponse } from './activity.js';
import { containerRequest } from './container-request.js';
import { DAILY_AWAKE_HOURS_PER_ACCOUNT, DailyAwakeTime, StoredBytesCounter, cloudPausedError, dailyHoursReachedError, isCloudPaused } from './spend-limits.js';

/** Container ports, fixed by packages/sandbox. */
export const SANDBOX_PORTS = { studio: 5173, mcp: 5180, control: 5190 } as const;
export type SandboxPortName = keyof typeof SANDBOX_PORTS;

export type SandboxPhase = 'asleep' | 'starting' | 'ready' | 'failed';
/** Agents and page loads wake the sandbox; background browser requests never do. */
export type ForwardPolicy = 'wake' | 'only-if-awake';

export interface SandboxProblem {
  code: string;
  message: string;
  suggestion?: string;
}

export interface WakeReport {
  phase: SandboxPhase;
  problem?: SandboxProblem;
}

export interface CloudStatus {
  phase: SandboxPhase;
  lastSavedAt: string | null;
  saveFailing: SandboxProblem | null;
  awakeHoursToday: number;
  dailyAwakeHours: number;
  paused: boolean;
  problem: SandboxProblem | null;
}

interface SaverReport {
  lastSavedAt: string | null;
  failing: SandboxProblem | null;
}

const START_TIMEOUT_MS = 120_000;
const RESTORE_TIMEOUT_MS = 30 * 60_000;
const READY_POLL_MS = 500;
const TICK_MS = 60_000;
const FINAL_SAVE_TIMEOUT_MS = 10 * 60_000;
const CONTROL_STATUS_TIMEOUT_MS = 5_000;
const LAST_SAVER_REPORT = 'lastSaverReport';
const SAVED_VIEW_PIN = 'savedViewPin';

/**
 * One per account: starts that account's container on demand, waits until it
 * has restored, forwards requests to its ports, and puts it to sleep after a
 * final save once it is idle or over its daily hours.
 */
export class RenkuSandbox extends DurableObject<Env> {
  private starting: Promise<void> | undefined;
  private ready = false;
  private failure: StructuredError | undefined;
  private readonly storedBytes = new StoredBytesCounter(this.ctx.storage);
  private readonly activity = new ActivityLog(this.ctx.storage);
  private readonly awake = new DailyAwakeTime(this.ctx.storage);

  async forward(port: SandboxPortName, request: Request, policy: ForwardPolicy): Promise<Response> {
    if (policy === 'only-if-awake' && !this.ctx.container!.running) {
      return asleepResponse();
    }
    await this.ensureReady();
    let response: Response;
    try {
      response = await this.ctx.container!.getTcpPort(SANDBOX_PORTS[port]).fetch(containerRequest(request));
    } catch (error) {
      // The container stopped while this request was on its way.
      if (!this.ctx.container!.running) {
        return asleepResponse();
      }
      throw error;
    }
    if (!isBackgroundResponse(response)) {
      this.activity.record(Date.now());
    }
    return response;
  }

  /** Starts waking without waiting, so a page load can show the waking page meanwhile. */
  async beginWake(options: { retry?: boolean } = {}): Promise<WakeReport> {
    if (options.retry) {
      this.failure = undefined;
    }
    if (this.failure) {
      return { phase: 'failed', problem: describe(this.failure) };
    }
    const running = this.ctx.container!.running;
    const problem = running ? null : this.startProblem();
    if (problem) {
      return { phase: 'asleep', problem: describe(problem) };
    }
    if (running && this.ready) {
      return { phase: 'ready' };
    }
    void this.ensureReady().catch(() => undefined);
    return { phase: 'starting' };
  }

  async status(): Promise<CloudStatus> {
    const now = Date.now();
    const live = this.ready ? await this.readControlStatus() : null;
    const stored = this.ctx.storage.kv.get<SaverReport>(LAST_SAVER_REPORT) ?? null;
    const problem = this.failure ?? (this.ctx.container!.running ? null : this.startProblem());
    return {
      phase: this.phase(),
      lastSavedAt: live?.saver.lastSavedAt ?? stored?.lastSavedAt ?? null,
      saveFailing: live ? live.saver.failing : (stored?.failing ?? null),
      awakeHoursToday: Math.round(this.awake.usedMs(now) / 360_000) / 10,
      dailyAwakeHours: DAILY_AWAKE_HOURS_PER_ACCOUNT,
      paused: isCloudPaused(this.env),
      problem: problem ? describe(problem) : null,
    };
  }

  /** Stops the sandbox after a final save, so history can change `latest` safely. */
  async sleepNow(): Promise<boolean> {
    return this.ctx.container!.running ? await this.sleep(false) : true;
  }

  /**
   * A save made outside the sandbox, such as a project sent from a laptop,
   * shows only in a wake pinned after it. An awake, idle sandbox restarts
   * after a final save (a wake takes seconds); one running a command, or one
   * whose final save fails, shows it at its next wake instead.
   */
  async showNewSaves(): Promise<'restarted' | 'next-wake'> {
    if (!this.ctx.container!.running || !this.ready) {
      return 'next-wake';
    }
    const status = await this.readControlStatus();
    if (!status || status.busy || !(await this.sleep(false))) {
      return 'next-wake';
    }
    void this.ensureReady().catch(() => undefined);
    return 'restarted';
  }

  reserveStoredBytes(bytes: number, limit: number): boolean {
    return this.storedBytes.reserve(bytes, limit);
  }

  releaseStoredBytes(bytes: number): void {
    this.storedBytes.release(bytes);
  }

  /** The lifecycle tick: counts awake time and puts an idle or over-limit sandbox to sleep. */
  async alarm(): Promise<void> {
    if (!this.ctx.container!.running) {
      this.ready = false;
      return;
    }
    const now = Date.now();
    this.awake.tick(now);
    const status = this.ready ? await this.readControlStatus() : null;
    if (status) {
      this.rememberSaverReport(status.saver);
    }
    const overDailyHours = this.awake.reached(now);
    const idle = this.activity.idleFor(now) >= IDLE_BEFORE_SLEEP_MS && status !== null && !status.busy;
    if ((overDailyHours || idle) && (await this.sleep(overDailyHours))) {
      return;
    }
    await this.ctx.storage.setAlarm(now + TICK_MS);
  }

  private phase(): SandboxPhase {
    if (this.failure) {
      return 'failed';
    }
    if (!this.ctx.container!.running) {
      return 'asleep';
    }
    return this.ready ? 'ready' : 'starting';
  }

  private async ensureReady(): Promise<void> {
    if (this.ready && this.ctx.container!.running) {
      return;
    }
    this.starting ??= this.startAndWait().finally(() => {
      this.starting = undefined;
    });
    await this.starting;
  }

  private async startAndWait(): Promise<void> {
    const container = this.ctx.container!;
    if (this.failure) {
      throw this.failure;
    }
    // Set on every start, and again when a new version of this object finds its
    // container still running: re-registering replaces the old handlers.
    const props = { accountId: this.accountId() };
    const starting = !container.running;
    if (starting) {
      const problem = this.startProblem();
      if (problem) {
        throw problem;
      }
      // A new wake shows the saves that are latest now; a running container keeps the pin it started with.
      this.ctx.storage.kv.put(SAVED_VIEW_PIN, await pinSavedView(this.env, props));
    }
    const pin = this.ctx.storage.kv.get<SavedViewPin>(SAVED_VIEW_PIN) ?? (await pinSavedView(this.env, props));
    await container.interceptOutboundHttp(STORAGE_API_HOST, this.ctx.exports.StorageApi({ props }));
    await container.interceptOutboundHttp(LINKS_API_HOST, this.ctx.exports.LinksApi({ props }));
    await container.interceptOutboundHttp(FILE_VIEW_API_HOST, this.ctx.exports.FileViewApi({ props: { ...props, pin } }));
    if (starting) {
      this.ready = false;
      // Not secrets: the public address panels load media links from, and the saves this wake shows.
      container.start({ enableInternet: false, env: { RENKU_PUBLIC_ORIGIN: this.env.PUBLIC_ORIGIN, RENKU_SAVED_VIEW: JSON.stringify(pin) } });
      const now = Date.now();
      this.awake.begin(now);
      this.activity.record(now);
      void container.monitor().then(() => this.onContainerExit(), () => this.onContainerExit());
      await this.ctx.storage.setAlarm(now + TICK_MS);
    }
    await this.waitForReady();
    this.ready = true;
  }

  private async waitForReady(): Promise<void> {
    const startedAt = Date.now();
    for (;;) {
      const state = await this.readSandboxState();
      if (state.state === 'ready') {
        return;
      }
      if (state.state === 'failed') {
        this.failure = new StructuredError({
          code: 'FRONT_DOOR_SANDBOX_START_FAILED',
          message: `Your Renku sandbox could not start: ${state.error?.message ?? 'unknown error'}`,
          suggestion: state.error?.suggestion ?? 'Try again, or go back to an earlier save in history.',
        });
        await this.ctx.container!.destroy();
        throw this.failure;
      }
      const limit = state.state === 'restoring' ? RESTORE_TIMEOUT_MS : START_TIMEOUT_MS;
      if (Date.now() - startedAt > limit) {
        throw new StructuredError({ code: 'FRONT_DOOR_SANDBOX_START_TIMEOUT', message: 'Your Renku sandbox took too long to start.', suggestion: 'Reload the page to try again.' });
      }
      await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS));
    }
  }

  private async readSandboxState(): Promise<{ state: 'unreachable' | 'restoring' | 'ready' | 'failed'; error?: SandboxProblem }> {
    try {
      const response = await this.ctx.container!.getTcpPort(SANDBOX_PORTS.control).fetch('http://sandbox/ready');
      return (await response.json()) as { state: 'restoring' | 'ready' | 'failed'; error?: SandboxProblem };
    } catch {
      // The container's ports refuse connections until its servers listen.
      return { state: 'unreachable' };
    }
  }

  private async readControlStatus(): Promise<{ busy: boolean; saver: SaverReport } | null> {
    try {
      const response = await this.ctx.container!.getTcpPort(SANDBOX_PORTS.control).fetch('http://sandbox/status', { signal: AbortSignal.timeout(CONTROL_STATUS_TIMEOUT_MS) });
      return response.ok ? ((await response.json()) as { busy: boolean; saver: SaverReport }) : null;
    } catch {
      return null;
    }
  }

  /** A final save, then stop. With unsaved work it stays awake and retries, unless a spend limit forces the stop. */
  private async sleep(force: boolean): Promise<boolean> {
    let report: SaverReport | null = null;
    try {
      const response = await this.ctx.container!.getTcpPort(SANDBOX_PORTS.control).fetch('http://sandbox/save', { method: 'POST', signal: AbortSignal.timeout(FINAL_SAVE_TIMEOUT_MS) });
      report = response.ok ? ((await response.json()) as { saver: SaverReport }).saver : null;
    } catch (error) {
      console.error('Final save before sleep failed', error);
    }
    if (report) {
      this.rememberSaverReport(report);
    }
    if ((!report || report.failing) && !force) {
      return false;
    }
    await this.ctx.container!.destroy();
    this.ready = false;
    return true;
  }

  private onContainerExit(): void {
    this.ready = false;
  }

  private rememberSaverReport(report: SaverReport): void {
    const previous = this.ctx.storage.kv.get<SaverReport>(LAST_SAVER_REPORT);
    this.ctx.storage.kv.put(LAST_SAVER_REPORT, { lastSavedAt: report.lastSavedAt ?? previous?.lastSavedAt ?? null, failing: report.failing });
  }

  private startProblem(): StructuredError | null {
    return cloudPausedError(this.env) ?? (this.awake.reached(Date.now()) ? dailyHoursReachedError() : null);
  }

  /** Each object is created with getByName(accountId), so its name is the account id. */
  private accountId(): string {
    const name = this.ctx.id.name;
    if (!name) {
      throw new StructuredError({ code: 'FRONT_DOOR_SANDBOX_UNNAMED', message: 'A Renku sandbox object must be addressed by its account id.' });
    }
    return name;
  }
}

function asleepResponse(): Response {
  return Response.json(
    { error: { code: 'FRONT_DOOR_SANDBOX_ASLEEP', message: 'Your Renku sandbox is asleep.', suggestion: 'Reload the page to wake it.' } },
    { status: 503, headers: { 'Retry-After': '5' } }
  );
}

function describe(error: StructuredError): SandboxProblem {
  return { code: error.code, message: error.message, suggestion: error.suggestion };
}
