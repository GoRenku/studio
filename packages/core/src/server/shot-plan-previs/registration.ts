import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { validatePrevisPlayback } from './timeline.js';
import { and, eq } from 'drizzle-orm';
import type { ReadShotPlanPrevisRevisionsInput, RegisterShotPlanPrevisInput, ShotPlanPrevisReport } from '../../client/shot-plan-previs.js';
import { hashFileSync } from '../project-asset-files/file-operations.js';
import { inspectPrevisSource } from '../project-asset-files/previs-sources.js';
import { validateProjectReferenceFileInput } from '../project-asset-files/reference-validation.js';
import { assertResolvedPathInsideProject } from '../project-asset-files/path-guards.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject } from '../project-operation.js';
import { shotPlanPrevisRevisions } from '../schema/shot-plan-previs.js';
import { projectShotPlanPrevis } from './projection.js';
import { writePrevisRevision } from './revision-writer.js';
import { shotPlanHasStaging } from '../shot-plan-staging/plan-rules.js';

export async function readShotPlanPrevis(input: ReadShotPlanPrevisRevisionsInput) {
  return withProject(input, ({ session, projectFolder }) => projectShotPlanPrevis(session, projectFolder, input.shotPlanId, input.revision));
}

export async function registerShotPlanPrevis(input: RegisterShotPlanPrevisInput) {
  return withProject(input, async ({ session, projectFolder }) => {
    if (typeof input.sourceDirectory !== 'string' || typeof input.renderPath !== 'string'
      || (input.title !== undefined && typeof input.title !== 'string')) {
      throw new ProjectDataError('CORE_PREVIS_REGISTRATION_INVALID', 'Registration requires sourceDirectory and renderPath strings, with an optional title.');
    }
    projectShotPlanPrevis(session, projectFolder, input.shotPlanId);
    if (shotPlanHasStaging(session, input.shotPlanId)) {
      throw new ProjectDataError('CORE_PREVIS_STAGING_PLAN', 'This Previs plan is staged in Studio; its revisions come only from its staging.', {
        suggestion: 'Record the staging with `renku shot-plan staging record`, or register the script render in a new Previs plan.',
      });
    }
    if (path.extname(input.renderPath).toLowerCase() !== '.mp4') {
      throw new ProjectDataError('CORE_PREVIS_RENDER_INVALID', 'A completed Previs render must be an MP4 file.');
    }
    const render = await validateProjectReferenceFileInput({
      projectFolder, projectRelativePath: input.renderPath, mediaKind: 'video',
    });
    assertResolvedPathInsideProject(fs.realpathSync(projectFolder), fs.realpathSync(render.absolutePath));
    const source = inspectPrevisSource(projectFolder, input.sourceDirectory);
    const playbackFile = source.files.find((file) => file.relativePath === 'playback.json');
    if (playbackFile) {
      let bytes: Buffer;
      try { bytes = fs.readFileSync(playbackFile.absolutePath); }
      catch { throw new ProjectDataError('CORE_PREVIS_SOURCE_CHANGED', 'Timeline became unavailable during validation.'); }
      let value: unknown;
      try { value = JSON.parse(bytes.toString('utf8')); }
      catch { throw new ProjectDataError('CORE_PREVIS_PLAYBACK_INVALID', 'Previs timeline must be valid JSON.'); }
      validatePrevisPlayback(value);
      if (createHash('sha256').update(bytes).digest('hex') !== playbackFile.hash) {
        throw new ProjectDataError('CORE_PREVIS_SOURCE_CHANGED', 'Timeline changed during validation.');
      }
    }
    const renderHash = hashFileSync(render.absolutePath);
    const identical = session.db.select().from(shotPlanPrevisRevisions).where(and(
      eq(shotPlanPrevisRevisions.shotPlanId, input.shotPlanId),
      eq(shotPlanPrevisRevisions.sourceHash, source.hash),
      eq(shotPlanPrevisRevisions.renderHash, renderHash),
    )).get();
    if (identical) {
      const report = projectShotPlanPrevis(session, projectFolder, input.shotPlanId);
      await validatePrevisRetryRender(projectFolder, identical, report);
      return report;
    }
    writePrevisRevision({
      session, projectFolder, shotPlanId: input.shotPlanId, source, renderPath: input.renderPath, renderHash,
      ...(input.title === undefined ? {} : { title: input.title }),
    });
    return projectShotPlanPrevis(session, projectFolder, input.shotPlanId);
  });
}

async function validatePrevisRetryRender(
  projectFolder: string,
  revision: typeof shotPlanPrevisRevisions.$inferSelect,
  report: ShotPlanPrevisReport
): Promise<void> {
  const render = report.revisions.find((entry) => entry.id === revision.id)?.render;
  const file = (render?.mediaKind === 'video' ? render : null);
  if (!file) {
    throw new ProjectDataError(
      'CORE_PREVIS_REVISION_RENDER_UNAVAILABLE',
      `Previs revision ${revision.number} already matches this request, but its render Asset ${revision.assetFileId} has no active, available primary video.`,
      { suggestion: 'Restore the render Asset from Trash before retrying. If it cannot be restored, register the render in a new Previs plan.' }
    );
  }
  try {
    const retained = await validateProjectReferenceFileInput({
      projectFolder, projectRelativePath: file.projectRelativePath, mediaKind: 'video',
    });
    assertResolvedPathInsideProject(fs.realpathSync(projectFolder), fs.realpathSync(retained.absolutePath));
    fs.accessSync(retained.absolutePath, fs.constants.R_OK);
  } catch {
    throw new ProjectDataError(
      'CORE_PREVIS_REVISION_RENDER_UNAVAILABLE',
      `Previs revision ${revision.number} already matches this request, but its retained render is unavailable: ${file.projectRelativePath}.`,
      { suggestion: 'Restore the retained render file at the recorded path and make it readable before retrying. If it cannot be restored, register the render in a new Previs plan.' }
    );
  }
}
