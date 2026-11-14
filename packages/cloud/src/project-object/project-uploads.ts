import type { ProjectRelativePath } from '@gorenku/studio-core/server';
import { FRONT_DOOR_UPLOAD_LIMIT_BYTES, type PendingUploads, type UploadPlacement } from '../files/pending-uploads.js';
import { presignBlobPut, type PresignedPutEnv } from '../files/presigned-blob-put.js';
import { LINK_LIFETIME_MS, linkUrl, signLink } from '../links/link-tokens.js';
import type { ProjectIdentity } from './project-identity.js';

/** A file on the agent's computer it will send: where it lands, its exact size, and over the front-door limit its SHA-256. */
export interface UploadLinkRequest extends UploadPlacement {
  size: number;
  sha256?: string;
}

/** Where the agent sends one file: a link, with the headers a presigned link needs, valid one hour. */
export interface UploadLink {
  path: ProjectRelativePath;
  uploadUrl: string;
  uploadHeaders?: Record<string, string>;
  expiresAt: string;
}

/** What signing upload links needs from the Worker's environment. */
export type UploadLinkEnv = Pick<Env, 'SESSION_SIGNING_KEY' | 'PUBLIC_ORIGIN'> & PresignedPutEnv;

/**
 * Upload links for a Project. Up to the front-door limit the bytes pass
 * through the front door's own link, which hashes them while streaming into
 * the blob. Larger files go straight to R2 with a one-hour presigned PUT
 * signed with the agent's SHA-256 as the payload hash, so R2 refuses bytes
 * that do not match and nothing is read back.
 */
export async function createUploadLinks(input: { env: UploadLinkEnv; identity: ProjectIdentity; pending: PendingUploads; requests: readonly UploadLinkRequest[] }): Promise<UploadLink[]> {
  const links: UploadLink[] = [];
  for (const request of input.requests) {
    const presigned = request.size > FRONT_DOOR_UPLOAD_LIMIT_BYTES;
    const { uploadId, blobKey, path } = await input.pending.create({ ...request, sha256: presigned ? request.sha256! : null });
    if (!presigned) {
      const { token, expiresAt } = await signLink(input.env, { kind: 'upload', accountId: input.identity.accountId, projectId: input.identity.projectId, uploadId, fileName: request.fileName, size: request.size });
      links.push({ path, uploadUrl: linkUrl(input.env, 'upload', token), expiresAt });
      continue;
    }
    links.push({
      path,
      uploadUrl: await presignBlobPut(input.env, blobKey, request.sha256!),
      uploadHeaders: { 'x-amz-content-sha256': request.sha256! },
      expiresAt: new Date(Date.now() + LINK_LIFETIME_MS).toISOString(),
    });
  }
  return links;
}
