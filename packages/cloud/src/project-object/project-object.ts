import { DurableObject } from 'cloudflare:workers';
import type { JSONRPCRequest, JSONRPCResponse } from '@modelcontextprotocol/sdk/types.js';
import type { ProjectRelativePath, ProjectSummary } from '@gorenku/studio-core/server';
import type { McpSessionInitialize } from '../account-object/mcp-sessions.js';
import type { CommandAnswer, ProjectCommandGroup, ProjectCommandGroupReport } from '../commands/command-batch.js';
import { writeCommandFiles } from '../commands/command-files.js';
import { projectDatabaseNotFound } from '../database/database-host-errors.js';
import type { FolderArchiveMember } from '../files/folder-archive.js';
import type { UploadPlacement } from '../files/pending-uploads.js';
import { answerRpc, type RpcResult } from '../rpc/rpc-result.js';
import type { ProjectFileLink, ProjectFileLinkKind, ProjectFolderArchive, ViewSource } from './project-file-links.js';
import { readProjectIdentity, recordProjectIdentity, type ProjectIdentity } from './project-identity.js';
import { projectObjectEmpty, projectObjectWithoutProject, serveProjectRequest } from './project-routes.js';
import { openProjectRuntime, type ProjectRuntime } from './project-runtime.js';
import { deleteProjectStorage } from './project-storage-deletion.js';
import { createUploadLinks, type UploadLink, type UploadLinkRequest } from './project-uploads.js';

/**
 * One per Project, named `<accountId>/<projectId>`: the Project's database
 * and file index in its SQLite, Core running beside them. `fetch` answers
 * Studio's Project routes; the RPC methods serve the account's AccountObject
 * (renku commands) and the front door (uploads, links, previews and the
 * Codex panels' MCP requests).
 */
