import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createDiagnosticError, isStructuredError, StructuredError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { fetchIntoUpload, type UploadArrivals } from '../files/front-door-uploads.js';
import { arrivedUploadPath } from '../files/pending-uploads.js';
import type { ProjectObject } from '../project-object/project-object.js';
import type { UploadLink } from '../project-object/project-uploads.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { requireCurrentProject, type AgentToolContext } from './agent-tool-context.js';
import { guardedTool, toolResult } from './tool-results.js';
import { checkUploads, type UploadEntry, type UploadRequest } from './upload-entries.js';

const UPLOAD_TOOL_DESCRIPTION = [
  'Bring files into the current project, 1 to 50 per call, each into a folder under tmp/ (default tmp/uploads).',
  'For a file on your computer pass { fileName, size }, with size its exact byte count from wc -c < <file> once the file is final, and send it to its uploadUrl; one curl sends them all: curl -T a.png "<uploadUrl 1>" -T b.png "<uploadUrl 2>". They arrive before the next renku_command.',
  'A file over 95 MB also needs sha256, its SHA-256 from shasum -a 256 <file>; it goes straight to storage, so send it with its uploadHeaders: curl -T big.mov -H "x-amz-content-sha256: <sha256>" "<uploadUrl>".',
  'For a public https file up to 5 GB, such as a provider\'s output, pass { url }; it arrives during this call.',
  'unpack: true unpacks a .tar, .tar.gz or .tgz archive into <folder>/<archive name without extension>/, keeping its folders: pack a folder\'s contents with tar -cf sources.tar -C sources . and it arrives as <folder>/sources/. An archive with links or paths outside itself is refused, and nothing from it is written.',
  'Then use the returned paths with renku_command, for example ["media", "import", ..., "--source", "<path>"].',
].join(' ');

const uploadEntry = z.object({
  fileName: z.string().min(1).max(200).optional().describe('Name of a file on your computer, sent with curl -T; or the name to give a fetched url.'),
  size: z.number().int().positive().optional().describe('Its exact size in bytes, from wc -c < <file>; only for a file on your computer.'),
  sha256: z.string().optional().describe('Its SHA-256 as 64 hex characters; required for a file on your computer over 95 MB.'),
  url: z.string().url().optional().describe('A public https address to fetch, such as a generated file from a provider\'s MCP server.'),
  folder: z.string().min(1).max(512).optional().describe('Project-relative folder under tmp/ to put it in; the default is tmp/uploads.'),
  unpack: z.boolean().optional().describe('Unpack a .tar, .tar.gz or .tgz archive into a folder named after it.'),
});

const uploadInput = {
  uploads: z.array(uploadEntry).min(1).max(50).describe('The files to bring in: { fileName, size } for files on your computer, { url } for public addresses.'),
};

interface UploadStatus {
  path: string;
  status: 'waiting' | 'arrived';
  uploadUrl?: string;
  uploadHeaders?: Record<string, string>;
  expiresAt?: string;
}

export function registerUploadTool(server: McpServer, context: AgentToolContext): void {
  server.registerTool('renku_upload', {
    title: 'Bring files into Renku Cloud',
    description: UPLOAD_TOOL_DESCRIPTION,
    inputSchema: uploadInput,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, (input) => guardedTool(async () => toolResult({ uploads: await upload(context, input.uploads) })));
}

/**
 * Checks every entry first. Addresses are fetched and placed now; then links
 * are made for the files the agent sends, so a refused archive or a failed
 * address costs no links.
 */
async function upload(context: AgentToolContext, entries: UploadEntry[]): Promise<UploadStatus[]> {
  const requests = checkUploads(entries);
  const { object } = await requireCurrentProject(context);
  const statuses: UploadStatus[] = new Array(requests.length);
  const addresses = requests.filter((request) => request.source === 'url');
  if (addresses.length > 0) {
    const failures = await fetchAddresses(context, object, addresses, statuses);
    await unwrapRpc(object.placePendingUploads());
    if (failures.length > 0) throw fetchFailure(failures, addresses.length);
  }
  const locals = requests.filter((request) => request.source === 'local');
  if (locals.length > 0) {
    const links = await unwrapRpc(object.createUploadLinks(locals.map((request) => ({ ...request.placement, size: request.size, ...(request.sha256 ? { sha256: request.sha256 } : {}) })))) as UploadLink[];
    for (const [position, request] of locals.entries()) {
      const { path, ...link } = links[position]!;
      statuses[request.index] = { path, status: 'waiting', ...link };
    }
  }
  return statuses;
}

/** Fetches each address into the Project's pending uploads; answers an issue for each one that could not be fetched. */
async function fetchAddresses(context: AgentToolContext, object: DurableObjectStub<ProjectObject>, addresses: Extract<UploadRequest, { source: 'url' }>[], statuses: UploadStatus[]): Promise<DiagnosticIssue[]> {
  const failures: DiagnosticIssue[] = [];
  const project: UploadArrivals = {
    fetchedUploadBlobKey: async (placement) => await unwrapRpc(object.fetchedUploadBlobKey(placement)),
    recordFetchedUpload: async (placement, blob) => void (await unwrapRpc(object.recordFetchedUpload(placement, blob))),
  };
  for (const request of addresses) {
    try {
      await fetchIntoUpload({ bucket: context.env.RENKU_BUCKET, project, url: request.url, placement: request.placement });
      statuses[request.index] = { path: arrivedUploadPath(request.placement), status: 'arrived' };
    } catch (error) {
      const reason = isStructuredError(error) || error instanceof Error ? error.message : String(error);
      failures.push(createDiagnosticError('CLOUD_UPLOAD_FETCH_FAILED', `uploads[${request.index}] ${request.url}: ${reason}`, { path: ['uploads', String(request.index), 'url'] }));
    }
  }
  return failures;
}

function fetchFailure(failures: DiagnosticIssue[], addressCount: number): StructuredError {
  return new StructuredError({
    code: 'CLOUD_UPLOAD_FETCH_FAILED',
    message: `${failures.length} of ${addressCount} addresses could not be fetched; the others arrived, and no upload links were made. ${failures.map((failure) => failure.message).join(' ')}`,
    issues: failures,
    suggestion: 'Check that each address is public and has not expired, then send the failed addresses and your local files again.',
  });
}
