import { createDiagnosticError, isStructuredError } from '@gorenku/studio-diagnostics';
import type { MediaImportListReport } from '../../client/generation-jobs.js';
import { isMediaPurpose, MEDIA_PURPOSE_OUTPUT_MEDIA_KINDS } from '../../client/media-attachments.js';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { readProjectRecord } from '../database/access/project.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import type { ProjectIdGenerator } from '../entity-ids.js';
import { readProvenanceFile, readReceiptFile } from '../generation-jobs/import-files.js';
import { resolveImportedMediaSource, withGenerationJobImports } from '../generation-jobs/imports.js';
import { checkListItem, throwListIssues } from '../list-item-issues.js';
import { removeCopiedProjectAssetFile, validateProjectReferenceFileInput } from '../project-asset-files/index.js';
import { ProjectDataError } from '../project-data-error.js';
import type { ProjectFileStore } from '../project-files/project-file-store.js';
import { withProject } from '../project-operation.js';
import { parseDialogueTurnRangeText } from '../shot-plan-dialogue-audio/validation.js';
import { attachGenerationMedia, type AttachGenerationMediaInput, type GenerationMediaAttachmentReport } from './attachments.js';
import { parseMediaImportList, type MediaImportListEntry } from './media-import-list-document.js';
import { parseMediaTargetText } from './media-target-text.js';
import type { ProviderCatalog } from '../provider-catalog/contracts.js';

const CODE = 'CORE_MEDIA_IMPORT_LIST_INVALID';

/** One import whose checks passed, in the single import's terms. */
interface CheckedMediaImport {
  attachment: AttachGenerationMediaInput;
  generationJobId: string | null;
}

/**
 * Imports every entry of a `mediaImportList`: each entry is checked as a
 * single import is (its target, source, recorded job and receipt or its
 * provenance), every issue is reported at once, and then all are written in
 * one transaction, or none.
 */
export async function importMediaList(input: RenkuConfigPathOptions & {
  projectName?: string;
  document: unknown;
  idGenerator: ProjectIdGenerator;
  providerCatalog: ProviderCatalog;
}): Promise<MediaImportListReport> {
  return withProject(input, async ({ session, projectFolder, files }) => {
    const list = parseMediaImportList(input.document);
    const issues = [...list.issues];
    const checked: CheckedMediaImport[] = [];
    for (const [index, entry] of list.imports.entries()) {
      if (!entry) {
        continue;
      }
      const result = await checkListItem(['imports', String(index)], () => checkMediaImport({ session, files, providerCatalog: input.providerCatalog }, entry));
      if (result.ok) {
        checked.push(result.value);
      } else {
        issues.push(...result.issues);
      }
    }
    throwListIssues(CODE, 'The import list', issues);
    const reports = writeMediaImports({ session, projectFolder, files, idGenerator: input.idGenerator, providerCatalog: input.providerCatalog }, checked);
    const project = readProjectRecord(session);
    if (!project) {
      throw new ProjectDataError('PROJECT_DATA021', 'Project database has no Project row.');
    }
    return {
      valid: true,
      warnings: [],
      project: { projectName: project.projectName, id: project.id, projectFolder },
      imports: reports.map((report, index) => ({
        purpose: report.purpose,
        target: report.target,
        assetFile: report.assetFile,
        generationJobId: checked[index]!.generationJobId,
      })),
      resourceKeys: [...new Set(reports.flatMap((report) => report.resourceKeys))],
    };
  });
}

