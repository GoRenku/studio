// In-memory stand-in for the R2 binding methods the front door uses, for Node tests.
interface StoredObject {
  key: string;
  bytes: Uint8Array;
  etag: string;
  uploaded: Date;
  customMetadata: Record<string, string>;
  contentType?: string;
}

async function readBytes(value: unknown): Promise<Uint8Array> {
  if (value === null || value === undefined) return new Uint8Array();
  if (typeof value === 'string') return new TextEncoder().encode(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new Uint8Array(await new Response(value as ReadableStream).arrayBuffer());
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
}

export class MemoryBucket {
  readonly objects = new Map<string, StoredObject>();
  private uploads = new Map<string, { key: string; parts: Map<number, Uint8Array> }>();
  private etagCounter = 0;

  async head(key: string) {
    const object = this.objects.get(key);
    return object ? this.describe(object) : null;
  }

  async get(key: string, options?: { range?: Headers | { offset: number; length: number } }) {
    const object = this.objects.get(key);
    if (!object) return null;
    const range = options?.range instanceof Headers ? headerRange(options.range, object.bytes.length) : options?.range;
    const offset = range?.offset ?? 0;
    const length = range?.length ?? object.bytes.length;
    const slice = object.bytes.slice(offset, offset + length);
    return {
      ...this.describe(object),
      range,
      body: new Response(slice).body,
      json: async () => JSON.parse(new TextDecoder().decode(slice)),
      text: async () => new TextDecoder().decode(slice),
      arrayBuffer: async () => slice.buffer,
    };
  }

  async put(key: string, value: unknown, options: { onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string }; sha256?: string; customMetadata?: Record<string, string>; httpMetadata?: { contentType?: string } } = {}) {
    const bytes = await readBytes(value);
    const existing = this.objects.get(key);
    if (options.onlyIf?.etagDoesNotMatch === '*' && existing) return null;
    if (options.onlyIf?.etagMatches !== undefined && existing?.etag !== options.onlyIf.etagMatches) return null;
    if (options.sha256 && (await sha256Hex(bytes)) !== options.sha256) {
      throw new Error('put: The SHA-256 checksum you specified did not match what we received.');
    }
    const object: StoredObject = { key, bytes, etag: `etag-${++this.etagCounter}`, uploaded: new Date(), customMetadata: options.customMetadata ?? {}, contentType: options.httpMetadata?.contentType };
    this.objects.set(key, object);
    return this.describe(object);
  }

  async delete(key: string) {
    this.objects.delete(key);
  }

  async list(options: { prefix?: string; delimiter?: string; cursor?: string; limit?: number } = {}) {
    const prefix = options.prefix ?? '';
    const keys = [...this.objects.keys()].filter((key) => key.startsWith(prefix)).sort();
    const delimitedPrefixes = new Set<string>();
    const objects = [];
    for (const key of keys) {
      const rest = key.slice(prefix.length);
      if (options.delimiter && rest.includes(options.delimiter)) {
        delimitedPrefixes.add(prefix + rest.slice(0, rest.indexOf(options.delimiter) + 1));
      } else {
        objects.push(this.describe(this.objects.get(key)!));
      }
    }
    const start = Number(options.cursor ?? 0);
    const limit = options.limit ?? 2;
    const page = objects.slice(start, start + limit);
    const truncated = start + limit < objects.length;
    return { objects: page, delimitedPrefixes: start === 0 ? [...delimitedPrefixes] : [], truncated, cursor: truncated ? String(start + limit) : undefined };
  }

  async createMultipartUpload(key: string) {
    const uploadId = `upload-${this.uploads.size + 1}`;
    this.uploads.set(uploadId, { key, parts: new Map() });
    return this.resumeMultipartUpload(key, uploadId);
  }

  resumeMultipartUpload(key: string, uploadId: string) {
    return {
      uploadId,
      uploadPart: async (partNumber: number, value: unknown) => {
        this.uploads.get(uploadId)!.parts.set(partNumber, await readBytes(value));
        return { partNumber, etag: `part-${partNumber}` };
      },
      complete: async (parts: { partNumber: number }[]) => {
        const upload = this.uploads.get(uploadId)!;
        const chunks = parts.map((part) => upload.parts.get(part.partNumber)!);
        const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
        return this.put(key, bytes);
      },
    };
  }

  private describe(object: StoredObject) {
    return {
      key: object.key,
      size: object.bytes.length,
      etag: object.etag,
      httpEtag: `"${object.etag}"`,
      uploaded: object.uploaded,
      customMetadata: object.customMetadata,
      writeHttpMetadata: (headers: Headers) => {
        if (object.contentType) headers.set('Content-Type', object.contentType);
      },
    };
  }
}

function headerRange(headers: Headers, size: number): { offset: number; length: number } | undefined {
  const rangeHeader = headers.get('Range');
  if (!rangeHeader) return undefined;
  const [start, end] = rangeHeader.replace('bytes=', '').split('-').map(Number);
  return { offset: start!, length: (Number.isFinite(end) ? end! : size - 1) - start! + 1 };
}

/** An Env with the memory bucket and a per-account stored-bytes counter. */
export function memoryEnv(options: { quotaBytes?: number } = {}) {
  const bucket = new MemoryBucket();
  const usage = new Map<string, number>();
  const newSavesShown: string[] = [];
  const env = {
    RENKU_BUCKET: bucket,
    RENKU_SANDBOX: {
      getByName: (accountId: string) => ({
        reserveStoredBytes: async (bytes: number, limit: number) => {
          const current = usage.get(accountId) ?? 0;
          if (current + bytes > Math.min(limit, options.quotaBytes ?? limit)) return false;
          usage.set(accountId, current + bytes);
          return true;
        },
        releaseStoredBytes: async (bytes: number) => {
          usage.set(accountId, Math.max(0, (usage.get(accountId) ?? 0) - bytes));
        },
        showNewSaves: async () => {
          newSavesShown.push(accountId);
          return 'next-wake' as const;
        },
      }),
    },
  };
  return { env: env as unknown as Env, bucket, usage, newSavesShown };
}
