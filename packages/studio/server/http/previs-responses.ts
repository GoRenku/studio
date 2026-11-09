import { toStudioClipResponse } from './shot-plan-clip-responses.js';
import type { ShotPlanPrevisReport } from '@gorenku/studio-core/client';
import { toStudioAssetFileResponse } from './asset-responses.js';

export function toStudioPrevisResponse(projectName: string, report: ShotPlanPrevisReport) {
  return {
    shotPlanId: report.shotPlanId,
    resourceKeys: report.resourceKeys,
    revisions: report.revisions.map((revision) => ({
      id: revision.id,
      number: revision.number,
      createdAt: revision.createdAt,
      description: revision.description,
      warnings: revision.warnings,
      render: revision.render ? toStudioAssetFileResponse(projectName, revision.render) : null,
      coverageVideos: revision.coverageVideos.map((coverageVideo) => ({
        ...coverageVideo,
        video: coverageVideo.video ? toStudioAssetFileResponse(projectName, coverageVideo.video) : null,
      })),
      clips: toStudioClipResponse(projectName, revision.clips),
      playback: revision.playback ? {
        ...revision.playback,
        cues: revision.playback.cues.map((cue) => ({
          ...cue,
          ...(cue.kind === 'dialogue' && cue.audio ? { audio: {
            ...cue.audio,
            url: `/studio-api/projects/${encodeURIComponent(projectName)}/asset-files/${encodeURIComponent(cue.audio.assetFileId)}`,
          } } : {}),
        })),
      } : null,
    })),
  };
}
