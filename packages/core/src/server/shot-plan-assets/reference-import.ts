import fs from 'node:fs';
import path from 'node:path';
import type {
  ImportShotPlanReferenceInput,
  ImportShotPlanReferencesInput,
  ShotPlanReferenceImportReport,
  ShotPlanReferenceListImportReport,
} from '../../client/shot-plan-assets.js';
import type { AssetFile } from '../../client/asset-files.js';
import { normalizeAssetFileMetadata } from '../asset-files/metadata.js';
import { readOwnedAssetFile } from '../asset-files/projection.js';
import { readProjectRecord } from '../database/access/project.js';
import { requireShotPlanRecord, type ShotPlanRecord } from '../database/access/shot-plans/plan-records.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { createRandomIdGenerator } from '../entity-ids.js';
import { checkListItem, throwListIssues } from '../list-item-issues.js';
import { createProjectAssetFileWriteSet, persistProjectAssetFileSync, rollbackProjectAssetFileWriteSetSync } from '../project-asset-files/index.js';
import { assertResolvedPathInsideProject } from '../project-asset-files/path-guards.js';
import { validateProjectReferenceFileInput } from '../project-asset-files/reference-validation.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject } from '../project-operation.js';
import { requirePrevisRevisionForPlan } from '../shot-plan-previs/generation-source.js';
import { shotPlanHasStaging } from '../shot-plan-staging/plan-rules.js';
import { studioShotPlanAssetFilesResourceKey } from '../studio-coordination/resource-keys.js';
import { parseShotPlanReferenceImportList, type ShotPlanReferenceImport } from './reference-import-list.js';

const referenceFormats: Record<string, { kind: ImportShotPlanReferenceInput['mediaKind']; mimeType: string }> = {
  '.png': { kind: 'image', mimeType: 'image/png' },
  '.jpg': { kind: 'image', mimeType: 'image/jpeg' },
  '.jpeg': { kind: 'image', mimeType: 'image/jpeg' },
  '.webp': { kind: 'image', mimeType: 'image/webp' },
  '.gif': { kind: 'image', mimeType: 'image/gif' },
  '.avif': { kind: 'image', mimeType: 'image/avif' },
  '.mp4': { kind: 'video', mimeType: 'video/mp4' },
  '.mov': { kind: 'video', mimeType: 'video/quicktime' },
  '.webm': { kind: 'video', mimeType: 'video/webm' },
  '.m4v': { kind: 'video', mimeType: 'video/mp4' },
  '.wav': { kind: 'audio', mimeType: 'audio/wav' },
  '.mp3': { kind: 'audio', mimeType: 'audio/mpeg' },
  '.m4a': { kind: 'audio', mimeType: 'audio/mp4' },
  '.ogg': { kind: 'audio', mimeType: 'audio/ogg' },
  '.flac': { kind: 'audio', mimeType: 'audio/flac' },
};

interface ShotPlanReferenceContext {
  session: DatabaseSession;
  projectFolder: string;
  plan: ShotPlanRecord;
}

/** A reference whose checks passed, ready to write. */
interface CheckedShotPlanReference {
  sourceProjectRelativePath: string;
  mediaKind: ImportShotPlanReferenceInput['mediaKind'];
  mimeType: string;
  title: string;
  oneLineSummary?: string;
  previsRevisionId?: string;
}

export async function importShotPlanReference(input: ImportShotPlanReferenceInput): Promise<ShotPlanReferenceImportReport> {
  return withProject(input, async ({ session, projectFolder }) => {
    const context = { session, projectFolder, plan: requireShotPlanRecord(session, input.shotPlanId) };
    const [assetFile] = writeShotPlanReferences(context, [await checkShotPlanReference(context, input)]);
    return { valid: true, assetFile: assetFile!, ...referenceReportBase(context) };
  });
}

/**
 * Registers a `ShotPlanReferenceImportList` for one Shot Plan: every
 * reference is checked first, every issue is reported at once, and then all
 * of them are written together, or none.
 */
export async function importShotPlanReferences(input: ImportShotPlanReferencesInput): Promise<ShotPlanReferenceListImportReport> {
  return withProject(input, async ({ session, projectFolder }) => {
    const context = { session, projectFolder, plan: requireShotPlanRecord(session, input.shotPlanId) };
    const list = parseShotPlanReferenceImportList(input.document);
    const issues = [...list.issues];
    const checked: CheckedShotPlanReference[] = [];
    for (const [index, reference] of list.references.entries()) {
      if (!reference) {
        continue;
      }
      const result = await checkListItem(['references', String(index)], () => checkShotPlanReference(context, reference));
      if (result.ok) {
        checked.push(result.value);
      } else {
        issues.push(...result.issues);
      }
    }
    throwListIssues('CORE_SHOT_PLAN_REFERENCE_LIST_INVALID', 'The reference list', issues);
    return { valid: true, assetFiles: writeShotPlanReferences(context, checked), ...referenceReportBase(context) };
  });
}

