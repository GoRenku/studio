import { DurableObject } from 'cloudflare:workers';
import type { JSONRPCRequest, JSONRPCResponse } from '@modelcontextprotocol/sdk/types.js';
import type {
  ProjectDownloadManifest,
  ProjectRelativePath,
  ProjectRowsPage,
  ProjectSchemaStamp,
  ProjectSummary,
  ProjectTableRows,
  ProjectTransferEntry,
  ProjectTransferFinished,
  ProjectTransferStaged,
  TransferBlob,
  TransferUpload,
} from '@gorenku/studio-core/server';
import type { McpSessionInitialize } from '../account-object/mcp-sessions.js';
import type { CommandAnswer, ProjectCommandGroup, ProjectCommandGroupReport } from '../commands/command-batch.js';
import { writeCommandFiles } from '../commands/command-files.js';
import { projectDatabaseNotFound } from '../database/database-host-errors.js';
import type { FolderArchiveMember } from '../files/folder-archive.js';
import type { UploadPlacement } from '../files/pending-uploads.js';
import { answerRpc, type RpcResult } from '../rpc/rpc-result.js';
import { placePublishedSampleFilm } from '../sample-film/sample-film-placement.js';
import type { ProjectFileLink, ProjectFileLinkKind, ProjectFolderArchive, ViewSource } from './project-file-links.js';
import { readProjectIdentity, recordProjectIdentity, type ProjectIdentity } from './project-identity.js';
import { projectObjectEmpty, projectObjectWithoutProject, serveProjectRequest } from './project-routes.js';
import { openProjectRuntime, type ProjectRuntime } from './project-runtime.js';
import { rewindProjectStorage, undoProjectRewind } from './project-restore.js';
import { deleteProjectStorage } from './project-storage-deletion.js';
import { createUploadLinks, type UploadLink, type UploadLinkRequest } from './project-uploads.js';

