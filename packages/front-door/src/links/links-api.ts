import { WorkerEntrypoint } from 'cloudflare:workers';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';
import type { AccountScope } from '../storage/bucket-layout.js';
import { linkUrl, signLink } from './link-tokens.js';

/** The host name the sandbox uses to ask for signed links; the account's Durable Object routes it here. */
export const LINKS_API_HOST = 'links.renku.internal';

type LinksRoute = (env: Env, scope: AccountScope, request: Request) => Promise<Response>;

/** Internal links API, one entry per endpoint. */
const LINKS_ROUTES: Readonly<Record<string, LinksRoute>> = {
  'POST /media': createMediaLink,
};

/**
 * Reached only from one account's sandbox through outbound interception; the
 * account comes from the Durable Object that registered it.
 */
export class LinksApi extends WorkerEntrypoint<Env, AccountScope> {
  async fetch(request: Request): Promise<Response> {
    return await handleLinksRequest(this.env, { accountId: this.ctx.props.accountId }, request);
  }
}

export async function handleLinksRequest(env: Env, scope: AccountScope, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const route = url.hostname === LINKS_API_HOST ? LINKS_ROUTES[`${request.method} ${url.pathname}`] : undefined;
  if (!route) {
    return errorResponse(404, new StructuredError({ code: 'FRONT_DOOR_LINKS_ENDPOINT_UNKNOWN', message: `No links endpoint for ${request.method} ${url.pathname}.` }));
  }
  try {
    return await route(env, scope, request);
  } catch (error) {
    if (error instanceof StructuredError) {
      return errorResponse(400, error);
    }
    throw error;
  }
}

/** A one-hour link a Codex panel can play a project video from. */
async function createMediaLink(env: Env, scope: AccountScope, request: Request): Promise<Response> {
  const body = (await request.json()) as { projectName?: unknown; path?: unknown };
  if (typeof body.projectName !== 'string' || typeof body.path !== 'string' || body.projectName.includes('/') || body.path.startsWith('/') || body.path.split('/').includes('..')) {
    throw new StructuredError({ code: 'FRONT_DOOR_LINKS_REQUEST_INVALID', message: 'A media link needs { projectName, path } with a project-relative path.' });
  }
  const { token, expiresAt } = await signLink(env, { kind: 'media', accountId: scope.accountId, projectName: body.projectName, path: body.path });
  return Response.json({ url: linkUrl(env, 'media', token), expiresAt });
}
