import { DurableObject } from 'cloudflare:workers';
import {
  runWithCoreHost,
  type AccountDocumentName,
  type DeletedLibraryProject,
  type ProjectLibrary,
  type ProjectSummary,
  type StudioEvent,
  type StudioEventLogCompaction,
  type StudioEventLogSummary,
  type StudioEventReadResult,
} from '@gorenku/studio-core/server';
import { answerRpc, type RpcResult } from '../rpc/rpc-result.js';
import { openAccountRuntime, type AccountRuntime } from './account-runtime.js';
import { setUpAccount } from './account-setup.js';
import { createProjectThroughObject } from './project-creation.js';
import { readFocusedProjectName } from './studio-focus.js';

/**
 * One per account, named by the account id: the account's Project registry
 * and account state in its SQLite. `fetch` answers Studio's account routes;
 * the RPC methods serve the front door and the account's ProjectObjects.
 */
export class AccountObject extends DurableObject<Env> {
  readonly #runtime: AccountRuntime;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#runtime = openAccountRuntime(ctx, env);
    // No request reaches an account that is not set up yet.
    void ctx.blockConcurrencyWhile(async () => await setUpAccount(this.#runtime));
  }

  /** Studio's account routes: the library, setup, settings, Studio events, providers. */
  async fetch(request: Request): Promise<Response> {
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

  async resolveProject(projectName: string): Promise<RpcResult<{ projectId: string } | null>> {
    return await answerRpc(() => this.#runtime.registry.resolve(projectName));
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
}
