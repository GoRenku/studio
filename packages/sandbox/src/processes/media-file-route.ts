import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveRenkuStorageRoot } from '@gorenku/studio-core/server';
import type { ControlRoute } from './control-process.js';
import { writeJsonError } from './http-listener.js';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/x-m4v',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
};

/**
 * GET /media-file?project=<folder>&path=<project-relative path>: one project
 * file for a signed media link, with byte ranges so videos can seek.
 */
export function mediaFileRoute(): ControlRoute {
  return async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://sandbox.local');
    const project = url.searchParams.get('project') ?? '';
    const relativePath = url.searchParams.get('path') ?? '';
    const storageRoot = await resolveRenkuStorageRoot();
    const projectFolder = path.resolve(storageRoot, project);
    const absolutePath = path.resolve(projectFolder, relativePath);
    if (!project || project.includes('/') || !relativePath || !absolutePath.startsWith(`${projectFolder}${path.sep}`)) {
      writeJsonError(response, 400, 'SANDBOX_MEDIA_PATH_INVALID', 'A media file must be inside its project.');
      return;
    }
    const size = await fs.stat(absolutePath).then((stats) => (stats.isFile() ? stats.size : -1), () => -1);
    if (size < 0) {
      writeJsonError(response, 404, 'SANDBOX_MEDIA_NOT_FOUND', 'This media file is no longer in the project.');
      return;
    }
    const range = parseRange(request.headers.range, size);
    response.setHeader('Content-Type', MIME_TYPES[path.extname(absolutePath).toLowerCase()] ?? 'application/octet-stream');
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('Cache-Control', 'private, max-age=3600');
    if (range) {
      response.statusCode = 206;
      response.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
      response.setHeader('Content-Length', String(range.end - range.start + 1));
    } else {
      response.statusCode = 200;
      response.setHeader('Content-Length', String(size));
    }
    createReadStream(absolutePath, range ?? {}).pipe(response);
  };
}

function parseRange(header: string | undefined, size: number): { start: number; end: number } | undefined {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header) : null;
  if (!match || (!match[1] && !match[2])) return undefined;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : undefined;
}
