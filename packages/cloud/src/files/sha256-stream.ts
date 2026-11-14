import { createHash } from 'node:crypto';

/**
 * Passes bytes through unchanged while it counts them and computes their
 * SHA-256, read once the stream has ended. In Wrangler's local runtime this
 * was as fast as Workers' crypto.DigestStream or faster at every chunk size
 * measured (4 KiB to 1 MiB), and it runs in the Node tests as well.
 */
export function sha256PassThrough(): { stream: TransformStream<Uint8Array, Uint8Array>; result(): { sha256: string; size: number } } {
  const hash = createHash('sha256');
  let size = 0;
  let sha256: string | null = null;
  const stream = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      hash.update(chunk);
      size += chunk.byteLength;
      controller.enqueue(chunk);
    },
    flush() {
      sha256 = hash.digest('hex');
    },
  });
  return {
    stream,
    result: () => {
      if (sha256 === null) throw new Error('The hashed stream has not ended.');
      return { sha256, size };
    },
  };
}

/** A stream whose length is known before it starts: R2 needs it for a streamed body, and a response sends it as Content-Length. */
export function withKnownLength(stream: ReadableStream<Uint8Array>, size: number): ReadableStream<Uint8Array> {
  return stream.pipeThrough(new FixedLengthStream(size));
}
