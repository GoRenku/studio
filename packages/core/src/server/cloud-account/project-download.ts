import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectRelativePath } from '../../client/index.js';
import { resolveRenkuStorageRoot, type RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import { resolveProjectFolder } from '../files/project-paths.js';
import { pathExists } from '../files/path-existence.js';
import { validateProjectFilePath } from '../project-files/project-file-paths.js';
import { createCloudAuthorization } from './cloud-access-token.js';
import { cloudTransferRefusal, cloudTransferUnreachable, createCloudTransferClient, type CloudTransferClient } from './cloud-transfer-client.js';
import { insertProjectRows, readProjectSchemaStamp } from './project-database-rows.js';
import { forEachLimited } from './project-folder-files.js';
import {
  compareProjectSchemas,
  PROJECT_TRANSFER_EXCLUDED_FOLDERS,
  type ProjectDownloadEntry,
  type ProjectDownloadManifest,
  type ProjectSchemaStamp,
  type ProjectTableRows,
} from './project-transfer-protocol.js';

/** Files are fetched this many at a time. */
const PARALLEL_DOWNLOADS = 4;
const STAGING_PREFIX = '.renku-cloud-download-';

export interface CloudProjectDownloadInput extends RenkuConfigPathOptions {
  projectName: string;
  fetcher?: typeof fetch;
  onProgress?: (progress: CloudProjectDownloadProgress) => void;
}

export type CloudProjectDownloadProgress =
  | { step: 'rows'; table: string; rows: number }
  | { step: 'files'; received: number; total: number };

export interface CloudProjectDownloadReport {
  projectName: string;
  origin: string;
  projectPath: string;
  tables: number;
  rows: number;
  files: number;
  bytesReceived: number;
}

function localProjectExists(projectFolder: string): StructuredError {
  return new StructuredError({
    code: 'CORE_CLOUD_DOWNLOAD_PROJECT_EXISTS',
    message: `A Project folder already exists here: ${projectFolder}`,
    suggestion: 'Rename or move that folder first; renku cloud download never overwrites a Project.',
  });
}

function schemaRefused(local: ProjectSchemaStamp, cloud: ProjectSchemaStamp): StructuredError | null {
  const comparison = compareProjectSchemas(local, cloud);
  if (comparison === 'same') {
    return null;
  }
  const suggestion = comparison === 'newer'
    ? 'Renku Cloud has not been updated to this Renku yet. Run renku cloud download again once it has.'
    : 'Update Renku on this computer with renku update, then run renku cloud download again.';
  return new StructuredError({
    code: 'CORE_CLOUD_TRANSFER_SCHEMA_MISMATCH',
    message: `Renku Cloud keeps this Project at schema generation ${cloud.generation}; this computer's Renku makes Projects at ${local.generation}.`,
    suggestion,
  });
}

function fileContentInvalid(projectPath: string): StructuredError {
  return new StructuredError({
    code: 'CORE_CLOUD_DOWNLOAD_FILE_INVALID',
    message: `${projectPath} did not arrive as Renku Cloud described it (size or SHA-256 differ).`,
    suggestion: 'Nothing was kept. Run renku cloud download again.',
  });
}

/** A path from the manifest, checked to stay inside the Project and out of the folders a transfer never brings. */
function checkedPath(projectPath: string): ProjectRelativePath {
  const checked = validateProjectFilePath(projectPath as ProjectRelativePath);
  if (PROJECT_TRANSFER_EXCLUDED_FOLDERS.some((folder) => checked === folder || checked.startsWith(`${folder}/`))) {
    throw new StructuredError({ code: 'CORE_CLOUD_DOWNLOAD_FILE_INVALID', message: `Renku Cloud named ${projectPath}, in a folder a Project does not bring.` });
  }
  return checked;
}

/**
 * `renku cloud download`: brings a Project of the signed-in Renku Cloud
 * account to this computer's Project Library under the same name, which must
 * be free. The database is created with this computer's Renku at the current
 * schema (Renku Cloud's must be the same), the rows other than the schema's
 * own go in one transaction, then the folders and files, each checked by its
 * SHA-256. Everything is put together in a hidden folder of the library and
 * moved into place at the end, so an interrupted download leaves nothing.
 */
export async function downloadProjectFromRenkuCloud(input: CloudProjectDownloadInput): Promise<CloudProjectDownloadReport> {
  const fetcher = input.fetcher ?? fetch;
  const authorization = createCloudAuthorization(input);
  const { origin } = await authorization.session();
  const client = createCloudTransferClient({ origin, headers: authorization.headers, fetcher });
  const storageRoot = await resolveRenkuStorageRoot(input);
  const target = resolveProjectFolder(storageRoot, input.projectName);
  if (await pathExists(target)) {
    throw localProjectExists(target);
  }
  let manifest = await client.manifest(input.projectName);
  const staging = path.join(storageRoot, `${STAGING_PREFIX}${randomBytes(6).toString('hex')}`);
  await fs.mkdir(staging, { recursive: true });
  try {
    const { session, projectFolder } = await currentCoreHost().projects.createProject({ storageRoot: staging, projectName: input.projectName });
    let rows: number;
    try {
      const refusal = schemaRefused(readProjectSchemaStamp(session), manifest.schema);
      if (refusal) {
        throw refusal;
      }
      rows = insertProjectRows(session, await readAllRows(client, manifest, input.onProgress));
    } finally {
      session.close();
    }
    const files = manifest.entries.filter((entry): entry is Extract<ProjectDownloadEntry, { kind: 'file' }> => entry.kind === 'file');
    for (const entry of manifest.entries) {
      const projectPath = checkedPath(entry.path);
      await fs.mkdir(entry.kind === 'folder' ? path.join(projectFolder, projectPath) : path.dirname(path.join(projectFolder, projectPath)), { recursive: true });
    }
    let received = 0;
    let bytesReceived = 0;
    input.onProgress?.({ step: 'files', received, total: files.length });
    await forEachLimited(files, PARALLEL_DOWNLOADS, async (entry) => {
      const fresh = async () => {
        // Links last an hour; a long download asks for them again.
        manifest = await client.manifest(input.projectName);
        return (manifest.entries.find((candidate) => candidate.path === entry.path && candidate.kind === 'file') as typeof entry | undefined)?.url ?? entry.url;
      };
      await fetchFileContent(origin, entry, path.join(projectFolder, checkedPath(entry.path)), fetcher, fresh);
      received += 1;
      bytesReceived += entry.size;
      input.onProgress?.({ step: 'files', received, total: files.length });
    });
    if (await pathExists(target)) {
      throw localProjectExists(target);
    }
    await fs.rename(projectFolder, target);
    return { projectName: input.projectName, origin, projectPath: target, tables: manifest.tables.length, rows, files: files.length, bytesReceived };
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

async function readAllRows(client: CloudTransferClient, manifest: ProjectDownloadManifest, onProgress: CloudProjectDownloadInput['onProgress']): Promise<ProjectTableRows[]> {
  const batches: ProjectTableRows[] = [];
  for (const table of manifest.tables) {
    let rows = 0;
    for (let after: number | null = 0; after !== null;) {
      const page = await client.rows(manifest.projectName, table.name, after);
      batches.push({ table: page.table, columns: page.columns, rows: page.rows });
      rows += page.rows.length;
      after = page.nextAfter;
    }
    onProgress?.({ step: 'rows', table: table.name, rows });
  }
  return batches;
}

/** Streams one file to its place in the staged Project, checking its size and SHA-256 on the way. */
async function fetchFileContent(
  origin: string,
  entry: Extract<ProjectDownloadEntry, { kind: 'file' }>,
  destination: string,
  fetcher: typeof fetch,
  freshUrl: () => Promise<string>
): Promise<void> {
  let response = await fetchOrUnreachable(origin, entry.url, fetcher);
  if (response.status === 403) {
    await response.body?.cancel();
    response = await fetchOrUnreachable(origin, await freshUrl(), fetcher);
  }
  if (!response.ok || !response.body) {
    throw await cloudTransferRefusal(response, entry.path);
  }
  const hash = createHash('sha256');
  let size = 0;
  const counting = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      size += chunk.length;
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>), counting, createWriteStream(destination, { flags: 'wx' }));
  if (size !== entry.size || hash.digest('hex') !== entry.sha256) {
    throw fileContentInvalid(entry.path);
  }
}

async function fetchOrUnreachable(origin: string, url: string, fetcher: typeof fetch): Promise<Response> {
  try {
    return await fetcher(url);
  } catch (error) {
    throw cloudTransferUnreachable(origin, error);
  }
}