export class ProjectObject extends DurableObject<Env> {
  #runtime: ProjectRuntime | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const identity = readProjectIdentity(ctx.storage);
      if (identity) this.#runtime = await this.#open(identity);
    });
  }

  async fetch(request: Request): Promise<Response> {
    return this.#runtime ? await serveProjectRequest(this.#runtime, request) : projectObjectWithoutProject();
  }

  /** Deletes the pending uploads whose bytes never arrived and the panel records past their lifetime. */
  async alarm(): Promise<void> {
    await this.#runtime?.pendingUploads.deleteExpired();
    await this.#runtime?.panels.sweepExpired();
  }

  /** Called by the AccountObject when it creates the Project, before the Project's creation request arrives. */
  async assignIdentity(identity: ProjectIdentity): Promise<RpcResult<void>> {
    return await answerRpc(async () => {
      recordProjectIdentity(this.ctx.storage, identity);
      // A failure inside blockConcurrencyWhile resets the object, so only preparing the database runs there.
      await this.ctx.blockConcurrencyWhile(async () => {
        this.#runtime ??= await this.#open(identity);
      });
    });
  }

  async summary(): Promise<RpcResult<ProjectSummary>> {
    return await answerRpc(() => {
      const summary = this.#runtime?.databaseHost.readLibrarySummary();
      if (!summary) throw projectDatabaseNotFound(this.ctx.id.toString());
      return summary;
    });
  }

  /** Deletes the Project's blobs and this object's storage; the object then holds no Project. */
  async deleteProject(): Promise<RpcResult<void>> {
    return await answerRpc(async () => {
      const identity = this.#runtime?.identity ?? readProjectIdentity(this.ctx.storage);
      this.#runtime = null;
      if (identity) await deleteProjectStorage({ storage: this.ctx.storage, bucket: this.env.RENKU_BUCKET, identity });
      else await this.ctx.storage.deleteAll();
    });
  }

  /** A batch's commands of one group, run here in order. */
  async runCommands(group: ProjectCommandGroup): Promise<RpcResult<ProjectCommandGroupReport>> {
    return await answerRpc(() => this.#require().commands.run(group));
  }

  async runningCommandOutput(runId: string): Promise<RpcResult<{ index: number; stdout: string } | null>> {
    return await answerRpc(() => this.#require().commands.runningOutput(runId));
  }

  /** Places the uploads that have arrived; answers their Project paths. */
  async placePendingUploads(): Promise<RpcResult<ProjectRelativePath[]>> {
    return await answerRpc(() => this.#require().pendingUploads.placeArrived());
  }

  async createUploadLinks(requests: UploadLinkRequest[]): Promise<RpcResult<UploadLink[]>> {
    return await answerRpc(() => {
      const runtime = this.#require();
      return createUploadLinks({ env: this.env, identity: runtime.identity, pending: runtime.pendingUploads, requests });
    });
  }

  /** A new blob key for the bytes the front door fetches from a web address. */
  async fetchedUploadBlobKey(placement: UploadPlacement): Promise<RpcResult<string>> {
    return await answerRpc(() => this.#require().pendingUploads.fetchedBlobKey(placement));
  }

  /** The front door fetched an address into its blob: an upload that has arrived. */
  async recordFetchedUpload(placement: UploadPlacement, blob: { blobKey: string; sha256: string; size: number }): Promise<RpcResult<ProjectRelativePath>> {
    return await answerRpc(() => this.#require().pendingUploads.recordFetched(placement, blob));
  }

  async frontDoorUploadKey(uploadId: string, size: number): Promise<RpcResult<string>> {
    return await answerRpc(() => this.#require().pendingUploads.frontDoorBlobKey(uploadId, size));
  }

  async recordUploadArrival(uploadId: string, arrival: { sha256: string; size: number }): Promise<RpcResult<void>> {
    return await answerRpc(() => this.#require().pendingUploads.recordArrival(uploadId, arrival));
  }

  async linkFiles(paths: string[], kind: ProjectFileLinkKind): Promise<RpcResult<ProjectFileLink[]>> {
    return await answerRpc(async () => {
      const links = this.#require().fileLinks;
      const linked: ProjectFileLink[] = [];
      for (const path of paths) linked.push(await links.fileLink(path, kind));
      return linked;
    });
  }

  async linkFolders(folders: string[]): Promise<RpcResult<ProjectFolderArchive[]>> {
    return await answerRpc(async () => {
      const links = this.#require().fileLinks;
      const archives: ProjectFolderArchive[] = [];
      for (const folder of folders) archives.push(await links.folderArchive(folder));
      return archives;
    });
  }

  async folderArchiveMembers(folder: string): Promise<RpcResult<FolderArchiveMember[]>> {
    return await answerRpc(() => this.#require().fileLinks.archiveMembers(folder));
  }

  async viewSources(paths: string[]): Promise<RpcResult<ViewSource[]>> {
    return await answerRpc(() => this.#require().fileLinks.viewSources(paths));
  }

  /** A Codex panel request the front door forwards, answered by this Project's panel server for the session's client. */
  async answerPanelRequest(initialize: McpSessionInitialize, message: JSONRPCRequest): Promise<RpcResult<JSONRPCResponse>> {
    return await answerRpc(() => this.#require().panels.answer(initialize, message));
  }

  /** Writes an account command's inline files into this, the current, Project. */
  async writeInlineFiles(files: Record<string, string>): Promise<RpcResult<void>> {
    return await answerRpc(() => writeCommandFiles(this.#require().databaseHost.files, files));
  }

  /** A document an account command reads by Project path. */
  async readCommandFile(path: string): Promise<RpcResult<Uint8Array>> {
    return await answerRpc(() => this.#require().databaseHost.files.readBytes(path as ProjectRelativePath));
  }

  /** An --output document an account command writes by Project path. */
  async writeCommandFile(path: string, text: string): Promise<RpcResult<void>> {
    return await answerRpc(async () => void (await this.#require().databaseHost.files.writeText(path as ProjectRelativePath, text)));
  }

  /** Keeps an account command's answer under tmp/answers/ here and links it. */
  async saveCommandAnswer(runId: string, index: number, text: string): Promise<RpcResult<CommandAnswer>> {
    return await answerRpc(() => this.#require().fileLinks.answerFiles().saveAnswer(runId, index, text));
  }

  #require(): ProjectRuntime {
    if (!this.#runtime) throw projectObjectEmpty();
    return this.#runtime;
  }

  async #open(identity: ProjectIdentity): Promise<ProjectRuntime> {
    return await openProjectRuntime({
      storage: this.ctx.storage,
      env: this.env,
      identity,
      scheduleExpiry: async (atMs) => {
        const current = await this.ctx.storage.getAlarm();
        if (current === null || current > atMs) await this.ctx.storage.setAlarm(atMs);
      },
    });
  }
}
