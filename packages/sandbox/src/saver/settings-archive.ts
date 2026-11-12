import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { StructuredError } from '@gorenku/studio-diagnostics';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

/**
 * What each account keeps besides its projects: Renku's settings folder, the
 * folder where open Codex panels keep their state, the saved MCP sessions,
 * the current project pointer and Studio's event log.
 */
export interface AccountFolders {
  settings: string;
  panelState: string;
  mcpSessions: string;
  currentProject: string;
  studioEvents: string;
}

type AccountEntryName = keyof AccountFolders;

interface AccountArchive {
  version: 1;
  files: { entry: AccountEntryName; path: string; content: string }[];
}

const FOLDER_ENTRIES: readonly AccountEntryName[] = ['settings', 'panelState', 'mcpSessions'];
const FILE_ENTRIES: readonly AccountEntryName[] = ['currentProject', 'studioEvents'];
const ENTRY_NAMES: readonly AccountEntryName[] = [...FOLDER_ENTRIES, ...FILE_ENTRIES];

/** Everything kept, as one small gzipped archive, plus a digest of its contents. */
export async function packAccountFolders(folders: AccountFolders): Promise<{ archive: Buffer; digest: string }> {
  const files: AccountArchive['files'] = [];
  for (const entry of FOLDER_ENTRIES) {
    for (const relativePath of await listFiles(folders[entry], '')) {
      files.push({ entry, path: relativePath, content: (await fs.readFile(path.join(folders[entry], relativePath))).toString('base64') });
    }
  }
  for (const entry of FILE_ENTRIES) {
    const content = await fs.readFile(folders[entry]).catch(() => null);
    if (content) {
      files.push({ entry, path: '', content: content.toString('base64') });
    }
  }
  const json = JSON.stringify({ version: 1, files } satisfies AccountArchive);
  return { archive: await gzipAsync(json), digest: createHash('sha256').update(json).digest('hex') };
}

export async function unpackAccountFolders(folders: AccountFolders, archive: Buffer): Promise<void> {
  const parsed = JSON.parse((await gunzipAsync(archive)).toString('utf8')) as AccountArchive;
  if (parsed.version !== 1 || !Array.isArray(parsed.files)) {
    throw invalidArchive('The saved account archive is not readable.');
  }
  for (const file of parsed.files) {
    const target = targetFor(folders, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, Buffer.from(file.content, 'base64'));
  }
}

function targetFor(folders: AccountFolders, file: AccountArchive['files'][number]): string {
  if (!ENTRY_NAMES.includes(file.entry)) {
    throw invalidArchive(`The account archive names an unknown entry: ${String(file.entry)}.`);
  }
  if (FILE_ENTRIES.includes(file.entry)) {
    return folders[file.entry];
  }
  const root = path.resolve(folders[file.entry]);
  const target = path.resolve(root, file.path);
  if (!target.startsWith(`${root}${path.sep}`)) {
    throw invalidArchive(`The account archive names a file outside its folders: ${file.path}.`);
  }
  return target;
}

function invalidArchive(message: string): StructuredError {
  return new StructuredError({ code: 'SANDBOX_SETTINGS_ARCHIVE_INVALID', message });
}

async function listFiles(root: string, relative: string): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const childPath = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(root, childPath)));
    } else if (entry.isFile() && !entry.name.endsWith('.writing')) {
      files.push(childPath);
    }
  }
  return files;
}
