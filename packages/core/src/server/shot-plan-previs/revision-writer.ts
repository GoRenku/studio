import fs from 'node:fs';
import path from 'node:path';
import { eq, max } from 'drizzle-orm';
import type { ProjectRelativePath } from '../../client/index.js';
import type { DatabaseSession } from '../database/lifecycle/store.js';
import { createRandomIdGenerator } from '../entity-ids.js';
import { joinProjectRelativePath, resolveProjectRelativePath } from '../files/project-relative-paths.js';
import { createProjectAssetFileWriteSet, persistProjectAssetFileSync, rollbackProjectAssetFileWriteSetSync } from '../project-asset-files/index.js';
import { requireShotPlanStorageContext } from '../project-asset-files/destinations/shot-plan.js';
import { assertDurableProjectDirectorySync } from '../project-asset-files/path-guards.js';
import { copyPrevisSource, type inspectPrevisSource } from '../project-asset-files/previs-sources.js';
import { ProjectDataError } from '../project-data-error.js';
import { shotPlanPrevisCoverageVideos, shotPlanPrevisRevisions } from '../schema/shot-plan-previs.js';

export interface WrittenPrevisCoverageVideo {
  id: string;
  cameraKey: string;
  cameraLabel: string;
  startFrame: number;
  endFrame: number;
  assetFileId: string;
}

export interface WrittenPrevisRevision {
  id: string;
  number: number;
  assetFileId: string;
  sourceDirectory: string;
  coverageVideos: WrittenPrevisCoverageVideo[];
}

/** A coverage video to retain with a staging revision. */
export interface PrevisCoverageVideoSource {
  cameraKey: string;
  cameraLabel: string;
  startFrame: number;
  endFrame: number;
  renderPath: string;
  renderHash: string;
  /** The Asset File title after the revision label, such as "Loukas close 24.0–30.0 s". */
  title: string;
}

/**
 * Saves the next numbered Previs revision: copies the source snapshot into
 * `previs/revisions/rNNN`, retains the render as the revision's video Asset
 * File and each coverage video beside it. Everything is rolled back when any
 * step fails.
 */
export function writePrevisRevision(input: {
  session: DatabaseSession;
  projectFolder: string;
  shotPlanId: string;
  source: ReturnType<typeof inspectPrevisSource>;
  renderPath: string;
  renderHash: string;
  title?: string;
  coverageVideos?: PrevisCoverageVideoSource[];
}): WrittenPrevisRevision {
  const { session, projectFolder } = input;
  const writeSet = createProjectAssetFileWriteSet({ projectFolder });
  let sourceDestination: ProjectRelativePath | undefined;
  let written: WrittenPrevisRevision | undefined;
  try {
    session.db.transaction((tx) => {
      const current = { ...session, db: tx };
      const last = tx.select({ number: max(shotPlanPrevisRevisions.number) }).from(shotPlanPrevisRevisions)
        .where(eq(shotPlanPrevisRevisions.shotPlanId, input.shotPlanId)).get();
      const number = (last?.number ?? 0) + 1;
      const root = requireShotPlanStorageContext(current, input.shotPlanId).root;
      assertDurableProjectDirectorySync(projectFolder, path.join(projectFolder, root, 'previs', 'renders'));
      const destination = joinProjectRelativePath(root, 'previs', 'revisions', `r${String(number).padStart(3, '0')}`);
      copyPrevisSource({ projectFolder, destination, source: input.source, writeSet });
      sourceDestination = destination;
      const now = new Date().toISOString();
      const ids = createRandomIdGenerator();
      const revisionTitle = input.title?.trim() || `Previs revision ${number}`;
      const retainVideo = (renderPath: string, renderHash: string, title: string) => {
        const file = persistProjectAssetFileSync({
          owner: { kind: 'project' },
          assetFileMetadata: { type: 'shot_plan_previs', title, origin: 'rendered', authoredFromShotPlanId: input.shotPlanId },
          session: current, projectFolder, writeSet, assetFileId: ids.next('asset_file'),
          sourceProjectRelativePath: renderPath, destination: { kind: 'shotPlan.previs', shotPlanId: input.shotPlanId },
          namingMode: { kind: 'generated' }, mediaKind: 'video', now,
        });
        if (file.contentHash !== renderHash) {
          throw new ProjectDataError('CORE_PREVIS_SOURCE_CHANGED', 'Render changed during registration.');
        }
        return file.id;
      };
      const assetFileId = retainVideo(input.renderPath, input.renderHash, revisionTitle);
      const id = ids.next('previs_revision');
      tx.insert(shotPlanPrevisRevisions).values({
        id, shotPlanId: input.shotPlanId, number,
        sourceDirectory: destination, sourceHash: input.source.hash, renderHash: input.renderHash, assetFileId, createdAt: now,
      }).run();
      const coverageVideos = (input.coverageVideos ?? []).map((coverage) => {
        const video: WrittenPrevisCoverageVideo = {
          id: ids.next('previs_coverage'),
          cameraKey: coverage.cameraKey,
          cameraLabel: coverage.cameraLabel,
          startFrame: coverage.startFrame,
          endFrame: coverage.endFrame,
          assetFileId: retainVideo(coverage.renderPath, coverage.renderHash, `${revisionTitle} · ${coverage.title}`),
        };
        tx.insert(shotPlanPrevisCoverageVideos).values({ ...video, previsRevisionId: id, createdAt: now }).run();
        return video;
      });
      written = { id, number, assetFileId, sourceDirectory: destination, coverageVideos };
    });
    writeSet.markCommitted();
  } catch (error) {
    rollbackProjectAssetFileWriteSetSync(writeSet);
    if (sourceDestination) {
      fs.rmSync(resolveProjectRelativePath(projectFolder, sourceDestination), { recursive: true, force: true });
    }
    if (error instanceof ProjectDataError) {
      throw error;
    }
    throw new ProjectDataError('CORE_PREVIS_REGISTRATION_FAILED', `Previs registration failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return written!;
}
