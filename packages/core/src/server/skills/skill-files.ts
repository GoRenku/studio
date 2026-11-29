import { currentCoreHost } from '../core-host/core-host.js';
import { readSkillFileLocation, skillReferenceNotFound, skillReferenceUnavailable } from './skill-file-reference.js';

/**
 * A Skill's file read with a size bound; the caller decides what a refusal
 * means. `location` names the file in messages: the real path of an
 * installed Skill's file, or the `skill:` reference of a shipped one.
 */
export type BoundedSkillFile =
  | { kind: 'file'; location: string; text: string }
  | { kind: 'notAFile'; location: string }
  | { kind: 'tooLarge'; location: string };

/**
 * The text of a Skill's file named by a path on this computer or a `skill:`
 * reference, read through the files that ship with Renku.
 */
export async function readBoundedSkillFile(reference: string, maxBytes: number): Promise<BoundedSkillFile> {
  const productFiles = currentCoreHost().productFiles;
  const location = readSkillFileLocation(reference);
  if (location.kind === 'installed') {
    const installed = await productFiles.readInstalledSkillFile(location.filePath, maxBytes);
    return installed.kind === 'file'
      ? { kind: 'file', location: installed.realPath, text: installed.text }
      : { kind: installed.kind, location: installed.realPath };
  }
  if (!productFiles.ships('skills')) {
    throw skillReferenceUnavailable(reference);
  }
  const text = await productFiles.readText('skills', location.skillsPath);
  if (text === null) {
    throw skillReferenceNotFound(reference);
  }
  return Buffer.byteLength(text, 'utf8') > maxBytes
    ? { kind: 'tooLarge', location: reference }
    : { kind: 'file', location: reference, text };
}
