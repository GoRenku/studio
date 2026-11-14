import path from 'node:path';
import type { ProjectRelativePath } from '../../client/index.js';

/** The content types of the image, video and audio files Projects hold, by extension. */
export const PROJECT_MEDIA_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.apng': 'image/apng', '.avif': 'image/avif', '.gif': 'image/gif',
  '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.flac': 'audio/flac', '.m4a': 'audio/mp4',
};

/** The content types of the text and document files Projects hold, by extension. */
const PROJECT_DOCUMENT_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.fdx': 'application/xml',
};

/**
 * The content type a Project file is stored and delivered with, from its
 * extension; files of any other kind are `application/octet-stream`. Asset
 * file records keep their own MIME types.
 */
export function contentTypeForProjectFile(projectPath: ProjectRelativePath): string {
  const extension = path.extname(projectPath).toLowerCase();
  return PROJECT_MEDIA_CONTENT_TYPES[extension] ?? PROJECT_DOCUMENT_CONTENT_TYPES[extension] ?? 'application/octet-stream';
}
