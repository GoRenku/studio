import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CloudAgent } from './cloud-agent.js';
import type { ProjectLocation } from './parity.js';

/** One renku_upload entry's answer. */
export interface UploadStatus {
  path: string;
  status: 'waiting' | 'arrived';
  uploadUrl?: string;
  expiresAt?: string;
}

/** A file on the agent's computer to bring into the project. */
export interface LocalUpload {
  file: string;
  folder?: string;
  unpack?: boolean;
}

/**
 * The agent's way to bring its own files in: one renku_upload call for all
 * of them, then every file sent to its link, as one curl with a -T per file
 * does. Each file is checked to have been accepted.
 */
export async function uploadLocalFiles(agent: CloudAgent, uploads: readonly LocalUpload[]): Promise<UploadStatus[]> {
  const entries = [];
  for (const upload of uploads) {
    entries.push({ fileName: path.basename(upload.file), size: (await fs.stat(upload.file)).size, ...(upload.folder ? { folder: upload.folder } : {}), ...(upload.unpack ? { unpack: true } : {}) });
  }
  const { uploads: statuses } = await agent.call<{ uploads: UploadStatus[] }>('renku_upload', { uploads: entries });
  for (const [index, upload] of uploads.entries()) {
    const sent = await fetch(statuses[index]!.uploadUrl!, { method: 'PUT', body: await fs.readFile(upload.file) });
    if (sent.status !== 201) {
      throw new Error(`Sending ${upload.file} answered ${sent.status}: ${await sent.text()}`);
    }
  }
  return statuses;
}

/** A link's bytes, as curl downloads them; with `range`, only those bytes. */
export async function fetchBytes(url: string, range?: string): Promise<Buffer> {
  const response = await fetch(url, range ? { headers: { Range: range } } : {});
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}: ${await response.text()}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/** Puts a file at a project-relative path, as the agent's files sit in a local project. */
export async function placeFile(project: ProjectLocation, relativePath: string, source: string): Promise<void> {
  const target = path.join(project.projectFolder, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.copyFile(source, target);
}

/** Packs a folder's contents into a .tar the way an agent does: `tar -cf <archive> -C <folder> .`; `-z` for a .tar.gz. */
export function packFolderContents(folder: string, archive: string): void {
  execFileSync('tar', [archive.endsWith('.gz') ? '-czf' : '-cf', archive, '-C', folder, '.']);
}

/** Adds a member to a .tar exactly as named, such as ../outside.txt or an absolute path; tar runs in `cwd`. */
export function appendTarMember(archive: string, cwd: string, member: string): void {
  execFileSync('tar', ['-rPf', archive, member], { cwd });
}

/** Every regular file under a folder, by path relative to it, with its bytes. */
export async function readFolderFiles(folder: string): Promise<Map<string, Buffer>> {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true });
  const files = new Map<string, Buffer>();
  for (const entry of entries.filter((candidate) => candidate.isFile())) {
    const absolute = path.join(entry.parentPath, entry.name);
    files.set(path.relative(folder, absolute).split(path.sep).join('/'), await fs.readFile(absolute));
  }
  return new Map([...files].sort(([left], [right]) => left.localeCompare(right)));
}
