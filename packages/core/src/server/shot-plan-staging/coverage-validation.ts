import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { ShotPlanStaging } from '../../client/shot-plan-staging/types.js';
import { stagingJsonIssue, type StagingJsonIssueContext } from '../staging-json/validator.js';

/**
 * Extra coverage must name a camera of this staging, stay inside the staging's
 * frames, use each id once, and never overlap another stretch of the same
 * camera. Touching stretches are fine; they film as one run.
 */
export function coverageIssues(staging: ShotPlanStaging, cameras: ReadonlySet<string>, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const coverage = staging.coverage ?? [];
  const ids = new Set<string>();
  const issues = coverage.flatMap((entry, index) => {
    const path = ['coverage', String(index)];
    const found: DiagnosticIssue[] = [];
    if (ids.has(entry.id)) {
      found.push(stagingJsonIssue(`Coverage id ${entry.id} is used more than once.`, [...path, 'id'], context, 'CORE_STAGING_KEY_DUPLICATE'));
    }
    ids.add(entry.id);
    if (entry.endFrame <= entry.startFrame || entry.endFrame > staging.frameCount) {
      found.push(stagingJsonIssue(
        `Coverage ${entry.id} must end after it starts and no later than frame ${staging.frameCount}.`,
        [...path, 'endFrame'], context, 'CORE_STAGING_FRAME_RANGE'));
    }
    if (!cameras.has(entry.camera)) {
      found.push(stagingJsonIssue(`Coverage ${entry.id} names an unknown camera: ${entry.camera}.`, [...path, 'camera'], context, 'CORE_STAGING_COVERAGE_INVALID'));
    }
    return found;
  });
  return [...issues, ...overlapIssues(staging, context)];
}

function overlapIssues(staging: ShotPlanStaging, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const entries = (staging.coverage ?? []).map((entry, index) => ({ entry, index }));
  return entries.flatMap(({ entry, index }) => {
    const earlier = entries.find((other) => other.index < index
      && other.entry.camera === entry.camera
      && other.entry.startFrame < entry.endFrame
      && entry.startFrame < other.entry.endFrame);
    return earlier
      ? [stagingJsonIssue(
        `Coverage ${entry.id} overlaps ${earlier.entry.id} on camera ${entry.camera}; join them into one stretch.`,
        ['coverage', String(index)], context, 'CORE_STAGING_COVERAGE_INVALID')]
      : [];
  });
}
