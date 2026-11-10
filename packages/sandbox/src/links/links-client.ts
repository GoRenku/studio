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

  protected async post(path: string, body: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (error) {
      throw new StructuredError({ code: 'SANDBOX_LINKS_UNREACHABLE', message: `Could not reach the Renku links service: ${error instanceof Error ? error.message : String(error)}` });
    }
    const text = await response.text();
    if (!response.ok) {
      const failure = parseFailure(text);
      throw new StructuredError({ code: failure?.code ?? 'SANDBOX_LINKS_REQUEST_FAILED', message: failure?.message ?? `The Renku links service answered ${response.status}.`, suggestion: failure?.suggestion });
    }
    return JSON.parse(text) as unknown;
  }
}

function parseFailure(text: string): { code: string; message: string; suggestion?: string } | undefined {
  try {
    return (JSON.parse(text) as { error?: { code: string; message: string; suggestion?: string } }).error;
  } catch {
    return undefined;
  }
}
