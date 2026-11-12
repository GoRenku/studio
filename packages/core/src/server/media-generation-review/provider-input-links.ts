import type { ProjectRelativePath } from '../../client/project/index.js';
import { ProjectDataError } from '../project-data-error.js';

/** A link a provider fetches one Project file from, as a reference input, served with the file's real type. */
export interface ProviderInputLink {
  path: ProjectRelativePath;
  url: string;
  expiresAt: string;
  contentType: string;
}

/**
 * Issues provider-input links for Project files. Renku Cloud's sandbox
 * issues them; Renku on a person's own computer has no issuer, because its
 * providers receive files through Renku's own upload.
 */
export interface ProviderInputLinkIssuer {
  issueLinks(input: { projectFolder: string; paths: readonly ProjectRelativePath[] }): Promise<ProviderInputLink[]>;
}

/** The issuer that asks the sandbox's control route at `url`, `POST {projectFolder, paths}`. */
export function createProviderInputLinkClient(url: string, fetchLinks: typeof fetch = globalThis.fetch): ProviderInputLinkIssuer {
  return {
    async issueLinks({ projectFolder, paths }) {
      let response: Response;
      try {
        response = await fetchLinks(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectFolder, paths }),
        });
      } catch (error) {
        throw linksFailed(`The provider-input link service at ${url} could not be reached.`, error instanceof Error ? error.message : undefined);
      }
      const body = await response.json().catch(() => null) as unknown;
      if (!response.ok) {
        const failure = readFailure(body);
        throw linksFailed(failure?.message ?? `The provider-input link service answered ${response.status}.`, failure?.code);
      }
      return readLinks(body, paths);
    },
  };
}

function readLinks(body: unknown, paths: readonly ProjectRelativePath[]): ProviderInputLink[] {
  const links = isRecord(body) && Array.isArray(body.links) ? body.links : null;
  const valid = links?.length === paths.length && links.every((link, index) => isRecord(link)
    && link.path === paths[index]
    && typeof link.url === 'string'
    && typeof link.expiresAt === 'string'
    && typeof link.contentType === 'string');
  if (!valid) {
    throw linksFailed('The provider-input link service answered without one link per file.');
  }
  return links as ProviderInputLink[];
}

function readFailure(body: unknown): { code?: string; message?: string } | null {
  const error = isRecord(body) && isRecord(body.error) ? body.error : null;
  return error
    ? {
        ...(typeof error.code === 'string' ? { code: error.code } : {}),
        ...(typeof error.message === 'string' ? { message: error.message } : {}),
      }
    : null;
}

function linksFailed(message: string, detail?: string): ProjectDataError {
  return new ProjectDataError('CORE_PROVIDER_INPUT_LINKS_FAILED', message, {
    suggestion: detail ? `${detail}. Check the referenced files are in the Project, then try again.` : 'Try again.',
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
