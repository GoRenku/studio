import path from 'node:path';
import type { ProjectRelativePath } from '../../client/index.js';
import { PROJECT_MEDIA_CONTENT_TYPES } from '../project-files/project-file-content-types.js';
import type { ProjectMediaKind } from './types.js';

export function referenceMediaKindForProjectPath(projectRelativePath: ProjectRelativePath): ProjectMediaKind {
  const extension = path.extname(projectRelativePath).toLowerCase();
  if (['.apng', '.avif', '.gif', '.jpeg', '.jpg', '.png', '.webp'].includes(extension)) {
    return 'image';
  }
  if (['.mp4', '.mov', '.webm'].includes(extension)) {
    return 'video';
  }
  if (['.wav', '.mp3', '.ogg', '.flac', '.m4a'].includes(extension)) {
    return 'audio';
  }
  return 'file';
}

export function mimeTypeForProjectPath(
  projectRelativePath: ProjectRelativePath,
  mediaKind: ProjectMediaKind
): string {
  const extension = path.extname(projectRelativePath).toLowerCase();
  return PROJECT_MEDIA_CONTENT_TYPES[extension] ?? (mediaKind === 'file' ? 'application/octet-stream'
    : mediaKind === 'audio' ? 'audio/mpeg' : mediaKind === 'video' ? 'video/mp4' : 'image/png');
}