async function checkMediaImport(
  context: { session: DatabaseSession; files: ProjectFileStore; providerCatalog: ProviderCatalog },
  entry: MediaImportListEntry,
): Promise<CheckedMediaImport> {
  if (!isMediaPurpose(entry.purpose)) {
    throw new ProjectDataError(CODE, `Unknown media purpose: ${entry.purpose}.`);
  }
  if (entry.purpose === 'scene.storyboard-sheet') {
    throw new ProjectDataError(CODE, 'Scene storyboard images import with their own list: media import --purpose scene.storyboard-sheet --file <list>.');
  }
  const purpose = entry.purpose;
  const target = parseMediaTargetText(purpose, entry.target);
  const source = validateProjectReferenceFileInput({ files: context.files, projectRelativePath: entry.source });
  const resolved = await resolveImportedMediaSource({
    ...context,
    source: {
      ...(entry.provenance === undefined ? {} : { generationProvenance: await readProvenanceFile(context.files, entry.provenance) }),
      ...(entry.job === undefined ? {} : { generationJob: { jobId: entry.job, receipt: await readReceiptFile(context.files, entry.receipt!) } }),
    },
  });
  const mediaKind = MEDIA_PURPOSE_OUTPUT_MEDIA_KINDS[purpose];
  if (resolved.generationProvenance && resolved.generationProvenance.mediaKind !== mediaKind) {
    throw new ProjectDataError(
      'CORE_MEDIA_GENERATION_PROVENANCE_INVALID',
      `Provenance media kind ${resolved.generationProvenance.mediaKind} does not match the ${mediaKind} ${purpose} imports.`,
    );
  }
  return {
    attachment: {
      purpose,
      target,
      sourceProjectRelativePath: source.projectRelativePath,
      ...(entry.title === undefined ? {} : { title: entry.title }),
      ...assetFileMetadata(entry),
      ...(resolved.generationProvenance ? { generationProvenance: resolved.generationProvenance } : {}),
      ...(entry.select === undefined ? {} : { select: entry.select }),
      ...(purpose === 'shot-plan.dialogue-audio' ? { turnRange: parseDialogueTurnRangeText(entry.turns) } : {}),
      ...(entry.castingModel === undefined ? {} : { castingModelKey: entry.castingModel }),
    },
    generationJobId: resolved.generationJobId ?? null,
  };
}

function assetFileMetadata(entry: MediaImportListEntry): Pick<AttachGenerationMediaInput, 'assetFileMetadata'> {
  if (entry.summary === undefined && entry.referenceName === undefined) {
    return {};
  }
  return {
    assetFileMetadata: {
      ...(entry.summary === undefined ? {} : { oneLineSummary: entry.summary }),
      ...(entry.referenceName === undefined ? {} : { referenceName: entry.referenceName }),
    },
  };
}

/**
 * Writes the checked imports in one transaction with their jobs. When an
 * import fails there, the transaction leaves no rows, and the files the
 * earlier imports copied are removed, so nothing of the list is left behind.
 */
function writeMediaImports(
  context: { session: DatabaseSession; projectFolder: string; files: ProjectFileStore; idGenerator: ProjectIdGenerator; providerCatalog: ProviderCatalog },
  checked: readonly CheckedMediaImport[],
): GenerationMediaAttachmentReport[] {
  const written: GenerationMediaAttachmentReport[] = [];
  const jobIds = checked.flatMap((item) => item.generationJobId === null ? [] : [item.generationJobId]);
  try {
    withGenerationJobImports(context.session, jobIds, (session) => {
      for (const [index, item] of checked.entries()) {
        written.push(attachListedMedia({ ...context, session }, item, index));
      }
    });
    return written;
  } catch (error) {
    for (const report of written) {
      removeCopiedProjectAssetFile(context.files, report.assetFile.projectRelativePath);
    }
    throw error;
  }
}

function attachListedMedia(
  context: { session: DatabaseSession; projectFolder: string; files: ProjectFileStore; idGenerator: ProjectIdGenerator; providerCatalog: ProviderCatalog },
  item: CheckedMediaImport,
  index: number,
): GenerationMediaAttachmentReport {
  try {
    return attachGenerationMedia({ ...item.attachment, ...context });
  } catch (error) {
    if (!isStructuredError(error)) {
      throw error;
    }
    throw new ProjectDataError(CODE, `Import ${index} could not be written; nothing from the list was written.`, {
      issues: [createDiagnosticError(error.code, error.message, { path: ['imports', String(index)] }, error.suggestion)],
      suggestion: error.suggestion,
    });
  }
}
