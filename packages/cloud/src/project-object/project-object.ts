import { DurableObject } from 'cloudflare:workers';
import type { ProjectSummary } from '@gorenku/studio-core/server';
import { projectDatabaseNotFound } from '../database/database-host-errors.js';
import { answerRpc, type RpcResult } from '../rpc/rpc-result.js';
import { readProjectIdentity, recordProjectIdentity, type ProjectIdentity } from './project-identity.js';
import { projectObjectWithoutProject, serveProjectRequest } from './project-routes.js';
import { openProjectRuntime, type ProjectRuntime } from './project-runtime.js';
import { deleteProjectStorage } from './project-storage-deletion.js';

/**
 * One per Project, named `<accountId>/<projectId>`: the Project's database
 * and file index in its SQLite, Core running beside them. `fetch` answers
 * Studio's Project routes; the RPC methods serve the account's AccountObject.
 */
export class ProjectObject extends DurableObject<Env> {
  #runtime: ProjectRuntime | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const identity = readProjectIdentity(ctx.storage);
      if (identity) this.#runtime = await openProjectRuntime({ storage: ctx.storage, env, identity });
    });
  }

  async fetch(request: Request): Promise<Response> {
    return this.#runtime ? await serveProjectRequest(this.#runtime, request) : projectObjectWithoutProject();
  }

  /** Called by the AccountObject when it creates the Project, before the Project's creation request arrives. */
  async assignIdentity(identity: ProjectIdentity): Promise<RpcResult<void>> {
    return await answerRpc(async () => {
      recordProjectIdentity(this.ctx.storage, identity);
      // A failure inside blockConcurrencyWhile resets the object, so only preparing the database runs there.
      await this.ctx.blockConcurrencyWhile(async () => {
        this.#runtime ??= await openProjectRuntime({ storage: this.ctx.storage, env: this.env, identity });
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
}
