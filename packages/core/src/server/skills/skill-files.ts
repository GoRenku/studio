import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolveSkillFileReference } from './skill-file-reference.js';

/** The text of a Skill's file at a path on this computer, such as a linked Default Model List. */
export async function readSkillFileText(file: string): Promise<string> {
  return await fs.readFile(file, 'utf8');
}

/** A Skill's file read with a size bound; the caller decides what a refusal means. */
export type BoundedSkillFile =
  | { kind: 'file'; realPath: string; bytes: Buffer }
  | { kind: 'notAFile'; realPath: string }
  | { kind: 'tooLarge'; realPath: string };

/**
 * The bytes of a Skill's file named by a path or a `skill:` reference.
 * Read-only Skill files may live beneath symlinked installation folders, so
 * the file is read at its real path.
 */
export async function readBoundedSkillFile(reference: string, maxBytes: number): Promise<BoundedSkillFile> {
  const realPath = await fs.realpath(await resolveSkillFileReference(reference));
  if (!(await fs.lstat(realPath)).isFile()) {
    return { kind: 'notAFile', realPath };
  }
  const handle = await fs.open(realPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      return { kind: 'notAFile', realPath };
    }
    if (stats.size > maxBytes) {
      return { kind: 'tooLarge', realPath };
    }
    const bytes = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) {
        break;
      }
      offset += bytesRead;
    }
    return offset > maxBytes ? { kind: 'tooLarge', realPath } : { kind: 'file', realPath, bytes: bytes.subarray(0, offset) };
  } finally {
    await handle.close();
  }
}
