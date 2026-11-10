import { isStructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import { verifyLink } from '../links/link-tokens.js';

/**
 * GET /cloud/links/media/<token>: a project video for a Codex panel. The
 * signed token names the account and file; the bytes stream from that
 * account's sandbox, with byte ranges for seeking. No browser cookie needed.
 */
export async function serveMediaLink(request: Request, env: Env): Promise<Response> {
  const token = new URL(request.url).pathname.slice('/cloud/links/media/'.length);
  let grant;
  try {
    grant = await verifyLink(env, token, 'media');
  } catch (error) {
    if (isStructuredError(error)) {
      return errorResponse(403, error);
    }
    throw error;
  }
  const internal = new URL('http://sandbox/media-file');
  internal.search = new URLSearchParams({ project: grant.projectName, path: grant.path }).toString();
  const range = request.headers.get('Range');
  return await env.RENKU_SANDBOX.getByName(grant.accountId).forward('control', new Request(internal, { headers: range ? { Range: range } : {} }), 'only-if-awake');
}
