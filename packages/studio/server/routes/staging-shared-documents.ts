import { Hono, type MiddlewareHandler } from 'hono';
import type { CastStandIn, LocationSetLayout, PropStandIn } from '@gorenku/studio-core/client';
import { projectErrorResponse } from '../errors.js';
import { readVersionedDocumentRequest } from '../http/staging-document-request.js';
import type { ProjectsRouteProjectData } from './projects.js';

/** Writes of the shared documents a staging uses: Location sets and stand-ins. */
export function createStagingSharedDocumentsRoute(input: {
  projectData: ProjectsRouteProjectData;
  requireToken: MiddlewareHandler;
}) {
  const { projectData, requireToken } = input;
  return new Hono()
    .put('/locations/:locationId/set-layout', requireToken, async (c) => {
      try {
        const request = readVersionedDocumentRequest(await c.req.json().catch(() => undefined), 'layout');
        return c.json(await projectData.writeLocationSetLayout({
          projectName: c.req.param('projectName') as string,
          locationId: c.req.param('locationId'),
          expectedVersion: request.expectedVersion,
          layout: request.document as LocationSetLayout,
        }));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .put('/cast/:castMemberId/stand-in', requireToken, async (c) => {
      try {
        const request = readVersionedDocumentRequest(await c.req.json().catch(() => undefined), 'standIn');
        return c.json(await projectData.writeCastStandIn({
          projectName: c.req.param('projectName') as string,
          castMemberId: c.req.param('castMemberId'),
          expectedVersion: request.expectedVersion,
          standIn: request.document as CastStandIn,
        }));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .put('/props/:propId/stand-in', requireToken, async (c) => {
      try {
        const request = readVersionedDocumentRequest(await c.req.json().catch(() => undefined), 'standIn');
        return c.json(await projectData.writePropStandIn({
          projectName: c.req.param('projectName') as string,
          propId: c.req.param('propId'),
          expectedVersion: request.expectedVersion,
          standIn: request.document as PropStandIn,
        }));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    });
}
