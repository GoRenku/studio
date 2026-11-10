import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { LinksClient } from '../links/links-client.js';
import { requireToolProject, resolveToolProject } from './project-context.js';
import { guardedTool, sandboxError, toolResult } from './tool-results.js';

const UPLOAD_LIMIT_BYTES = 5 * 1024 ** 3;
const UPLOADS_FOLDER = 'tmp/uploads';

const uploadInput = {
  fileName: z.string().min(1).max(200).optional().describe('Name of a file on your computer to send with curl -T.'),
  size: z.number().int().positive().optional().describe('Its exact size in bytes.'),
  fromUrl: z.string().url().optional().describe('A public https address, such as a generated file from a provider\'s MCP server.'),
  file: z.object({ download_url: z.string().url(), file_id: z.string().optional() }).optional().describe('A file attached in ChatGPT.'),
};

type UploadInput = { fileName?: string; size?: number; fromUrl?: string; file?: { download_url: string } };

export function registerUploadTool(server: McpServer, links: LinksClient): void {
  server.registerTool('renku_upload', {
    title: 'Bring a file into Renku Cloud',
    description: 'Bring a file into the current project\'s tmp/uploads/ folder. Either pass { fileName, size } for a file on your computer and send it with `curl -T <file> "<uploadUrl>"` (it arrives before the next renku_command), or pass { fromUrl } for a public https file, which arrives now. Then import it with renku_command, for example ["media", "import", ...] with the returned path.',
    inputSchema: uploadInput,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    _meta: { 'openai/fileParams': ['file'] },
  }, (input) => guardedTool(async () => toolResult(await upload(links, input))));
}

async function upload(links: LinksClient, input: UploadInput): Promise<Record<string, unknown>> {
  const project = await requireToolProject();
  const sourceUrl = input.fromUrl ?? input.file?.download_url;
  const local = input.fileName !== undefined || input.size !== undefined;
  if (Boolean(sourceUrl) === local || (local && (!input.fileName || !input.size))) {
    throw sandboxError('SANDBOX_UPLOAD_INVALID', 'Pass either { fileName, size } or { fromUrl }.');
  }
  if (local) {
    if (input.size! > UPLOAD_LIMIT_BYTES) {
      throw sandboxError('SANDBOX_UPLOAD_TOO_LARGE', 'Files over 5 GB cannot be uploaded.');
    }
    const link = await links.createUploadLink(project.projectName, input.fileName!, input.size!);
    return { uploadUrl: link.uploadUrl, expiresAt: link.expiresAt, path: `${UPLOADS_FOLDER}/${safeName(input.fileName!)}` };
  }
  let pending;
  try {
    pending = await links.fetchIntoUploads(sourceUrl!, project.projectName);
  } catch (error) {
    throw sandboxError('SANDBOX_UPLOAD_FETCH_FAILED', error instanceof Error ? error.message : String(error), 'Check that the address is public and has not expired.');
  }
  await pullPendingUploads(links);
  return { path: `${UPLOADS_FOLDER}/${pending.fileName}`, size: pending.size };
}

/** Moves every finished upload into its project's tmp/uploads/ folder; runs before each renku_command. */
export async function pullPendingUploads(links: LinksClient): Promise<string[]> {
  const pulled: string[] = [];
  for (const pending of await links.listPendingUploads()) {
    const project = await resolveToolProject(pending.projectName).catch(() => null);
    if (!project) {
      continue;
    }
    const target = path.join(project.projectFolder, UPLOADS_FOLDER, pending.fileName);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await pipeline(Readable.fromWeb((await links.openPendingUpload(pending.key)) as import('node:stream/web').ReadableStream<Uint8Array>), createWriteStream(target));
    await links.deletePendingUpload(pending.key);
    pulled.push(`${pending.projectName}/${UPLOADS_FOLDER}/${pending.fileName}`);
  }
  return pulled;
}

function safeName(value: string): string {
  return value.replace(/[^A-Za-z0-9._ -]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 200) || 'upload';
}
