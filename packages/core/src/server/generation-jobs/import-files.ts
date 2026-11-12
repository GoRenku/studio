import fs from 'node:fs/promises';
import path from 'node:path';
import type { JsonValue } from '../../client/json.js';
import type { MediaGenerationProvenance } from '../../client/media-generation-review.js';
import { normalizeProjectRelativePath, resolveProjectRelativePath } from '../files/project-relative-paths.js';
import { parseMediaGenerationProvenance } from '../media-generation-review/document.js';
import { ProjectDataError } from '../project-data-error.js';

/** A receipt file an import list names: the provider's reply, as the agent wrote it, at a Project-relative path. */
export async function readReceiptFile(projectFolder: string, receiptPath: string): Promise<JsonValue> {
  return await readProjectJsonFile(projectFolder, receiptPath, 'CORE_GENERATION_RECEIPT_FILE_INVALID', 'receipt') as JsonValue;
}

/** A provenance file an import list names, at a Project-relative path. */
export async function readProvenanceFile(projectFolder: string, provenancePath: string): Promise<MediaGenerationProvenance> {
  return parseMediaGenerationProvenance(
    await readProjectJsonFile(projectFolder, provenancePath, 'CORE_MEDIA_GENERATION_PROVENANCE_INVALID', 'provenance'),
  );
}

async function readProjectJsonFile(projectFolder: string, relativePath: string, code: string, subject: string): Promise<unknown> {
  let text: string;
  try {
    const projectRelativePath = normalizeProjectRelativePath(relativePath);
    const root = await fs.realpath(projectFolder);
    const absolutePath = await fs.realpath(resolveProjectRelativePath(projectFolder, projectRelativePath));
    const relative = path.relative(root, absolutePath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('The file is outside the Project.');
    }
    text = await fs.readFile(absolutePath, 'utf8');
  } catch (error) {
    throw new ProjectDataError(code, `The ${subject} file could not be read: ${relativePath}.`, {
      suggestion: `Write the ${subject} as a JSON file inside the Project and name it by its Project-relative path. ${error instanceof Error ? error.message : ''}`.trim(),
    });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ProjectDataError(code, `The ${subject} file is not valid JSON: ${relativePath}.`);
  }
}
