import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ViewSource } from '../project-object/project-file-links.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { requireCurrentProject, type AgentToolContext } from './agent-tool-context.js';
import { imagePreview, PREVIEW_LONG_EDGE, videoFramePreview, type PreviewBindings } from './media-previews.js';
import { guardedTool, toolError } from './tool-results.js';

const MAX_PREVIEWS = 8;
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.tif', '.tiff']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.m4v', '.mkv']);

export function registerViewTool(server: McpServer, context: AgentToolContext): void {
  server.registerTool('renku_view', {
    title: 'Look at project images and video frames',
    description: `Previews of images in the current project (up to ${PREVIEW_LONG_EDGE.toLocaleString('en-US')} pixels on the long edge), and frames from videos at videoTimes (seconds; default the first frame). At most ${MAX_PREVIEWS} previews per call.`,
    inputSchema: {
      paths: z.array(z.string().min(1).max(1024)).min(1).max(MAX_PREVIEWS),
      videoTimes: z.array(z.number().min(0)).max(MAX_PREVIEWS).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => await view(context, input.paths, input.videoTimes)));
}

/** Each preview to make: an image, or a video at one time. */
function previewWork(paths: readonly string[], videoTimes: readonly number[] | undefined): { path: string; time?: number }[] {
  const times = videoTimes && videoTimes.length > 0 ? videoTimes : [0];
  const work = paths.flatMap((projectPath) => {
    const extension = path.posix.extname(projectPath).toLowerCase();
    if (IMAGE_EXTENSIONS.has(extension)) return [{ path: projectPath }];
    if (VIDEO_EXTENSIONS.has(extension)) return times.map((time) => ({ path: projectPath, time }));
    throw toolError('CLOUD_VIEW_UNSUPPORTED', `${projectPath} is not an image or video renku_view can show.`);
  });
  if (work.length > MAX_PREVIEWS) {
    throw toolError('CLOUD_VIEW_UNSUPPORTED', `That is ${work.length} previews; at most ${MAX_PREVIEWS} fit in one call.`, 'Ask for fewer paths or video times.');
  }
  return work;
}

/** The Project object names each file's blob; the front door reads it from R2 and has Cloudflare resize it. */
async function view(context: AgentToolContext, paths: string[], videoTimes: number[] | undefined): Promise<CallToolResult> {
  const work = previewWork(paths, videoTimes);
  const { object } = await requireCurrentProject(context);
  const sources = new Map((await unwrapRpc(object.viewSources([...new Set(work.map((item) => item.path))])) as ViewSource[]).map((source) => [source.path, source]));
  const bindings = context.env as unknown as PreviewBindings;
  const content: CallToolResult['content'] = [];
  for (const item of work) {
    const source = sources.get(item.path)!;
    const preview = item.time === undefined
      ? await imagePreview({ bucket: context.env.RENKU_BUCKET, bindings, source })
      : await videoFramePreview({ bucket: context.env.RENKU_BUCKET, bindings, source, seconds: item.time });
    content.push({ type: 'text', text: item.time === undefined ? item.path : `${item.path} at ${item.time}s` });
    content.push({ type: 'image', data: preview.data, mimeType: preview.mimeType });
  }
  return { content };
}