/**
 * One per Project, named `<accountId>/<projectId>`: the Project's database
 * and file index in its SQLite, Core running beside them. `fetch` answers
 * Studio's Project routes; the RPC methods serve the account's AccountObject
 * (renku commands, the sample film, restores, the Project's way in from a
 * computer) and the front door (uploads, links, previews, archives, the
 * Project's way out, and the Codex panels' MCP requests). After each
 * request the object's one alarm is set for the first released blob due.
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
    if (!this.#runtime) return projectObjectWithoutProject();
    try {
      return await serveProjectRequest(this.#runtime, request);
    } finally {
      await this.#runtime?.retention.scheduleDeletion();
    }
  }

  /**
   * The object's one alarm runs whatever is due: forgetting a Project's
   * transfer from a computer that had no request for seven days, deleting
   * the uploads whose bytes never arrived, the panel records past their
   * lifetime, the blobs released thirty days ago, and a restore's listing an
   * hour after it. Each sets the alarm again for its next, so a Project with
   * nothing due has none.
   */
  async alarm(): Promise<void> {
    const runtime = this.#runtime;
    if (!runtime) return;
    const now = Date.now();
    if (runtime.incoming.isAbandoned(now)) {
      await this.#forgetAbandonedTransfer(runtime);
      return;
    }
    await runtime.incoming.scheduleAbandonment();
    await runtime.pendingUploads.deleteExpired(now);
    await runtime.panels.sweepExpired();
    await runtime.retention.deleteDue(now);
    await runtime.restore.relistIfDue(now);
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
    return await this.#answer((runtime) => runtime.commands.run(group));
  }

  async runningCommandOutput(runId: string): Promise<RpcResult<{ index: number; stdout: string } | null>> {
    return await this.#answer((runtime) => runtime.commands.runningOutput(runId));
  }

  /** Places the uploads that have arrived; answers their Project paths. */
  async placePendingUploads(): Promise<RpcResult<ProjectRelativePath[]>> {
    return await this.#answer((runtime) => runtime.pendingUploads.placeArrived());
  }

  async createUploadLinks(requests: UploadLinkRequest[]): Promise<RpcResult<UploadLink[]>> {
    return await this.#answer((runtime) => createUploadLinks({ env: this.env, identity: runtime.identity, pending: runtime.pendingUploads, requests }));
  }

  /** A new blob key for the bytes the front door fetches from a web address. */
  async fetchedUploadBlobKey(placement: UploadPlacement): Promise<RpcResult<string>> {
    return await this.#answer((runtime) => runtime.pendingUploads.fetchedBlobKey(placement));
  }

  /** The front door fetched an address into its blob: an upload that has arrived. */
  async recordFetchedUpload(placement: UploadPlacement, blob: { blobKey: string; sha256: string; size: number }): Promise<RpcResult<ProjectRelativePath>> {
    return await this.#answer((runtime) => runtime.pendingUploads.recordFetched(placement, blob));
  }

  async frontDoorUploadKey(uploadId: string, size: number): Promise<RpcResult<string>> {
    return await this.#answer((runtime) => runtime.pendingUploads.frontDoorBlobKey(uploadId, size));
  }

  async recordUploadArrival(uploadId: string, arrival: { sha256: string; size: number }): Promise<RpcResult<void>> {
    return await this.#answer((runtime) => runtime.pendingUploads.recordArrival(uploadId, arrival));
  }

  async linkFiles(paths: string[], kind: ProjectFileLinkKind): Promise<RpcResult<ProjectFileLink[]>> {
    return await this.#answer(async ({ fileLinks: links }) => {
      const linked: ProjectFileLink[] = [];
      for (const path of paths) linked.push(await links.fileLink(path, kind));
      return linked;
    });
  }

  async linkFolders(folders: string[]): Promise<RpcResult<ProjectFolderArchive[]>> {
    return await this.#answer(async ({ fileLinks: links }) => {
      const archives: ProjectFolderArchive[] = [];
      for (const folder of folders) archives.push(await links.folderArchive(folder));
      return archives;
    });
  }

  async folderArchiveMembers(folder: string): Promise<RpcResult<FolderArchiveMember[]>> {
    return await this.#answer((runtime) => runtime.fileLinks.archiveMembers(folder));
  }

  async viewSources(paths: string[]): Promise<RpcResult<ViewSource[]>> {
    return await this.#answer((runtime) => runtime.fileLinks.viewSources(paths));
  }

  /** A Codex panel request the front door forwards, answered by this Project's panel server for the session's client. */
  async answerPanelRequest(initialize: McpSessionInitialize, message: JSONRPCRequest): Promise<RpcResult<JSONRPCResponse>> {
    return await this.#answer((runtime) => runtime.panels.answer(initialize, message));
  }

  /** Writes an account command's inline files into this, the current, Project. */
  async writeInlineFiles(files: Record<string, string>): Promise<RpcResult<void>> {
    return await this.#answer((runtime) => writeCommandFiles(runtime.databaseHost.files, files));
  }

  /** A document an account command reads by Project path. */
  async readCommandFile(path: string): Promise<RpcResult<Uint8Array>> {
    return await this.#answer((runtime) => runtime.databaseHost.files.readBytes(path as ProjectRelativePath));
  }

  /** An --output document an account command writes by Project path. */
  async writeCommandFile(path: string, text: string): Promise<RpcResult<void>> {
    return await this.#answer(async (runtime) => void (await runtime.databaseHost.files.writeText(path as ProjectRelativePath, text)));
  }

  /** Keeps an account command's answer under tmp/answers/ here and links it. */
  async saveCommandAnswer(runId: string, index: number, text: string): Promise<RpcResult<CommandAnswer>> {
    return await this.#answer((runtime) => runtime.fileLinks.answerFiles().saveAnswer(runId, index, text));
  }

  /** The whole Project's archive members, apart from tmp/, for the downloads page. */
  async projectArchiveMembers(): Promise<RpcResult<FolderArchiveMember[]>> {
    return await this.#answer((runtime) => runtime.fileLinks.projectArchiveMembers());
  }

  /** The folders the downloads page offers. */
  async archiveFolders(): Promise<RpcResult<string[]>> {
    return await this.#answer((runtime) => runtime.fileLinks.archiveFolders());
  }

  /** Loads a published sample film release into this new Project; answers its library summary. */
  async placeSampleFilm(version: string): Promise<RpcResult<ProjectSummary>> {
    return await this.#answer((runtime) => placePublishedSampleFilm({ databaseHost: runtime.databaseHost, bucket: this.env.RENKU_BUCKET, version }));
  }

  async incomingTransferArrived(): Promise<RpcResult<boolean>> {
    return await this.#answer((runtime) => runtime.incoming.hasArrived());
  }

  async startIncomingTransfer(start: { schema: ProjectSchemaStamp; blobs: TransferBlob[] }): Promise<RpcResult<{ uploads: TransferUpload[] }>> {
    return await this.#answer((runtime) => runtime.incoming.start(start));
  }

  async stageTransferRows(batch: ProjectTableRows): Promise<RpcResult<ProjectTransferStaged>> {
    return await this.#answer((runtime) => runtime.incoming.stageRows(batch));
  }

  async stageTransferEntries(entries: ProjectTransferEntry[]): Promise<RpcResult<ProjectTransferStaged>> {
    return await this.#answer((runtime) => runtime.incoming.stageEntries(entries));
  }

  async finishIncomingTransfer(): Promise<RpcResult<Omit<ProjectTransferFinished, 'projectName'>>> {
    return await this.#answer(async (runtime) => (await runtime.incoming.finish()).report);
  }

  async transferManifest(): Promise<RpcResult<ProjectDownloadManifest>> {
    return await this.#answer((runtime) => runtime.outgoing.manifest());
  }

  async transferRows(table: string, after: number): Promise<RpcResult<ProjectRowsPage>> {
    return await this.#answer((runtime) => runtime.outgoing.rows(table, after));
  }

  /** Restore step 1: rewinds this object's storage to `timeMs`, its undo bookmark kept by the AccountObject, and resets the object. */
  async restoreTo(restoreId: string, timeMs: number): Promise<RpcResult<void>> {
    return await this.#answer((runtime) => rewindProjectStorage({
      bookmarks: this.ctx.storage,
      timeMs,
      recordUndo: (undoBookmark) => runtime.account.recordProjectRestore({ restoreId, projectId: runtime.identity.projectId, restoredToMs: timeMs, undoBookmark }),
      abort: (reason) => this.ctx.abort(reason),
    }));
  }

  /** Undoes a rewind with its undo bookmark, the same way. */
  async undoRestore(restoreId: string, undoBookmark: string): Promise<RpcResult<void>> {
    return await this.#answer((runtime) => undoProjectRewind({
      bookmarks: this.ctx.storage,
      undoBookmark,
      recordUndone: () => runtime.account.recordRestoreUndone(restoreId),
      abort: (reason) => this.ctx.abort(reason),
    }));
  }

  /** Restore step 3, in the restarted object; repeating it does the same. */
  async finishRestore(): Promise<RpcResult<{ released: number }>> {
    return await this.#answer((runtime) => runtime.restore.finish());
  }

  /** An abandoned transfer: the account frees its name first, then its staged blobs and this object's storage are deleted. */
  async #forgetAbandonedTransfer(runtime: ProjectRuntime): Promise<void> {
    await runtime.account.releaseIncomingTransfer(runtime.identity.projectName, runtime.identity.projectId);
    this.#runtime = null;
    await deleteProjectStorage({ storage: this.ctx.storage, bucket: this.env.RENKU_BUCKET, identity: runtime.identity });
  }

  #require(): ProjectRuntime {
    if (!this.#runtime) throw projectObjectEmpty();
    return this.#runtime;
  }

  /** An RPC method's work on this object's Project; afterwards, the alarm is set for the first released blob due. */
  async #answer<T>(work: (runtime: ProjectRuntime) => T | Promise<T>): Promise<RpcResult<T>> {
    try {
      return await answerRpc(() => work(this.#require()));
    } finally {
      await this.#runtime?.retention.scheduleDeletion();
    }
  }

  /** Composes the Project's runtime, then sets the alarm for whatever is due already, as after a restore. */
  async #open(identity: ProjectIdentity): Promise<ProjectRuntime> {
    const runtime = await openProjectRuntime({
      storage: this.ctx.storage,
      env: this.env,
      identity,
      scheduleExpiry: async (atMs) => {
        const current = await this.ctx.storage.getAlarm();
        if (current === null || current > atMs) await this.ctx.storage.setAlarm(atMs);
      },
    });
    await runtime.pendingUploads.scheduleFirstExpiry();
    await runtime.incoming.scheduleAbandonment();
    await runtime.panels.sweepExpired();
    await runtime.retention.scheduleDeletion();
    await runtime.restore.scheduleRelisting();
    return runtime;
  }
}
