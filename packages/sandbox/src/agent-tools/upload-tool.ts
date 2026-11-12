import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createDiagnosticError, StructuredError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { LinksClient, PendingUpload, UploadPlacement } from '../links/links-client.js';
import { archiveFolderName, arrivedUploadPath, DEFAULT_UPLOAD_FOLDER, pullPendingUploads, requireUploadFolder } from './pending-uploads.js';
import { requireToolProject, type ToolProject } from './project-context.js';
import { guardedTool, toolResult } from './tool-results.js';

const UPLOAD_LIMIT_BYTES = 5 * 1024 ** 3;

const UPLOAD_TOOL_DESCRIPTION = [
  'Bring files into the current project, 1 to 50 per call, each into a folder under tmp/ (default tmp/uploads).',
  'For a file on your computer pass { fileName, size } and send it to its uploadUrl; one curl sends them all: curl -T a.png "<uploadUrl 1>" -T b.png "<uploadUrl 2>". They arrive before the next renku_command.',
  'For a public https file, such as a provider\'s output, pass { url }; it arrives during this call.',
  'unpack: true unpacks a .tar, .tar.gz or .tgz archive into <folder>/<archive name without extension>/, keeping its folders: pack a folder\'s contents with tar -cf sources.tar -C sources . and it arrives as <folder>/sources/. An archive with links or paths outside itself is refused, and nothing from it is written.',
  'Then use the returned paths with renku_command, for example ["media", "import", ..., "--source", "<path>"].',
].join(' ');

const uploadEntry = z.object({
  fileName: z.string().min(1).max(200).optional().describe('Name of a file on your computer, sent with curl -T; or the name to give a fetched url.'),
  size: z.number().int().positive().optional().describe('Its exact size in bytes; only for a file on your computer.'),
  url: z.string().url().optional().describe('A public https address to fetch, such as a generated file from a provider\'s MCP server.'),
  folder: z.string().min(1).max(512).optional().describe('Project-relative folder under tmp/ to put it in; the default is tmp/uploads.'),
  unpack: z.boolean().optional().describe('Unpack a .tar, .tar.gz or .tgz archive into a folder named after it.'),
});

const uploadInput = {
  uploads: z.array(uploadEntry).min(1).max(50).describe('The files to bring in: { fileName, size } for files on your computer, { url } for public addresses.'),
};

type UploadEntry = z.infer<typeof uploadEntry>;

/** One entry, checked: a file the agent sends, or an address the front door fetches. */
type UploadRequest =
  | { index: number; source: 'local'; fileName: string; size: number; placement: UploadPlacement }
  | { index: number; source: 'url'; url: string; fileName: string; placement: UploadPlacement };

interface UploadStatus {
  path: string;
  status: 'waiting' | 'arrived';
  uploadUrl?: string;
  expiresAt?: string;
}

