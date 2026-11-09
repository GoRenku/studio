import type { CastStandIn, LocationSetLayout, ShotPlanStaging, StagingCoverageSpan } from '@gorenku/studio-core/client';
import { readStudioApiToken, studioApiFetch } from '../studio-api-fetch';
import { readStudioApiError } from '../studio-api-errors';
import type {
  StudioCastStandIn,
  StudioLocationSetLayout,
  StudioShotPlanStaging,
  StudioStagingRecording,
} from './contracts';

const projectPath = (projectName: string) => `/studio-api/projects/${encodeURIComponent(projectName)}`;
const stagingPath = (projectName: string, shotPlanId: string) =>
  `${projectPath(projectName)}/screenplay/shot-plans/${encodeURIComponent(shotPlanId)}/staging`;

export async function readStudioShotPlanStaging(input: { projectName: string; shotPlanId: string; signal?: AbortSignal }): Promise<StudioShotPlanStaging> {
  const response = await studioApiFetch(stagingPath(input.projectName, input.shotPlanId), { signal: input.signal });
  if (!response.ok) throw await readStudioApiError(response);
  return response.json();
}

export async function writeStudioShotPlanStaging(input: {
  projectName: string;
  shotPlanId: string;
  expectedVersion: number | null;
  staging: ShotPlanStaging;
}): Promise<StudioShotPlanStaging> {
  return putJson(stagingPath(input.projectName, input.shotPlanId), { expectedVersion: input.expectedVersion, staging: input.staging });
}

export async function recordStudioShotPlanStaging(input: {
  projectName: string;
  shotPlanId: string;
  resolvedHash: string;
  cutVideo: Uint8Array;
  coverageVideos: Array<StagingCoverageSpan & { video: Uint8Array }>;
}): Promise<StudioStagingRecording> {
  const body = new FormData();
  const mp4 = (bytes: Uint8Array) => new Blob([new Uint8Array(bytes)], { type: 'video/mp4' });
  body.set('manifest', JSON.stringify({
    coverage: input.coverageVideos.map(({ camera, startFrame, endFrame }, index) => ({ camera, startFrame, endFrame, part: `coverage-${index + 1}` })),
  }));
  body.set('cut', mp4(input.cutVideo), 'cut.mp4');
  input.coverageVideos.forEach((coverage, index) => body.set(`coverage-${index + 1}`, mp4(coverage.video), `coverage-${index + 1}.mp4`));
  const response = await studioApiFetch(`${stagingPath(input.projectName, input.shotPlanId)}/recordings`, {
    method: 'POST',
    headers: {
      'X-Renku-Staging-Hash': input.resolvedHash,
      'X-Renku-Studio-Token': readStudioApiToken(),
    },
    body,
  });
  if (!response.ok) throw await readStudioApiError(response);
  return response.json();
}

export async function writeStudioLocationSetLayout(input: {
  projectName: string;
  locationId: string;
  expectedVersion: number;
  layout: LocationSetLayout;
}): Promise<StudioLocationSetLayout> {
  return putJson(`${projectPath(input.projectName)}/locations/${encodeURIComponent(input.locationId)}/set-layout`, {
    expectedVersion: input.expectedVersion,
    layout: input.layout,
  });
}

export async function writeStudioCastStandIn(input: {
  projectName: string;
  castMemberId: string;
  expectedVersion: number;
  standIn: CastStandIn;
}): Promise<StudioCastStandIn> {
  return putJson(`${projectPath(input.projectName)}/cast/${encodeURIComponent(input.castMemberId)}/stand-in`, {
    expectedVersion: input.expectedVersion,
    standIn: input.standIn,
  });
}

async function putJson<T>(url: string, body: unknown): Promise<T> {
  const response = await studioApiFetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Renku-Studio-Token': readStudioApiToken() },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await readStudioApiError(response);
  return response.json();
}
