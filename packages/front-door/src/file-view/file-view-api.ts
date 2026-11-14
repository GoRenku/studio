import { WorkerEntrypoint } from 'cloudflare:workers';
import { readFileViewRequest, type FileViewRequest } from './s3-requests.js';
import { fileBody, fileHeaders, folderHeaders, listingXml, locationXml, s3Error } from './s3-responses.js';
import { SavedFolderView } from './saved-folder-view.js';
import type { FileViewProps } from './saved-view-pin.js';

/** The host the sandbox's `s3fs` mount reads the account's saved files from. */
export const FILE_VIEW_API_HOST = 'files.renku.internal';

type Handler<K extends FileViewRequest['kind']> = (view: SavedFolderView, call: Extract<FileViewRequest, { kind: K }>, request: Request, env: Env) => Promise<Response>;

/** One handler per supported request; every one reads, none writes. */
const HANDLERS: { [K in FileViewRequest['kind']]: Handler<K> } = {
  'bucket-head': async () => new Response(null, { status: 200 }),
  'bucket-location': async () => locationXml(),
  list: async (view, call) => listingXml(call, await view.list(call.prefix, call.delimiter, call.after, call.maxKeys)),
  'object-head': async (view, call) => {
    const file = await view.findFile(call.key);
    if (file) {
      return new Response(null, { status: 200, headers: fileHeaders(file) });
    }
    return call.key.endsWith('/') && (await view.hasFolder(call.key)) ? new Response(null, { status: 200, headers: folderHeaders() }) : new Response(null, { status: 404 });
  },
  'object-get': async (view, call, request, env) => {
    const file = await view.findFile(call.key);
    const object = file ? await env.RENKU_BUCKET.get(file.bucketKey, { range: request.headers }) : null;
    if (!file || !object) {
      return s3Error(404, 'NoSuchKey', `No saved file ${call.key}.`);
    }
    return fileBody(file, object, request.headers.has('Range'));
  },
};

/**
 * Reached only from one account's sandbox through outbound interception; the
 * account and the pinned saves come from the Durable Object that registered
 * it, never from the request.
 */
export class FileViewApi extends WorkerEntrypoint<Env, FileViewProps> {
  async fetch(request: Request): Promise<Response> {
    return await handleFileViewRequest(this.env, this.ctx.props, request);
  }
}

export async function handleFileViewRequest(env: Env, props: FileViewProps, request: Request): Promise<Response> {
  const call = new URL(request.url).hostname === FILE_VIEW_API_HOST ? readFileViewRequest(request) : null;
  if (!call) {
    return s3Error(403, 'AccessDenied', `FRONT_DOOR_FILE_VIEW_ENDPOINT_UNKNOWN: the saved-file view answers only reads, not ${request.method} ${new URL(request.url).pathname}.`);
  }
  const view = new SavedFolderView(env, props);
  const handler = HANDLERS[call.kind] as Handler<typeof call.kind>;
  return await handler(view, call as never, request, env);
}