async function checkShotPlanReference(
  { session, projectFolder, plan }: ShotPlanReferenceContext,
  input: ShotPlanReferenceImport,
): Promise<CheckedShotPlanReference> {
  if (typeof input.title !== 'string' || !input.title.trim()
    || typeof input.sourceProjectRelativePath !== 'string') {
    throw new ProjectDataError('CORE_SHOT_PLAN_REFERENCE_INVALID', 'Reference import requires a title and source path.');
  }
  // A staging plan keeps plan images, such as image cards, before its first revision.
  if (plan.type === 'previs' && !input.previsRevisionId && !shotPlanHasStaging(session, plan.id)) {
    throw new ProjectDataError('CORE_PREVIS_GENERATION_SOURCE_INVALID', 'A Previs reference requires the exact revision.');
  }
  const revisionId = input.previsRevisionId === undefined ? undefined
    : requirePrevisRevisionForPlan(session, plan.id, input.previsRevisionId);
  const format = referenceFormats[path.extname(input.sourceProjectRelativePath).toLowerCase()];
  if (!format || format.kind !== input.mediaKind) {
    throw new ProjectDataError('CORE_SHOT_PLAN_REFERENCE_MEDIA_INVALID', 'Reference file extension must match the supplied image, video, or audio kind.');
  }
  const metadata = normalizeAssetFileMetadata({ oneLineSummary: input.summary });
  const source = await validateProjectReferenceFileInput({ projectFolder, projectRelativePath: input.sourceProjectRelativePath });
  assertResolvedPathInsideProject(fs.realpathSync(projectFolder), fs.realpathSync(source.absolutePath));
  return {
    sourceProjectRelativePath: source.projectRelativePath,
    mediaKind: input.mediaKind,
    mimeType: format.mimeType,
    title: input.title.trim(),
    oneLineSummary: metadata.oneLineSummary ?? undefined,
    previsRevisionId: revisionId,
  };
}

/** Writes checked references in one transaction; a failure leaves no file and no row behind. */
function writeShotPlanReferences(
  { session, projectFolder, plan }: ShotPlanReferenceContext,
  references: CheckedShotPlanReference[],
): AssetFile[] {
  const ids = createRandomIdGenerator();
  const now = new Date().toISOString();
  const assetFileIds = references.map(() => ids.next('asset_file'));
  const writeSet = createProjectAssetFileWriteSet({ projectFolder });
  try {
    session.db.transaction((tx) => {
      const current = { ...session, db: tx };
      references.forEach((reference, index) => {
        persistProjectAssetFileSync({
          owner: { kind: 'project' },
          assetFileMetadata: {
            type: 'shot_plan_video_reference',
            title: reference.title,
            oneLineSummary: reference.oneLineSummary,
            origin: 'external',
            authoredFromShotPlanId: plan.id,
            previsRevisionId: reference.previsRevisionId
          },
          session: current, projectFolder, writeSet, assetFileId: assetFileIds[index]!,
          sourceProjectRelativePath: reference.sourceProjectRelativePath,
          destination: { kind: 'shotPlan.videoReference', shotPlanId: plan.id, role: 'reference' },
          namingMode: { kind: 'external' }, mediaKind: reference.mediaKind,
          mimeType: reference.mimeType, now,
        });
      });
    });
    writeSet.markCommitted();
  } catch (error) {
    rollbackProjectAssetFileWriteSetSync(writeSet);
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw new ProjectDataError('CORE_SHOT_PLAN_REFERENCE_IMPORT_FAILED', `Reference import failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return assetFileIds.map((assetFileId) => {
    const assetFile = readOwnedAssetFile(session, { owner: { kind: 'project' }, assetFileId });
    if (!assetFile) {
      throw new ProjectDataError('CORE_SHOT_PLAN_REFERENCE_IMPORT_FAILED', 'Imported reference could not be read.');
    }
    return assetFile;
  });
}

function referenceReportBase({ session, projectFolder, plan }: ShotPlanReferenceContext) {
  const project = readProjectRecord(session);
  if (!project) {
    throw new ProjectDataError('PROJECT_DATA021', 'Project database has no Project row.');
  }
  return {
    resourceKeys: [studioShotPlanAssetFilesResourceKey(plan.id)],
    project: { projectName: project.projectName, id: project.id, projectFolder },
  };
}
