import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import { createCloudAuthorization } from './cloud-access-token.js';
import { cloudTransferRefusal, cloudTransferUnreachable, createCloudTransferClient } from './cloud-transfer-client.js';
import { listProjectDataTables, readProjectRowBatches, readProjectSchemaStamp } from './project-database-rows.js';
import { forEachLimited, listProjectTransferEntries, type LocalTransferEntry } from './project-folder-files.js';
import type { ProjectTransferEntry, TransferBlob, TransferUpload } from './project-transfer-protocol.js';

/** Files are sent this many at a time. */
const PARALLEL_UPLOADS = 4;
/** Up to this size a file is read whole before it is sent; larger ones stream. */
const READ_WHOLE_BYTES = 16 * 1024 ** 2;
/** Rows and file index entries go in batches of about this size. */
const BATCH_ROWS = 500;
const BATCH_CHARACTERS = 1_000_000;
const BATCH_ENTRIES = 500;

export interface CloudProjectUploadInput extends RenkuConfigPathOptions {
  projectName: string;
  fetcher?: typeof fetch;
  /** Called as each step goes on, for a person watching. */
  onProgress?: (progress: CloudProjectUploadProgress) => void;
}

export type CloudProjectUploadProgress =
  | { step: 'files'; sent: number; total: number; skipped: number }
  | { step: 'rows'; table: string; rows: number }
  | { step: 'finishing' };

export interface CloudProjectUploadReport {
  projectName: string;
  origin: string;
  /** True when an earlier upload of this name had not finished and went on. */
  resumed: boolean;
  filesSent: number;
  filesSkipped: number;
  bytesSent: number;
  tables: number;
  rows: number;
  files: number;
  /** The backup made before the Project was brought to the current schema, if it needed that. */
  preMigrationBackup: string | null;
}

/**
 * `renku cloud upload`: sends a Project from this computer to the signed-in
 * Renku Cloud account as a new Project. The Project is first brought to the
 * current schema (after the usual backup); Renku Cloud refuses it when its
 * schema differs, before anything is sent. Then the file contents Renku Cloud
 * does not hold yet go up by SHA-256 (so running it again goes on where it
 * stopped), the table rows in batches, the file index, and the finish, after
 * which the Project is in the account's library.
 */
export async function uploadProjectToRenkuCloud(input: CloudProjectUploadInput): Promise<CloudProjectUploadReport> {
  const fetcher = input.fetcher ?? fetch;
  const authorization = createCloudAuthorization(input);
  const { origin } = await authorization.session();
  const client = createCloudTransferClient({ origin, headers: authorization.headers, fetcher });
  const projects = currentCoreHost().projects;
  const migration = await projects.migrateProject(input);
  const { session, files, projectFolder } = await projects.openProject({ ...input, lifetime: 'operation' });
  try {
    const entries = await listProjectTransferEntries(projectFolder, files);
    const fileEntries = entries.filter((entry): entry is Extract<LocalTransferEntry, { kind: 'file' }> => entry.kind === 'file');
    const blobs = [...new Map(fileEntries.map((entry): [string, TransferBlob] => [entry.sha256, { sha256: entry.sha256, size: entry.size }])).values()];
    const started = await client.start({ projectName: input.projectName, schema: readProjectSchemaStamp(session), blobs });

    const pathOf = new Map(fileEntries.map((entry) => [entry.sha256, entry.absolutePath]));
    let sent = 0;
    let bytesSent = 0;
    const skipped = blobs.length - started.uploads.length;
    input.onProgress?.({ step: 'files', sent, total: started.uploads.length, skipped });
    await forEachLimited(started.uploads, PARALLEL_UPLOADS, async (upload) => {
      await sendFileContent(origin, upload, pathOf.get(upload.sha256)!, fetcher);
      sent += 1;
      bytesSent += upload.size;
      input.onProgress?.({ step: 'files', sent, total: started.uploads.length, skipped });
    });

    let rows = 0;
    const tables = listProjectDataTables(session);
    for (const table of tables) {
      for (const batch of readProjectRowBatches(session, table, { maxRows: BATCH_ROWS, maxCharacters: BATCH_CHARACTERS })) {
        await client.stageRows(input.projectName, batch);
        rows += batch.rows.length;
        input.onProgress?.({ step: 'rows', table: table.name, rows });
      }
    }
    const index: ProjectTransferEntry[] = entries.map((entry) => (entry.kind === 'folder' ? entry : { kind: 'file', path: entry.path, modifiedMs: entry.modifiedMs, size: entry.size, sha256: entry.sha256 }));
    for (let start = 0; start < index.length; start += BATCH_ENTRIES) {
      await client.stageEntries(input.projectName, index.slice(start, start + BATCH_ENTRIES));
    }
    input.onProgress?.({ step: 'finishing' });
    const finished = await client.finish(input.projectName);
    return {
      projectName: input.projectName,
      origin,
      resumed: started.resumed,
      filesSent: sent,
      filesSkipped: skipped,
      bytesSent,
      tables: finished.tables,
      rows: finished.rows,
      files: finished.files,
      preMigrationBackup: migration.preMigrationBackup?.backupPath ?? null,
    };
  } finally {
    session.close();
  }
}

/** Sends one file content to the link Renku Cloud gave for it; the link checks its SHA-256. */
async function sendFileContent(origin: string, upload: TransferUpload, absolutePath: string, fetcher: typeof fetch): Promise<void> {
  const body = upload.size <= READ_WHOLE_BYTES
    ? new Uint8Array(await fs.readFile(absolutePath))
    : (Readable.toWeb(createReadStream(absolutePath)) as ReadableStream<Uint8Array>);
  let response: Response;
  try {
    response = await fetcher(upload.url, {
      method: 'PUT',
      headers: { ...upload.headers, 'Content-Length': String(upload.size) },
      body,
      ...(body instanceof Uint8Array ? {} : { duplex: 'half' }),
    } as Parameters<typeof fetch>[1]);
  } catch (error) {
    throw cloudTransferUnreachable(origin, error);
  }
  if (!response.ok) {
    throw await cloudTransferRefusal(response, `the file content ${upload.sha256}`);
  }
  await response.body?.cancel();
}
