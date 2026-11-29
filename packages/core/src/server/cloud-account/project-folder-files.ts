import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectRelativePath } from '../../client/index.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { PROJECT_TRANSFER_EXCLUDED_FOLDERS, type ProjectTransferEntry } from './project-transfer-protocol.js';

/** A file of the Project folder on this computer, with where its bytes are. */
export type LocalTransferEntry =
  | Extract<ProjectTransferEntry, { kind: 'folder' }>
  | (Extract<ProjectTransferEntry, { kind: 'file' }> & { absolutePath: string });

/** The SHA-256 of a file on this computer, read as a stream. */
export async function sha256OfFile(absolutePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(absolutePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

/**
 * Every folder and file of the Project folder that a transfer brings,
 * through the Project's file store, so no path passes through a symbolic
 * link; `.renku/` (the database, which travels as rows) and `tmp/` stay.
 * Each file gets its SHA-256.
 */
export async function listProjectTransferEntries(projectFolder: string, files: ProjectFileStore): Promise<LocalTransferEntry[]> {
  const topLevel = (await fs.readdir(projectFolder)).filter((name) => !PROJECT_TRANSFER_EXCLUDED_FOLDERS.includes(name)).sort();
  const listed = topLevel.flatMap((name) => {
    const projectPath = name as ProjectRelativePath;
    const stat = files.stat(projectPath);
    if (!stat) {
      return [];
    }
    const self = { path: projectPath, ...stat };
    return stat.kind === 'folder' ? [self, ...files.list(projectPath, { recursive: true })] : [self];
  });
  const entries: LocalTransferEntry[] = [];
  for (const entry of listed) {
    if (entry.kind === 'folder') {
      entries.push({ kind: 'folder', path: entry.path, modifiedMs: Math.round(entry.modifiedMs) });
      continue;
    }
    const delivery = files.deliver(entry.path);
    if (delivery.kind !== 'localFile') {
      throw new StructuredError({ code: 'CORE_CLOUD_TRANSFER_LOCAL_ONLY', message: `${entry.path} is not a file on this computer; renku cloud upload sends Projects from a computer.` });
    }
    entries.push({
      kind: 'file',
      path: entry.path,
      modifiedMs: Math.round(entry.modifiedMs),
      size: entry.size,
      sha256: await sha256OfFile(delivery.absolutePath),
      absolutePath: delivery.absolutePath,
    });
  }
  return entries;
}

/** Runs `work` on each item, at most `limit` at a time, in order of start. */
export async function forEachLimited<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next]!;
      next += 1;
      await work(item);
    }
  });
  await Promise.all(workers);
}
