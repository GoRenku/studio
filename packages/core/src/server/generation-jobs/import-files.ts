import type { JsonValue } from '../../client/json.js';
import type { ProjectRelativePath } from '../../client/index.js';
import type { MediaGenerationProvenance } from '../../client/media-generation-review.js';
import { normalizeProjectRelativePath } from '../files/project-relative-paths.js';
import { parseMediaGenerationProvenance } from '../media-generation-review/document.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';

/** A receipt file an import list names: the provider's reply, as the agent wrote it, at a Project-relative path. */
export async function readReceiptFile(files: ProjectFileStore, receiptPath: string): Promise<JsonValue> {
  return await readProjectJsonFile(files, receiptPath, 'CORE_GENERATION_RECEIPT_FILE_INVALID', 'receipt') as JsonValue;
}

/** A provenance file an import list names, at a Project-relative path. */
export async function readProvenanceFile(files: ProjectFileStore, provenancePath: string): Promise<MediaGenerationProvenance> {
  return parseMediaGenerationProvenance(
    await readProjectJsonFile(files, provenancePath, 'CORE_MEDIA_GENERATION_PROVENANCE_INVALID', 'provenance'),
  );
}

async function readProjectJsonFile(files: ProjectFileStore, relativePath: string, code: string, subject: string): Promise<unknown> {
  const unreadable = (reason: string) => new ProjectDataError(code, `The ${subject} file could not be read: ${relativePath}.`, {
    suggestion: `Write the ${subject} as a JSON file inside the Project and name it by its Project-relative path. ${reason}`.trim(),
  });
  let projectRelativePath: ProjectRelativePath;
  try {
    projectRelativePath = normalizeProjectRelativePath(relativePath);
  } catch (error) {
    throw unreadable(error instanceof Error ? error.message : '');
  }
  if (files.stat(projectRelativePath)?.kind !== 'file') {
    throw unreadable('No file is at this path.');
  }
  const text = await files.readText(projectRelativePath);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ProjectDataError(code, `The ${subject} file is not valid JSON: ${relativePath}.`);
  }
}
