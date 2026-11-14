import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { StructuredError } from '@gorenku/studio-diagnostics';
import { readMediaGenerationReferenceProjectFile, type StudioProjectRef } from '@gorenku/studio-core/server';
import type { ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import type { PanelMediaDelivery } from './media-delivery.js';

/**
 * The project files one panel may read, as plain data so panel records can be
 * stored. A media id carries its project-relative path plus a signature made
 * with this panel's own key, so only paths this server offered can be read back.
 */
export interface PanelMediaRegistry {
  scheme: string;
  sessionId: string;
  key: string;
}

export function createPanelMediaRegistry(scheme: string, sessionId: string): PanelMediaRegistry {
  return { scheme, sessionId, key: randomBytes(32).toString('base64url') };
}

export function panelMediaUri(registry: PanelMediaRegistry, projectRelativePath: string): string {
  const encodedPath = Buffer.from(projectRelativePath, 'utf8').toString('base64url');
  return `${registry.scheme}://${registry.sessionId}/media/${encodedPath}.${signature(registry, projectRelativePath)}`;
}

export function panelMediaPath(registry: PanelMediaRegistry, mediaId: string): string | undefined {
  const [encodedPath, signed, ...rest] = mediaId.split('.');
  if (!encodedPath || !signed || rest.length > 0) return undefined;
  const projectRelativePath = Buffer.from(encodedPath, 'base64url').toString('utf8');
  const expected = Buffer.from(signature(registry, projectRelativePath));
  const actual = Buffer.from(signed);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? projectRelativePath : undefined;
}

function signature(registry: PanelMediaRegistry, projectRelativePath: string): string {
  return createHmac('sha256', registry.key).update(projectRelativePath).digest('base64url');
}

export interface PanelMediaSource {
  projectRef: StudioProjectRef;
  media: PanelMediaRegistry;
}

/** Serves `<scheme>://{sessionId}/media/{mediaId}` for a registered project file, in the way the runtime delivers panel media. */
export async function readPanelMedia(input: {
  uri: string;
  scheme: string;
  source: (sessionId: string) => PanelMediaSource;
  notFound: () => StructuredError;
  delivery: PanelMediaDelivery;
  homeDir?: string;
}): Promise<ReadResourceResult> {
  const parsed = new URL(input.uri);
  const [segment, mediaId, ...remaining] = parsed.pathname.slice(1).split('/');
  if (parsed.protocol !== `${input.scheme}:` || segment !== 'media' || !mediaId || remaining.length > 0 || parsed.search || parsed.hash) {
    throw input.notFound();
  }
  const { projectRef, media } = input.source(parsed.hostname);
  const projectRelativePath = panelMediaPath(media, mediaId);
  if (!projectRelativePath) throw input.notFound();
  const file = await readMediaGenerationReferenceProjectFile({
    projectName: projectRef.name,
    projectRelativePath,
    expectedProjectId: projectRef.id,
    homeDir: input.homeDir,
  });
  // Panels read their media from this computer.
  if (file.delivery.kind !== 'localFile') throw input.notFound();
  return await input.delivery.deliver({ uri: input.uri, absolutePath: file.delivery.absolutePath, mimeType: file.mimeType, projectName: projectRef.name, projectRelativePath }, input.notFound);
}
