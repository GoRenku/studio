import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import sharp from 'sharp';
import { z } from 'zod';
import { requireToolProject, resolveInsideProject } from './project-context.js';
import { guardedTool, sandboxError } from './tool-results.js';

const LONG_EDGE = 1024;
const MAX_PREVIEWS = 8;
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.tif', '.tiff']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.m4v', '.mkv']);

export function registerViewTool(server: McpServer): void {
  server.registerTool('renku_view', {
    title: 'Look at project images and video frames',
    description: 'Previews of images in the current project (up to 1,024 pixels on the long edge), and frames from videos at videoTimes (seconds; default the first frame). At most 8 previews per call.',
    inputSchema: {
      paths: z.array(z.string().min(1).max(1024)).min(1).max(MAX_PREVIEWS),
      videoTimes: z.array(z.number().min(0)).max(MAX_PREVIEWS).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => await view(input.paths, input.videoTimes)));
}

async function view(paths: string[], videoTimes: number[] | undefined): Promise<CallToolResult> {
  const project = await requireToolProject();
  const frames = videoTimes && videoTimes.length > 0 ? videoTimes : [0];
  const work = paths.flatMap((relativePath) => {
    const extension = path.extname(relativePath).toLowerCase();
    if (IMAGE_EXTENSIONS.has(extension)) return [{ relativePath, time: undefined as number | undefined }];
    if (VIDEO_EXTENSIONS.has(extension)) return frames.map((time) => ({ relativePath, time }));
    throw sandboxError('SANDBOX_VIEW_UNSUPPORTED', `${relativePath} is not an image or video renku_view can show.`);
  });
  if (work.length > MAX_PREVIEWS) {
    throw sandboxError('SANDBOX_VIEW_UNSUPPORTED', `That is ${work.length} previews; at most ${MAX_PREVIEWS} fit in one call.`, 'Ask for fewer paths or video times.');
  }
  const content: CallToolResult['content'] = [];
  for (const item of work) {
    const absolute = resolveInsideProject(project, item.relativePath, 'SANDBOX_VIEW_NOT_FOUND');
    if (!(await fs.stat(absolute).then((stats) => stats.isFile(), () => false))) {
      throw sandboxError('SANDBOX_VIEW_NOT_FOUND', `${item.relativePath} is not a file in project ${project.projectName}.`);
    }
    const source = item.time === undefined ? await fs.readFile(absolute) : await videoFrame(absolute, item.time);
    const preview = await sharp(source).resize({ width: LONG_EDGE, height: LONG_EDGE, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    content.push({ type: 'text', text: item.time === undefined ? item.relativePath : `${item.relativePath} at ${item.time}s` });
    content.push({ type: 'image', data: preview.toString('base64'), mimeType: 'image/jpeg' });
  }
  return { content };
}

/** One frame as PNG bytes, from the ffmpeg program in the image; arguments only, no shell. */
async function videoFrame(absolutePath: string, seconds: number): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    const child = spawn('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', absolutePath, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let errors = '';
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => { errors += chunk.toString('utf8'); });
    child.once('error', reject);
    child.once('close', (code) => {
      const frame = Buffer.concat(chunks);
      if (code === 0 && frame.length > 0) resolve(frame);
      else reject(sandboxError('SANDBOX_VIEW_UNSUPPORTED', `No frame at ${seconds}s: ${errors.trim().slice(0, 300) || `ffmpeg exited with ${code}`}`));
    });
  });
}
