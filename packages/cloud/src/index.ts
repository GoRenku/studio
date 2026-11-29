import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from './http/error-response.js';
import { findFrontDoorRoute } from './routes/front-door-routes.js';

export { AccountObject } from './account-object/account-object.js';
export { ProjectObject } from './project-object/project-object.js';

const STATUS_FOR_CODE: Readonly<Record<string, number>> = {
  CLOUD_FILE_BLOB_MISSING: 404,
  PROJECT_DATA020: 404,
};

export default {
  async fetch(request, env) {
    const route = findFrontDoorRoute(new URL(request.url).pathname);
    try {
      return await route(request, env);
    } catch (error) {
      console.error('Front door request failed', error);
      const failure = isStructuredError(error)
        ? error
        : new StructuredError({ code: 'FRONT_DOOR_INTERNAL', message: 'The Renku Cloud front door could not handle this request.', suggestion: 'Try again in a moment.' });
      return errorResponse(STATUS_FOR_CODE[failure.code] ?? 500, failure);
    }
  },
} satisfies ExportedHandler<Env>;
