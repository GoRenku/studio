import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';

/** How a command or panel names a file of a Skill that ships with Renku: `skill:<skill>/<path>`. */
export const SKILL_FILE_REFERENCE_PREFIX = 'skill:';

/**
 * Where a Skill file that a command or panel accepts is. `skill:<skill>/<path>`
 * names a file of the Skills that ship with this Renku, inside their
 * `skills/<skill>` folder. Any other value is the path of a file of a Skill
 * an AI app installed on this computer.
 */
export type SkillFileLocation =
  | { kind: 'shipped'; reference: string; skillsPath: string }
  | { kind: 'installed'; filePath: string };

export function readSkillFileLocation(value: string): SkillFileLocation {
  if (!value.startsWith(SKILL_FILE_REFERENCE_PREFIX)) {
    return { kind: 'installed', filePath: value };
  }
  const { skill, relativePath } = parseSkillFileReference(value);
  const skillFolder = `skills/${skill}`;
  const skillsPath = path.posix.normalize(path.posix.join(skillFolder, relativePath)).replace(/\/+$/, '');
  if (path.posix.isAbsolute(relativePath) || path.win32.isAbsolute(relativePath) || !skillsPath.startsWith(`${skillFolder}/`)) {
    throw outsideSkill(value);
  }
  return { kind: 'shipped', reference: value, skillsPath };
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

/** A reference to a shipped Skill file, where this Renku ships no Skills. */
export function skillReferenceUnavailable(value: string): StructuredError {
  return new StructuredError({
    code: 'CORE_SKILL_REFERENCE_UNAVAILABLE',
    message: `${value} names a file of the Skills that ship with Renku, but this Renku ships no Skills (RENKU_SKILLS_ROOT is not set).`,
    suggestion: 'Pass the file\'s path on this computer instead of a skill: reference.',
  });
}

export function skillReferenceNotFound(value: string): StructuredError {
  return new StructuredError({
    code: 'CORE_SKILL_REFERENCE_NOT_FOUND',
    message: `The bundled skills have no file ${value}.`,
    suggestion: 'Check the skill name and the path inside the skill.',
  });
}

function outsideSkill(value: string): StructuredError {
  return new StructuredError({
    code: 'CORE_SKILL_REFERENCE_OUTSIDE_SKILL',
    message: `${value} reaches outside its skill's folder.`,
    suggestion: 'Name a file inside the skill, such as skill:media-producer/references/default-models.json.',
  });
}
