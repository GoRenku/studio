import { StructuredError } from '@gorenku/studio-diagnostics';
import type { ProductFileArea } from './product-file-source.js';

export function productFilePathInvalid(area: ProductFileArea, filePath: string): StructuredError {
  return new StructuredError({
    code: 'CORE_PRODUCT_FILE_PATH_INVALID',
    message: `${filePath} does not name a file inside the ${area} files that ship with Renku.`,
    suggestion: 'Name the file by its path inside the area, with / between folders, and without links, . or .. segments.',
  });
}

export function productFilesMissing(area: ProductFileArea, root: string): StructuredError {
  return new StructuredError({
    code: 'CORE_PRODUCT_FILES_MISSING',
    message: `The ${area} files that ship with Renku are missing or unreadable at ${root}.`,
    suggestion: 'Repair or reinstall Renku, then try again.',
  });
}

export function productFilesUnavailable(area: ProductFileArea): StructuredError {
  return new StructuredError({
    code: 'CORE_PRODUCT_FILES_UNAVAILABLE',
    message: `This Renku ships no ${area} files.`,
    suggestion: 'Check whether the area ships before reading it.',
  });
}

/** A Skill file named by a path on a computer, where this Renku has only the Skills it ships. */
export function installedSkillFileUnavailable(filePath: string): StructuredError {
  return new StructuredError({
    code: 'CORE_SKILL_FILE_PATH_UNAVAILABLE',
    message: `${filePath} is a path on a computer, and this Renku reads Skill files only from the Skills it ships.`,
    suggestion: 'Name the file as skill:<skill>/<path>, such as skill:media-producer/references/default-models.json.',
  });
}
