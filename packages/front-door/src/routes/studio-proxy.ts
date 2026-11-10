import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import type { RenkuSandbox } from '../sandbox-object/renku-sandbox.js';

/**
 * Browser traffic to Studio. The front door enforces same-origin here, then
 * drops the Origin header: inside the sandbox Studio sees an internal address,
 * so its own origin check could never match the public one.
 */
export async function proxyStudio(request: Request, sandbox: DurableObjectStub<RenkuSandbox>): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    return errorResponse(403, new StructuredError({
      code: 'FRONT_DOOR_ORIGIN_REJECTED',
      message: 'Studio requests must come from the Renku Studio page itself.',
    }));
  }
  const forwarded = new Request(request);
  forwarded.headers.delete('Origin');
  return await sandbox.forward('studio', forwarded);
}
