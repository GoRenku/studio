import fs from 'node:fs/promises';
import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';

/** How a command or panel names a file of a bundled Renku skill: `skill:<skill>/<path>`. */
export const SKILL_FILE_REFERENCE_PREFIX = 'skill:';

/**
 * Resolves a file a command or panel accepts. `skill:<skill>/<path>` names a
 * file of a skill bundled under `RENKU_SKILLS_ROOT` (its `skills/<skill>`
 * folder) and resolves to that file's real path, which must stay inside the
 * skill's folder. Any other value is a plain path and is returned as given.
 */
export async function resolveSkillFileReference(
  value: string,
  skillsRoot: string | undefined = process.env.RENKU_SKILLS_ROOT,
): Promise<string> {
  if (!value.startsWith(SKILL_FILE_REFERENCE_PREFIX)) {
    return value;
  }
  if (!skillsRoot) {
    throw new StructuredError({
      code: 'CORE_SKILL_REFERENCE_UNAVAILABLE',
      message: `${value} names a bundled skill file, but this Renku has no bundled skills (RENKU_SKILLS_ROOT is not set).`,
      suggestion: 'Pass the file\'s path on this computer instead of a skill: reference.',
    });
  }
  const { skill, relativePath } = parseSkillFileReference(value);
  const skillsFolder = path.resolve(skillsRoot, 'skills');
  const skillFolder = path.join(skillsFolder, skill);
  if (path.isAbsolute(relativePath) || !isInside(skillFolder, path.resolve(skillFolder, relativePath))) {
    throw outsideSkill(value);
  }
  const realSkillFolder = await realPath(skillFolder, value);
  const realFile = await realPath(path.resolve(skillFolder, relativePath), value);
  if (!isInside(realSkillFolder, realFile)) {
    throw outsideSkill(value);
  }
  if (!(await fs.stat(realFile)).isFile()) {
    throw notFound(value);
  }
  return realFile;
}

function parseSkillFileReference(value: string): { skill: string; relativePath: string } {
  const reference = value.slice(SKILL_FILE_REFERENCE_PREFIX.length);
  const separator = reference.indexOf('/');
  const skill = separator === -1 ? reference : reference.slice(0, separator);
  const relativePath = separator === -1 ? '' : reference.slice(separator + 1);
  if (skill === '.' || skill === '..') {
    throw outsideSkill(value);
  }
  if (!skill || !relativePath) {
    throw new StructuredError({
      code: 'CORE_SKILL_REFERENCE_INVALID',
      message: `${value} is not a skill file reference.`,
      suggestion: 'Write skill:<skill>/<path>, such as skill:media-producer/references/default-models.json.',
    });
  }
  return { skill, relativePath };
}

async function realPath(file: string, value: string): Promise<string> {
  try {
    return await fs.realpath(file);
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      throw notFound(value);
    }
    throw error;
  }
}

function isInside(folder: string, file: string): boolean {
  return file.startsWith(`${folder}${path.sep}`);
}

function outsideSkill(value: string): StructuredError {
  return new StructuredError({
    code: 'CORE_SKILL_REFERENCE_OUTSIDE_SKILL',
    message: `${value} reaches outside its skill's folder.`,
    suggestion: 'Name a file inside the skill, such as skill:media-producer/references/default-models.json.',
  });
}

function notFound(value: string): StructuredError {
  return new StructuredError({
    code: 'CORE_SKILL_REFERENCE_NOT_FOUND',
    message: `The bundled skills have no file ${value}.`,
    suggestion: 'Check the skill name and the path inside the skill.',
  });
}
