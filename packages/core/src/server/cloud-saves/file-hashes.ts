import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';

/** A regular file inside a project, with a project-relative forward-slash path. */
export interface ScannedFile {
  path: string;
  size: number;
  modifiedMs: number;
}

export async function hashFile(absolutePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(absolutePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

/** Remembers hashes by path, size and modification time so unchanged files are not read again. */
export class FileHashCache {
  private readonly hashes = new Map<string, string>();

  async hashOf(folder: string, file: ScannedFile): Promise<string> {
    const key = signature(file);
    const known = this.hashes.get(key);
    if (known) {
      return known;
    }
    const hash = await hashFile(path.join(folder, file.path));
    this.hashes.set(key, hash);
    return hash;
  }

  remember(file: ScannedFile, hash: string): void {
    this.hashes.set(signature(file), hash);
  }
}

function signature(file: ScannedFile): string {
  return `${file.path}\u0000${file.size}\u0000${Math.trunc(file.modifiedMs)}`;
}
