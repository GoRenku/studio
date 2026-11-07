import type {
  CastStandInReport,
  LocationSetLayoutReport,
  ResolvedStaging,
  ResolvedStagingAssetFile,
  ShotPlanStagingRecordingReport,
  ShotPlanStagingReport,
} from '@gorenku/studio-core/client';

export type StudioStagingAssetFile = ResolvedStagingAssetFile & { url: string };

export type StudioResolvedStaging = Omit<ResolvedStaging, 'assetFiles'> & { assetFiles: StudioStagingAssetFile[] };

export type StudioShotPlanStaging = Omit<ShotPlanStagingReport, 'staging'> & { staging: StudioResolvedStaging | null };

export type StudioStagingRecording = ShotPlanStagingRecordingReport;
export type StudioLocationSetLayout = LocationSetLayoutReport;
export type StudioCastStandIn = CastStandInReport;
