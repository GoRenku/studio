import { DurableObject } from 'cloudflare:workers';
import { STUDIO_CONNECTION_PATH } from '@gorenku/studio-core/client';
import {
  runWithCoreHost,
  type AccountDocumentName,
  type DeletedLibraryProject,
  type PlacedSampleFilm,
  type ProjectLibrary,
  type ProjectSummary,
  type ProjectTransferFinished,
  type ProjectTransferStart,
  type ProjectTransferStarted,
  type StudioBrowserSession,
  type StudioEvent,
  type StudioEventLogCompaction,
  type StudioEventLogSummary,
  type StudioEventReadResult,
} from '@gorenku/studio-core/server';
import type { CommandBatchPlan, CommandBatchReport } from '../commands/command-batch.js';
import { answerRpc, type RpcResult } from '../rpc/rpc-result.js';
import { placeSampleFilmInAccount } from '../sample-film/sample-film-placement.js';
import { finishIncomingTransfer, incomingProjectId, startIncomingTransfer } from '../transfers/account-transfers.js';
import { AccountCommandBatch } from './account-command-batch.js';
import { resolveCurrentProject, type AccountProject } from './account-projects.js';
import { openAccountRuntime, type AccountRuntime } from './account-runtime.js';
import { setUpAccount } from './account-setup.js';
import type { McpSessionInitialize } from './mcp-sessions.js';
import { routePanelMessage, type PanelMessageRoute } from './panel-projects.js';
import { createProjectThroughObject } from './project-creation.js';
import { finishUnfinishedRestores, projectHistories, rewindProject, undoLastRewind, type ProjectHistory } from './project-history.js';
import type { ProjectRegistration } from './project-registry.js';
import type { NewProjectRestore } from './project-restores.js';
import { readFocusedProjectName } from './studio-focus.js';

/**
 * One per account, named by the account id: the account's Project registry,
 * the Projects' rewinds, account state and MCP sessions in its SQLite, its
 * renku_command runs, and which Project's object answers each Codex panel
 * message. It places the sample film, receives Projects from
 * `renku cloud upload`, and rewinds Projects for the history page.
 * `fetch` answers Studio's account routes; the RPC methods serve the front
 * door and the account's ProjectObjects.
 */
export class AccountObject extends DurableObject<Env> {
  readonly #runtime: AccountRuntime;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#runtime = openAccountRuntime(ctx, env);
    this.#runtime.studioConnections.answerPingsWhileAsleep();
    // No request reaches an account that is not set up yet.
    void ctx.blockConcurrencyWhile(async () => await setUpAccount(this.#runtime));
  }

  /** Studio's account routes: the library, setup, settings, Studio events, providers; and the tabs' Studio connections. */
  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === STUDIO_CONNECTION_PATH) {
      return await this.#runtime.studioConnections.accept(request);
    }
    const app = await this.#runtime.studioApp();
    return await runWithCoreHost(this.#runtime.coreHost, () => app.fetch(request));
  }

