import path from 'node:path';
import type { ProjectRelativePath } from '../../../client/index.js';

const FACE_MASKED_SUFFIX = '.face-masked';

export function faceMaskedPathFor(sourcePath: ProjectRelativePath): ProjectRelativePath | null {
  if (faceMaskedSourcePath(sourcePath) !== null) {
    return null;
  }
  const { dir, name, ext } = path.posix.parse(sourcePath);
  if (!name || !ext) {
    return null;
  }
  return path.posix.join(dir, `${name}${FACE_MASKED_SUFFIX}${ext}`) as ProjectRelativePath;
}

export function faceMaskedSourcePath(projectRelativePath: ProjectRelativePath): ProjectRelativePath | null {
  const { dir, name, ext } = path.posix.parse(projectRelativePath);
  if (!ext || !name.endsWith(FACE_MASKED_SUFFIX)) {
    return null;
  }
  const sourceName = name.slice(0, -FACE_MASKED_SUFFIX.length);
  if (!sourceName) {
    return null;
  }
  return path.posix.join(dir, `${sourceName}${ext}`) as ProjectRelativePath;
}
