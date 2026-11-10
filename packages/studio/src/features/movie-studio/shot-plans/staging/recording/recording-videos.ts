import { stagingCameraRuns, stagingCoverageSpans, type ShotPlanStaging, type StagingCameraRun } from '@gorenku/studio-core/client';

/** One video a recording makes, as the dialog lists it. */
type RecordingVideo =
  | { kind: 'edit' }
  | { kind: 'coverage'; camera: string; label: string; run: StagingCameraRun }
  | { kind: 'fullLength'; camera: string; label: string; includesCoverage: boolean };

/** The Edit, then each coverage video in the order core records them. */
export function recordingVideos(staging: ShotPlanStaging): RecordingVideo[] {
  const cameras = new Map(staging.cameras.map((camera) => [camera.key, camera]));
  const runs = stagingCameraRuns(staging);
  return [
    { kind: 'edit' },
    ...stagingCoverageSpans(staging).map((span): RecordingVideo => {
      const camera = cameras.get(span.camera)!;
      if (camera.fullLength) {
        const includesCoverage = (staging.coverage ?? []).some((entry) => entry.camera === camera.key);
        return { kind: 'fullLength', camera: camera.key, label: camera.label, includesCoverage };
      }
      const run = runs.find((entry) => entry.camera === span.camera && entry.startFrame === span.startFrame && entry.endFrame === span.endFrame)!;
      return { kind: 'coverage', camera: camera.key, label: camera.label, run };
    }),
  ];
}