export function registerUploadTool(server: McpServer, links: LinksClient): void {
  server.registerTool('renku_upload', {
    title: 'Bring files into Renku Cloud',
    description: UPLOAD_TOOL_DESCRIPTION,
    inputSchema: uploadInput,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, (input) => guardedTool(async () => toolResult({ uploads: await upload(links, input.uploads) })));
}

/**
 * Checks every entry first. Addresses are fetched and placed now; then links
 * are made for the files the agent sends, so a refused archive costs no links.
 */
async function upload(links: LinksClient, entries: UploadEntry[]): Promise<UploadStatus[]> {
  const requests = checkUploads(entries);
  const project = await requireToolProject();
  const statuses: UploadStatus[] = new Array(requests.length);
  const addresses = requests.filter((request) => request.source === 'url');
  if (addresses.length > 0) {
    const failures = await fetchAddresses(links, project, addresses, statuses);
    await pullPendingUploads(links);
    if (failures.length > 0) {
      throw fetchFailure(failures, addresses.length);
    }
  }
  for (const request of requests) {
    if (request.source === 'local') {
      const link = await links.createUploadLink(project.projectName, request.fileName, request.size, request.placement);
      statuses[request.index] = { path: arrivedUploadPath(request.placement, request.fileName), status: 'waiting', uploadUrl: link.uploadUrl, expiresAt: link.expiresAt };
    }
  }
  return statuses;
}

/** Fetches each address into the pending uploads; returns an issue for each one that could not be fetched. */
async function fetchAddresses(links: LinksClient, project: ToolProject, addresses: Extract<UploadRequest, { source: 'url' }>[], statuses: UploadStatus[]): Promise<DiagnosticIssue[]> {
  const failures: DiagnosticIssue[] = [];
  for (const request of addresses) {
    let pending: PendingUpload;
    try {
      pending = await links.fetchIntoUploads(request.url, project.projectName, request.fileName, request.placement);
    } catch (error) {
      failures.push(createDiagnosticError('SANDBOX_UPLOAD_FETCH_FAILED', `uploads[${request.index}] ${request.url}: ${error instanceof Error ? error.message : String(error)}`, { path: ['uploads', String(request.index), 'url'] }));
      continue;
    }
    statuses[request.index] = { path: arrivedUploadPath(request.placement, pending.fileName), status: 'arrived' };
  }
  return failures;
}

function fetchFailure(failures: DiagnosticIssue[], addressCount: number): StructuredError {
  return new StructuredError({
    code: 'SANDBOX_UPLOAD_FETCH_FAILED',
    message: `${failures.length} of ${addressCount} addresses could not be fetched; the others arrived, and no upload links were made. ${failures.map((failure) => failure.message).join(' ')}`,
    issues: failures,
    suggestion: 'Check that each address is public and has not expired, then send the failed addresses and your local files again.',
  });
}

/** Every entry's issues, collected before anything is fetched or linked. */
function checkUploads(entries: UploadEntry[]): UploadRequest[] {
  const issues: DiagnosticIssue[] = [];
  const requests: UploadRequest[] = [];
  const arrivals = new Map<string, number>();
  for (const [index, entry] of entries.entries()) {
    const request = checkUpload(index, entry, issues);
    if (!request) {
      continue;
    }
    const arrival = arrivedUploadPath(request.placement, request.fileName);
    if (arrivals.has(arrival)) {
      issues.push(uploadIssue(index, `uploads[${arrivals.get(arrival)}] already arrives at ${arrival}.`));
    }
    arrivals.set(arrival, index);
    requests.push(request);
  }
  if (issues.length > 0) {
    throw new StructuredError({
      code: 'SANDBOX_UPLOAD_INVALID',
      message: `Nothing was uploaded: ${issues.map((issue) => issue.message).join(' ')}`,
      issues,
      suggestion: 'Pass { fileName, size } for a file on your computer or { url } for a public address, each with an optional folder under tmp/.',
    });
  }
  return requests;
}

/** One entry as a request, or null with its issues added. */
function checkUpload(index: number, entry: UploadEntry, issues: DiagnosticIssue[]): UploadRequest | null {
  const fileName = safeName(entry.fileName ?? addressFileName(entry.url));
  const placement = checkPlacement(index, entry, fileName, issues);
  const before = issues.length;
  if (entry.url !== undefined && entry.size !== undefined) {
    issues.push(uploadIssue(index, 'Pass size only for a file on your computer, not with url.'));
  }
  if (entry.url === undefined && (entry.fileName === undefined || entry.size === undefined)) {
    issues.push(uploadIssue(index, 'Pass either { fileName, size } or { url }.'));
  }
  if ((entry.size ?? 0) > UPLOAD_LIMIT_BYTES) {
    issues.push(uploadIssue(index, `${entry.fileName} is over 5 GB, which is the most one upload can be.`));
  }
  if (!placement || issues.length > before) {
    return null;
  }
  return entry.url === undefined
    ? { index, source: 'local', fileName, size: entry.size!, placement }
    : { index, source: 'url', url: entry.url, fileName, placement };
}

function checkPlacement(index: number, entry: UploadEntry, fileName: string, issues: DiagnosticIssue[]): UploadPlacement | null {
  let folder: string;
  try {
    folder = requireUploadFolder(entry.folder ?? DEFAULT_UPLOAD_FOLDER);
  } catch (error) {
    issues.push(uploadIssue(index, error instanceof Error ? error.message : String(error)));
    return null;
  }
  if (entry.unpack && !archiveFolderName(fileName)) {
    issues.push(uploadIssue(index, `${fileName} is not a .tar, .tar.gz or .tgz archive, so it cannot be unpacked.`));
    return null;
  }
  return { folder, unpack: entry.unpack ?? false };
}

/** The name the front door gives a fetched address: its last path segment. */
function addressFileName(url: string | undefined): string {
  const segment = url === undefined ? '' : (new URL(url).pathname.split('/').pop() ?? '');
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function uploadIssue(index: number, message: string): DiagnosticIssue {
  return createDiagnosticError('SANDBOX_UPLOAD_INVALID', `uploads[${index}]: ${message}`, { path: ['uploads', String(index)] });
}

/** The same name the front door stores an upload under. */
function safeName(value: string): string {
  return value.replace(/[^A-Za-z0-9._ -]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 200) || 'upload';
}
