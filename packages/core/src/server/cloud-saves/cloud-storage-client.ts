import { StructuredError } from '@gorenku/studio-diagnostics';

/** One save of one project, as the front door records it. */
export interface SaveRecord {
  saveId: string;
  projectId: string;
  projectFolder: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
}

export interface StoredProject {
  projectId: string;
  latest: SaveRecord | null;
}

export interface TemporaryFileEntry {
  path: string;
  size: number;
  modifiedAt: string;
}

export type SavePiece = 'database' | 'file-list';

export type CloudStorageHeaders = Readonly<Record<string, string>> | (() => Promise<Readonly<Record<string, string>>>);

/**
 * A client for Renku Cloud's storage API. The sandbox reaches it at its
 * internal host with no credentials; `renku cloud upload` reaches the
 * project-upload subset of it with the person's sign-in token.
 */
export class CloudStorageClient {
  /** `headers` may be a function, so a long upload can renew its sign-in token between requests. */
  constructor(private readonly origin: string, private readonly headers: CloudStorageHeaders = {}) {}

  async listProjects(): Promise<StoredProject[]> {
    return ((await this.json('GET', '/projects')) as { projects: StoredProject[] }).projects;
  }

  async hasStoredFile(projectId: string, hash: string): Promise<boolean> {
    const response = await this.send('HEAD', `/projects/${projectId}/stored-files/${hash}`, { allowNotFound: true });
    return response.status === 200;
  }

  async putStoredFile(projectId: string, hash: string, body: Buffer): Promise<void> {
    await this.send('PUT', `/projects/${projectId}/stored-files/${hash}`, { body });
  }

  async createStoredFileUpload(projectId: string, hash: string): Promise<string | null> {
    const created = (await this.json('POST', `/projects/${projectId}/stored-files/${hash}/uploads`)) as { uploadId?: string };
    return created.uploadId ?? null;
  }

  async putStoredFilePart(projectId: string, hash: string, uploadId: string, partNumber: number, body: Buffer): Promise<{ partNumber: number; etag: string }> {
    return (await this.json('PUT', `/projects/${projectId}/stored-files/${hash}/uploads/${uploadId}/parts/${partNumber}`, body)) as { partNumber: number; etag: string };
  }

  async completeStoredFileUpload(projectId: string, hash: string, uploadId: string, parts: { partNumber: number; etag: string }[]): Promise<void> {
    await this.send('POST', `/projects/${projectId}/stored-files/${hash}/uploads/${uploadId}/complete`, { body: JSON.stringify({ parts }), headers: { 'Content-Type': 'application/json' } });
  }

  async openStoredFile(projectId: string, hash: string): Promise<ReadableStream<Uint8Array>> {
    return bodyOf(await this.send('GET', `/projects/${projectId}/stored-files/${hash}`));
  }

  async putSavePiece(projectId: string, saveId: string, piece: SavePiece, body: Buffer): Promise<void> {
    await this.send('PUT', `/projects/${projectId}/saves/${saveId}/${piece}`, { body });
  }

  async getSavePiece(projectId: string, saveId: string, piece: SavePiece): Promise<Buffer> {
    return Buffer.from(await (await this.send('GET', `/projects/${projectId}/saves/${saveId}/${piece}`)).arrayBuffer());
  }

  async recordSave(projectId: string, saveId: string, input: { expectedLatest: string | null; projectFolder: string; fileCount: number; totalBytes: number }): Promise<SaveRecord> {
    return ((await this.json('POST', `/projects/${projectId}/saves/${saveId}/record`, JSON.stringify(input))) as { recorded: SaveRecord }).recorded;
  }

  async listTemporaryFiles(projectId: string): Promise<TemporaryFileEntry[]> {
    return ((await this.json('GET', `/projects/${projectId}/temporary-files`)) as { files: TemporaryFileEntry[] }).files;
  }

  async putTemporaryFile(projectId: string, relativePath: string, body: Buffer, modifiedAt: string): Promise<void> {
    await this.send('PUT', `/projects/${projectId}/temporary-files/${encodePath(relativePath)}`, { body, headers: { 'X-Renku-Modified-At': modifiedAt } });
  }

  async deleteTemporaryFile(projectId: string, relativePath: string): Promise<void> {
    await this.send('DELETE', `/projects/${projectId}/temporary-files/${encodePath(relativePath)}`);
  }

  async openTemporaryFile(projectId: string, relativePath: string): Promise<ReadableStream<Uint8Array>> {
    return bodyOf(await this.send('GET', `/projects/${projectId}/temporary-files/${encodePath(relativePath)}`));
  }

  /**
   * Project uploads only: refuses, before anything is sent, a project the
   * account already has or a folder name another project uses.
   */
  async checkProjectUpload(projectId: string, projectFolder: string): Promise<void> {
    await this.send('POST', `/projects/${projectId}/upload-check`, { body: JSON.stringify({ projectFolder }), headers: { 'Content-Type': 'application/json' } });
  }

  /** Puts the sample film release the sandbox shows into the account, inside storage; the account's sample project is then its latest save. */
  async placeSampleFilm(release: { projectId: string; saveId: string }): Promise<SaveRecord> {
    return ((await this.json('POST', '/sample-film/placements', JSON.stringify(release))) as { placed: SaveRecord }).placed;
  }

  async putSettings(body: Buffer): Promise<void> {
    await this.send('PUT', '/settings', { body });
  }

  async getSettings(): Promise<Buffer | null> {
    const response = await this.send('GET', '/settings', { allowNotFound: true });
    return response.status === 404 ? null : Buffer.from(await response.arrayBuffer());
  }

  private async json(method: string, path: string, body?: Buffer | string): Promise<unknown> {
    return await (await this.send(method, path, { body, headers: typeof body === 'string' ? { 'Content-Type': 'application/json' } : {} })).json();
  }

  private async send(method: string, path: string, options: { body?: Buffer | string; headers?: Record<string, string>; allowNotFound?: boolean } = {}): Promise<Response> {
    const headers = typeof this.headers === 'function' ? await this.headers() : this.headers;
    let response: Response;
    try {
      response = await fetch(`${this.origin}${path}`, { method, body: options.body, headers: { ...headers, ...options.headers } });
    } catch (error) {
      throw new StructuredError({
        code: 'CORE_CLOUD_STORAGE_UNREACHABLE',
        message: `Could not reach Renku storage for ${method} ${path}: ${error instanceof Error ? error.message : String(error)}`,
        suggestion: 'Try again; files already in storage are not sent again.',
      });
    }
    if (response.ok || (options.allowNotFound && response.status === 404)) {
      return response;
    }
    throw await storageFailure(response, method, path);
  }
}

async function storageFailure(response: Response, method: string, path: string): Promise<StructuredError> {
  const text = await response.text();
  try {
    const failure = (JSON.parse(text) as { error: { code: string; message: string; suggestion?: string } }).error;
    return new StructuredError({ code: failure.code, message: failure.message, suggestion: failure.suggestion });
  } catch {
    return new StructuredError({ code: 'CORE_CLOUD_STORAGE_REQUEST_FAILED', message: `Renku storage answered ${response.status} to ${method} ${path}: ${text.slice(0, 200)}` });
  }
}

function bodyOf(response: Response): ReadableStream<Uint8Array> {
  if (!response.body) {
    throw new StructuredError({ code: 'CORE_CLOUD_STORAGE_REQUEST_FAILED', message: 'Renku storage returned an empty body.' });
  }
  return response.body;
}

function encodePath(relativePath: string): string {
  return relativePath.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}
