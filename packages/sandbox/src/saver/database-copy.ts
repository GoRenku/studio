import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import Database from 'better-sqlite3';
import { resolveProjectDatabasePath } from '@gorenku/studio-core/server';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

export interface DatabaseCopy {
  gzipped: Buffer;
  /** Digest of the uncompressed copy, to tell whether anything changed. */
  digest: string;
}

/** A consistent copy of a live project database through SQLite's own backup, then gzip. */
export async function copyProjectDatabase(projectFolder: string): Promise<DatabaseCopy> {
  const copyPath = path.join(os.tmpdir(), `renku-database-copy-${randomUUID()}.sqlite`);
  await backupProjectDatabase(projectFolder, copyPath);
  try {
    const bytes = await fs.readFile(copyPath);
    return { gzipped: await gzipAsync(bytes), digest: createHash('sha256').update(bytes).digest('hex') };
  } finally {
    await fs.rm(copyPath, { force: true });
  }
}

/** Writes a consistent copy of a live project database to `copyPath`, through SQLite's own backup. */
export async function backupProjectDatabase(projectFolder: string, copyPath: string): Promise<void> {
  const database = new Database(resolveProjectDatabasePath(projectFolder), { readonly: true, fileMustExist: true });
  try {
    await database.backup(copyPath);
  } finally {
    database.close();
  }
}

/** Puts a saved database copy in place before Studio or any command opens the project. */
export async function writeProjectDatabase(projectFolder: string, gzipped: Buffer): Promise<string> {
  const target = resolveProjectDatabasePath(projectFolder);
  const bytes = await gunzipAsync(gzipped);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const staging = `${target}.restoring`;
  await fs.writeFile(staging, bytes);
  await fs.rename(staging, target);
  return createHash('sha256').update(bytes).digest('hex');
}
