import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ProjectFileLink, ViewSource } from '../project-object/project-file-links.js';
import { unwrapRpc } from '../rpc/rpc-result.js';
import { requireCurrentProject, type AgentToolContext } from './agent-tool-context.js';
import { imagePreview, PREVIEW_LONG_EDGE, type PreviewBindings } from './media-previews.js';
import { guardedTool, toolError } from './tool-results.js';

const MAX_PATHS = 8;
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.tif', '.tiff']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.m4v', '.mkv']);

export function registerViewTool(server: McpServer, context: AgentToolContext): void {
  server.registerTool('renku_view', {
    title: 'Look at project images',
    description: `Previews of images in the current project, up to ${PREVIEW_LONG_EDGE.toLocaleString('en-US')} pixels on the long edge, at most ${MAX_PATHS} per call. A video gets a one-hour download link instead: take its frames on your computer, for example with ffmpeg.`,
    inputSchema: { paths: z.array(z.string().min(1).max(1024)).min(1).max(MAX_PATHS) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => guardedTool(async () => await view(context, input.paths)));
}

type ViewKind = 'image' | 'video';

function viewKind(projectPath: string): ViewKind {
  const extension = path.posix.extname(projectPath).toLowerCase();
  if (IMAGE_EXTENSIONS.has(extension)) return 'image';
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  throw toolError('CLOUD_VIEW_UNSUPPORTED', `${projectPath} is not an image or video renku_view can show.`);
}

/** What the agent reads for a video: where to download it, and that frames are its own work. */
function videoNote(link: ProjectFileLink): string {
  const fileName = path.posix.basename(link.path);
  return `${link.path} is a video. Renku Cloud stores and serves files and takes no frames; take them on your computer. Download it (link valid until ${link.expiresAt}): curl -o "${fileName}" "${link.url}", then for example ffmpeg -ss 2.5 -i "${fileName}" -frames:v 1 frame.jpg.`;
}

/**
 * Images: the Project object names each file's blob, and the front door reads
 * it from R2 and has Cloudflare Images resize it. Videos: the Project object
 * signs a download link.
 */
async function view(context: AgentToolContext, paths: string[]): Promise<CallToolResult> {
  const kinds = paths.map((projectPath) => ({ path: projectPath, kind: viewKind(projectPath) }));
  const { object } = await requireCurrentProject(context);
  const images = [...new Set(kinds.filter((item) => item.kind === 'image').map((item) => item.path))];
  const videos = [...new Set(kinds.filter((item) => item.kind === 'video').map((item) => item.path))];
  const sources = new Map(images.length > 0 ? (await unwrapRpc(object.viewSources(images)) as ViewSource[]).map((source) => [source.path, source]) : []);
  const links = new Map(videos.length > 0 ? (await unwrapRpc(object.linkFiles(videos, 'download'))).map((link) => [link.path, link]) : []);
  const bindings = context.env as unknown as PreviewBindings;
  const content: CallToolResult['content'] = [];
  for (const item of kinds) {
    if (item.kind === 'video') {
      content.push({ type: 'text', text: videoNote(links.get(item.path)!) });
      continue;
    }
    const source = sources.get(item.path)!;
    const preview = await imagePreview({ bucket: context.env.RENKU_BUCKET, bindings, image: { path: source.path, blobKey: source.blobKey } });
    content.push({ type: 'text', text: item.path });
    content.push({ type: 'image', data: preview.data, mimeType: preview.mimeType });
  }
  return { content };
}
