import type { ShotPlanStagingReport } from '@gorenku/studio-core/client';

/** Adds the URL Studio serves each staging file from. */
export function toStudioShotPlanStagingResponse(projectName: string, report: ShotPlanStagingReport) {
  return {
    ...report,
    staging: report.staging ? {
      ...report.staging,
      assetFiles: report.staging.assetFiles.map((file) => ({
        ...file,
        url: `/studio-api/projects/${encodeURIComponent(projectName)}/asset-files/${encodeURIComponent(file.assetFileId)}`,
      })),
    } : null,
  };
}

export type StudioShotPlanStagingResponse = ReturnType<typeof toStudioShotPlanStagingResponse>;
