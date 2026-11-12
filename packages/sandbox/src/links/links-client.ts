import { StructuredError } from '@gorenku/studio-diagnostics';

/** The front door intercepts this host for the account's own sandbox and signs links for it. */
export const LINKS_API_ORIGIN = 'http://links.renku.internal';

export interface SignedLink {
  url: string;
  expiresAt: string;
}

/** The sandbox's client for the front door's links API; the sandbox never holds a signing key. */
export class LinksClient {
  constructor(private readonly origin: string = LINKS_API_ORIGIN) {}

  async createMediaLink(projectName: string, projectRelativePath: string): Promise<SignedLink> {
    return (await this.post('/media', { projectName, path: projectRelativePath })) as SignedLink;
  }

  async createDownloadLink(projectId: string, hash: string, fileName: string): Promise<SignedLink> {
    return (await this.post('/downloads', { projectId, hash, fileName })) as SignedLink;
  }

  /** A 24-hour link a provider fetches a stored file from, served with its real content type. */
  async createProviderInputLink(projectId: string, hash: string, fileName: string, contentType: string): Promise<SignedLink> {
    return (await this.post('/provider-inputs', { projectId, hash, fileName, contentType })) as SignedLink;
  }

  async createUploadLink(projectName: string, fileName: string, size: number, placement: UploadPlacement): Promise<{ uploadUrl: string; expiresAt: string }> {
    return (await this.post('/uploads', { projectName, fileName, size, ...placement })) as { uploadUrl: string; expiresAt: string };
  }

  /** The front door fetches the address, since the sandbox has no Internet access. */
  async fetchIntoUploads(url: string, projectName: string, fileName: string | undefined, placement: UploadPlacement): Promise<PendingUpload> {
    return ((await this.post('/uploads/from-url', { url, projectName, fileName, ...placement })) as { upload: PendingUpload }).upload;
  }

  async listPendingUploads(): Promise<PendingUpload[]> {
    return ((await (await this.send('GET', '/uploads')).json()) as { uploads: PendingUpload[] }).uploads;
  }

  async openPendingUpload(key: string): Promise<ReadableStream<Uint8Array>> {
    const response = await this.send('GET', `/uploads/${encodeKey(key)}`);
    if (!response.body) {
      throw new StructuredError({ code: 'SANDBOX_LINKS_REQUEST_FAILED', message: `Pending upload ${key} has no body.` });
    }
    return response.body;
  }

  async deletePendingUpload(key: string): Promise<void> {
    await this.send('DELETE', `/uploads/${encodeKey(key)}`);
  }

  protected async post(path: string, body: unknown): Promise<unknown> {
    return (await (await this.send('POST', path, JSON.stringify(body))).json()) as unknown;
  }

  private async send(method: string, path: string, body?: string): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${this.origin}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body });
    } catch (error) {
      throw new StructuredError({ code: 'SANDBOX_LINKS_UNREACHABLE', message: `Could not reach the Renku links service: ${error instanceof Error ? error.message : String(error)}` });
    }
    if (!response.ok) {
      const failure = parseFailure(await response.text());
      throw new StructuredError({ code: failure?.code ?? 'SANDBOX_LINKS_REQUEST_FAILED', message: failure?.message ?? `The Renku links service answered ${response.status}.`, suggestion: failure?.suggestion });
    }
    return response;
  }
}

/** Where an upload lands in its project: a project-relative folder under tmp/, and whether a tar archive is unpacked there. */
export interface UploadPlacement {
  folder: string;
  unpack: boolean;
}

/** An upload waiting at the front door to be pulled into its project, with the placement it was sent with. */
export interface PendingUpload extends UploadPlacement {
  key: string;
  projectName: string;
  fileName: string;
  size: number;
}

function encodeKey(key: string): string {
  return key.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

function parseFailure(text: string): { code: string; message: string; suggestion?: string } | undefined {
  try {
    return (JSON.parse(text) as { error?: { code: string; message: string; suggestion?: string } }).error;
  } catch {
    return undefined;
  }
}
