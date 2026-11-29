import type { ProjectFileDelivery } from '@gorenku/studio-core/server';

/**
 * The internal response header that names a stored object for the cloud
 * front door to stream. Studio sets it on an empty response; the front door
 * reads it only on responses from its own Durable Objects, removes it, and
 * never sends it to a client.
 */
export const STORED_OBJECT_RESPONSE_HEADER = 'Renku-Stored-Object';

/** What the header holds, as JSON: the object, its bytes' SHA-256 and size, and the content type to serve it with. */
export interface StoredObjectResponseDescription {
  key: string;
  sha256: string;
  size: number;
  contentType: string;
}

/**
 * The response for a Project file whose bytes are a stored object: no body,
 * the headers Studio chose for the file, and the stored-object header.
 */
export function storedObjectResponse(
  delivery: Extract<ProjectFileDelivery, { kind: 'storedObject' }>,
  input: { contentType: string; headers?: Record<string, string> },
): Response {
  const description: StoredObjectResponseDescription = {
    key: delivery.key,
    sha256: delivery.sha256,
    size: delivery.size,
    contentType: input.contentType,
  };
  return new Response(null, {
    status: 200,
    headers: { ...input.headers, [STORED_OBJECT_RESPONSE_HEADER]: JSON.stringify(description) },
  });
}
