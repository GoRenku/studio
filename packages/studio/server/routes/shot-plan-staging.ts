import { Hono, type MiddlewareHandler } from 'hono';
import type { ShotPlanStaging } from '@gorenku/studio-core/client';
import { projectErrorResponse } from '../errors.js';
import { toStudioShotPlanStagingResponse } from '../http/shot-plan-staging-responses.js';
import { readStagingRecordingRequest, readVersionedDocumentRequest } from '../http/staging-document-request.js';
import type { ProjectsRouteProjectData } from './projects.js';

export function createShotPlanStagingRoute(input: {
  projectData: ProjectsRouteProjectData;
  requireToken: MiddlewareHandler;
}) {
  const { projectData, requireToken } = input;
  return new Hono()
    .get('/screenplay/shot-plans/:shotPlanId/staging', async (c) => {
      try {
        const projectName = c.req.param('projectName') as string;
        const report = await projectData.readShotPlanStaging({ projectName, shotPlanId: c.req.param('shotPlanId') });
        return c.json(toStudioShotPlanStagingResponse(projectName, report));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .put('/screenplay/shot-plans/:shotPlanId/staging', requireToken, async (c) => {
      try {
        const projectName = c.req.param('projectName') as string;
        const request = readVersionedDocumentRequest(await c.req.json().catch(() => undefined), 'staging');
        const report = await projectData.writeShotPlanStaging({
          projectName,
          shotPlanId: c.req.param('shotPlanId'),
          expectedVersion: request.expectedVersion,
          staging: request.document as ShotPlanStaging,
        });
        return c.json(toStudioShotPlanStagingResponse(projectName, report));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .post('/screenplay/shot-plans/:shotPlanId/staging/recordings', requireToken, async (c) => {
      try {
        const request = await readStagingRecordingRequest({
          resolvedHash: c.req.header('X-Renku-Staging-Hash'),
          form: await c.req.formData().catch(() => null),
        });
        return c.json(await projectData.recordShotPlanStaging({
          projectName: c.req.param('projectName') as string,
          shotPlanId: c.req.param('shotPlanId'),
          ...request,
        }));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    });
}
