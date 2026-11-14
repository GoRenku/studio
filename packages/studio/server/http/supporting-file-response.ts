import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ResolvedProjectSupportingFile } from '@gorenku/studio-core/server';
import { storedObjectResponse } from './stored-object-response.js';

const previewTypes: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8', '.json': 'text/plain; charset=utf-8',
  '.xml': 'text/plain; charset=utf-8', '.fdx': 'text/plain; charset=utf-8',
  '.html': 'text/plain; charset=utf-8', '.svg': 'text/plain; charset=utf-8',
};

function supportingFilePreviewType(fileName: string): string | null {
  return previewTypes[path.extname(fileName).toLowerCase()] ?? null;
}

export async function supportingFileResponse(
  resolved: ResolvedProjectSupportingFile,
  download: boolean,
): Promise<Response> {
  const fileName = path.basename(resolved.supportingFile.assetFile.projectRelativePath);
  const previewType = supportingFilePreviewType(fileName);
  const disposition = download || !previewType ? 'attachment' : 'inline';
  const encodedName = encodeURIComponent(fileName)
    .replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  const contentType = download ? 'application/octet-stream' : previewType ?? 'application/octet-stream';
  const headers = {
    'Content-Disposition': `${disposition}; filename*=UTF-8''${encodedName}`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  };
  if (resolved.delivery.kind === 'storedObject') {
    return storedObjectResponse(resolved.delivery, { contentType, headers });
  }
  const { absolutePath } = resolved.delivery;
  const stat = await fs.promises.stat(absolutePath);
  return new Response(Readable.toWeb(fs.createReadStream(absolutePath)) as ReadableStream<Uint8Array>, {
    headers: { ...headers, 'Content-Type': contentType, 'Content-Length': String(stat.size) },
  });
}

