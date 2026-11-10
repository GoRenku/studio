import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { stagingCoverageSpans } from '../../client/shot-plan-staging/camera-runs.js';
import type { RecordShotPlanStagingInput, ShotPlanStaging, StagingCoverageSpan } from '../../client/shot-plan-staging/types.js';
import { ProjectDataError } from '../project-data-error.js';
import { readMp4VideoFacts } from './mp4-video-facts.js';

const RECORD_AGAIN = 'Record again from Studio or with `renku shot-plan staging record`.';

/**
 * Checks every video of a recording before anything is written: the cut must
 * hold the staging's frames, and there must be exactly one coverage video per
 * coverage span, each holding that span's frames. All issues are reported
 * together.
 */
export function assertRecordedVideos(input: Pick<RecordShotPlanStagingInput, 'cutVideo' | 'coverageVideos'>, staging: ShotPlanStaging): void {
  const expected = stagingCoverageSpans(staging);
  const mismatch = coverageMismatchIssues(expected, input.coverageVideos);
  if (mismatch.length > 0) {
    throw new ProjectDataError('CORE_STAGING_RECORDING_COVERAGE_MISMATCH', 'The recording’s coverage videos do not match the staging’s extra coverage and full-length cameras.', {
      issues: mismatch,
      suggestion: RECORD_AGAIN,
    });
  }
  const issues = [
    ...videoIssues(input.cutVideo, staging.frameCount, staging, ['cutVideo']),
    ...input.coverageVideos.flatMap((coverage, index) =>
      videoIssues(coverage.video, coverage.endFrame - coverage.startFrame, staging, ['coverageVideos', String(index)])),
  ];
  if (issues.length > 0) {
    throw new ProjectDataError('CORE_STAGING_RECORDING_INVALID', 'The recording does not match the staging.', { issues, suggestion: RECORD_AGAIN });
  }
}

const spanKey = (span: StagingCoverageSpan) => `${span.camera}:${span.startFrame}:${span.endFrame}`;

function coverageMismatchIssues(expected: StagingCoverageSpan[], received: readonly StagingCoverageSpan[]): DiagnosticIssue[] {
  const issue = (message: string, path: string[]) => createDiagnosticError('CORE_STAGING_RECORDING_COVERAGE_MISMATCH', message, { path });
  const wanted = new Set(expected.map(spanKey));
  const seen = new Set<string>();
  const unexpected = received.flatMap((span, index) => {
    const key = spanKey(span);
    if (!wanted.has(key) || seen.has(key)) {
      return [issue(`Camera ${span.camera} frames ${span.startFrame}–${span.endFrame} is not a coverage span of this staging.`, ['coverageVideos', String(index)])];
    }
    seen.add(key);
    return [];
  });
  const missing = expected.filter((span) => !seen.has(spanKey(span))).map((span) =>
    issue(`Missing the coverage video of camera ${span.camera}, frames ${span.startFrame}–${span.endFrame}.`, ['coverageVideos']));
  return [...unexpected, ...missing];
}

/** A video must be an MP4 with exactly the expected frames, the staging's size and its frame rate. */
function videoIssues(video: Uint8Array, frameCount: number, staging: ShotPlanStaging, path: string[]): DiagnosticIssue[] {
  const issue = (message: string, field: string) => createDiagnosticError('CORE_STAGING_RECORDING_INVALID', message, { path: [...path, field] });
  const facts = readMp4VideoFacts(video);
  if (!facts) {
    return [issue('Expected an MP4 file with a video track.', 'video')];
  }
  const { frameRate, output } = staging;
  return [
    ...(facts.frameCount === frameCount ? [] : [issue(`Expected ${frameCount} frames; the video has ${facts.frameCount}.`, 'frameCount')]),
    ...(facts.width === output.width && facts.height === output.height
      ? []
      : [issue(`Expected ${output.width}×${output.height}; the video is ${facts.width}×${facts.height}.`, 'size')]),
    ...(facts.frameDurations.every((duration) => duration * frameRate.numerator === facts.timescale * frameRate.denominator)
      ? []
      : [issue('Every frame must last exactly one staging frame.', 'frameRate')]),
  ];
}
