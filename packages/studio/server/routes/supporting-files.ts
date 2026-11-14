import { Hono, type MiddlewareHandler } from 'hono';
import { projectErrorResponse } from '../errors.js';
import { readPageRequest } from '../http/pagination-request.js';
import { supportingFileResponse } from '../http/supporting-file-response.js';
import { containingFolderActionLabel, openFolderOfProjectFile } from '../platform/open-containing-folder.js';
import type { ProjectsRouteProjectData } from './projects.js';
import type { StudioEdition } from '../studio-edition.js';

export function createSupportingFilesRoute({ projectData, requireToken, edition }: {
  projectData: Pick<ProjectsRouteProjectData,
    'listProjectSupportingFiles' | 'readProjectSupportingFileInformation'
    | 'uploadScreenplaySupportingMaterial'
    | 'resolveProjectSupportingFile' | 'discardProjectSupportingFile'>;
  requireToken: MiddlewareHandler;
  /** The cloud edition has no folder on the person's computer to open. */
  edition: StudioEdition;
}) {
  const route = new Hono();
  route.onError((error, c) => projectErrorResponse(c, error));
  route.post('/supporting-files', requireToken, async (c) => {
    const report = await projectData.uploadScreenplaySupportingMaterial({
      projectName: c.req.param('projectName')!,
      fileName: c.req.query('fileName') ?? '',
      contents: await c.req.arrayBuffer(),
    });
    return c.json(report, report.status === 'imported' ? 201 : 200);
  });
  route.get('/supporting-files', async (c) => c.json(
    await projectData.listProjectSupportingFiles({
      projectName: c.req.param('projectName')!, ...readPageRequest(c.req.query()),
    }),
  ));
  route.get('/supporting-files/:assetFileId/information', async (c) => {
    const information = await projectData.readProjectSupportingFileInformation({
      projectName: c.req.param('projectName')!, assetFileId: c.req.param('assetFileId'),
    });
    c.header('Cache-Control', 'no-store');
    return c.json({
      ...information,
      folderActionLabel: containingFolderActionLabel(),
    });
  });
  route.delete('/supporting-files/:assetFileId', requireToken, async (c) => c.json(
    await projectData.discardProjectSupportingFile({
      projectName: c.req.param('projectName')!, assetFileId: c.req.param('assetFileId'),
    }),
  ));
  for (const action of ['content', 'download'] as const) {
    route.get(`/supporting-files/:assetFileId/${action}`, async (c) => {
      const resolved = await projectData.resolveProjectSupportingFile({
        projectName: c.req.param('projectName')!, assetFileId: c.req.param('assetFileId'),
      });
      return supportingFileResponse(resolved, action === 'download');
    });
  }
  if (edition === 'local') route.post('/supporting-files/:assetFileId/open-folder', requireToken, async (c) => {
    const resolved = await projectData.resolveProjectSupportingFile({
      projectName: c.req.param('projectName')!, assetFileId: c.req.param('assetFileId'),
    });
    await openFolderOfProjectFile(resolved.delivery);
    return c.json({ dispatched: true });
  });
  return route;
}