  /** Studio's `POST /studio-api/projects`, which the new Project's object carries out. */
  async createProject(request: Request): Promise<Response> {
    return await createProjectThroughObject(this.#runtime, this.env, request);
  }

  /** The Project Studio's current focus describes, for the front door's `studio/events/current`. */
  async focusedProjectName(): Promise<RpcResult<string | null>> {
    return await answerRpc(() => readFocusedProjectName(this.#runtime.coreHost));
  }

  /** Starts a renku_command batch and waits up to the command wait for it. */
  async runCommandBatch(plan: CommandBatchPlan): Promise<RpcResult<CommandBatchReport>> {
    return await answerRpc(() => {
      const runs = this.#runtime.commandRuns;
      const runId = runs.start(plan.total, (progress) => new AccountCommandBatch({ runtime: this.#runtime, env: this.env, plan, progress }).run());
      return runs.wait(runId);
    });
  }

  /** Waits again for a batch that answered with its run id. */
  async waitForCommandBatch(runId: string): Promise<RpcResult<CommandBatchReport>> {
    return await answerRpc(() => this.#runtime.commandRuns.wait(runId));
  }

  /** The account's current Project, which renku_upload, renku_download and renku_view work in. */
  async currentProject(): Promise<RpcResult<AccountProject | null>> {
    return await answerRpc(() => resolveCurrentProject(this.#runtime));
  }

  async saveMcpSession(sessionId: string, initialize: McpSessionInitialize): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.mcpSessions.save(sessionId, initialize));
  }

  async readMcpSession(sessionId: string): Promise<RpcResult<McpSessionInitialize | null>> {
    return await answerRpc(() => this.#runtime.mcpSessions.read(sessionId));
  }

  async forgetMcpSession(sessionId: string): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.mcpSessions.forget(sessionId));
  }

  /** Where a Codex panel message of the session goes, with its saved initialize; null when the session is not known. */
  async routePanelMessage(sessionId: string, namedProject: string | null): Promise<RpcResult<PanelMessageRoute | null>> {
    return await answerRpc(() => routePanelMessage(this.#runtime, sessionId, namedProject));
  }

  /** Places the published sample film in the account, for a ProjectObject that runs `sample-film install`. */
  async placeSampleFilm(): Promise<RpcResult<PlacedSampleFilm>> {
    return await answerRpc(() => placeSampleFilmInAccount(this.#runtime, this.env));
  }

  async resolveProject(projectName: string): Promise<RpcResult<{ projectId: string } | null>> {
    return await answerRpc(() => this.#runtime.registry.resolve(projectName));
  }

  async projectRegistrations(): Promise<RpcResult<ProjectRegistration[]>> {
    return await answerRpc(() => this.#runtime.registry.registrations());
  }

  /** `renku cloud upload`'s start: the name taken, the Project's object readied, the missing file contents linked. */
  async startProjectTransfer(start: ProjectTransferStart): Promise<RpcResult<ProjectTransferStarted>> {
    return await answerRpc(() => startIncomingTransfer(this.#runtime, this.env, start));
  }

  /** The object of a Project on its way in. */
  async incomingProject(projectName: string): Promise<RpcResult<string>> {
    return await answerRpc(() => incomingProjectId(this.#runtime, projectName));
  }

  async finishProjectTransfer(projectName: string): Promise<RpcResult<ProjectTransferFinished>> {
    return await answerRpc(() => finishIncomingTransfer(this.#runtime, this.env, projectName));
  }

  /** The ProjectObject of a transfer abandoned seven days ago frees its name. */
  async releaseIncomingTransfer(projectName: string, projectId: string): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.registry.releaseIncoming(projectName, projectId));
  }

  /** The history page's Projects, after the restores that did not finish have finished. */
  async historyOverview(): Promise<RpcResult<ProjectHistory[]>> {
    return await answerRpc(async () => {
      await finishUnfinishedRestores(this.#runtime, this.env);
      return projectHistories(this.#runtime);
    });
  }

  async rewindProject(projectName: string, timeMs: number): Promise<RpcResult<void>> {
    return await answerRpc(() => rewindProject(this.#runtime, this.env, projectName, timeMs));
  }

  async undoProjectRewind(projectName: string): Promise<RpcResult<void>> {
    return await answerRpc(() => undoLastRewind(this.#runtime, this.env, projectName));
  }

  /** A ProjectObject keeps its rewind's undo bookmark here before it restarts rewound. */
  async recordProjectRestore(restore: NewProjectRestore): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.restores.record(restore));
  }

  async recordRestoreUndone(restoreId: string): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.restores.markUndone(restoreId));
  }

  async listLibrary(): Promise<RpcResult<ProjectLibrary>> {
    return await answerRpc(() => this.#runtime.registry.listProjects());
  }

  async recordProjectSummary(projectId: string, summary: ProjectSummary): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.registry.recordSummary(projectId, summary));
  }

  async removeProject(projectName: string): Promise<RpcResult<DeletedLibraryProject>> {
    return await answerRpc(() => this.#runtime.registry.deleteProject(projectName));
  }

  async readDocument(name: AccountDocumentName): Promise<RpcResult<string | null>> {
    return await answerRpc(() => this.#runtime.accountState.readDocument(name));
  }

  async writeDocument(name: AccountDocumentName, text: string): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.accountState.writeDocument(name, text));
  }

  async removeDocument(name: AccountDocumentName): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.accountState.removeDocument(name));
  }

  async replaceDocumentIfUnchanged(name: AccountDocumentName, expected: string | null, text: string): Promise<RpcResult<boolean>> {
    return await answerRpc(() => this.#runtime.accountState.replaceDocumentIfUnchanged(name, expected, text));
  }

  async appendStudioEvent(event: StudioEvent): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#runtime.accountState.studioEvents.append(event));
  }

  async readStudioEvents(input: { after?: string }): Promise<RpcResult<StudioEventReadResult>> {
    return await answerRpc(() => this.#runtime.accountState.studioEvents.read(input));
  }

  async compactStudioEvents(): Promise<RpcResult<StudioEventLogCompaction>> {
    return await answerRpc(() => this.#runtime.accountState.studioEvents.compact());
  }

  async summarizeStudioEvents(): Promise<RpcResult<StudioEventLogSummary>> {
    return await answerRpc(() => this.#runtime.accountState.studioEvents.summary());
  }

  async listStudioBrowserSessions(): Promise<RpcResult<StudioBrowserSession[]>> {
    return await answerRpc(() => this.#runtime.accountState.studioBrowserSessions.list());
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.#runtime.studioConnections.message(socket, message);
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    await this.#runtime.studioConnections.closed(socket);
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    await this.#runtime.studioConnections.closed(socket);
  }

  /** The Studio connections' renewal alarm, the only alarm an AccountObject sets. */
  async alarm(): Promise<void> {
    await this.#runtime.studioConnections.renew();
  }
}
