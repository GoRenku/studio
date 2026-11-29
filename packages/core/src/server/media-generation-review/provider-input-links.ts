import type { ProjectRelativePath } from '../../client/project/index.js';

/** A link a provider fetches one Project file from, as a reference input, served with the file's real type. */
export interface ProviderInputLink {
  path: ProjectRelativePath;
  url: string;
  expiresAt: string;
  contentType: string;
}

/**
 * Issues provider-input links for Project files. Renku Cloud's Project
 * object issues them; Renku on a person's own computer has no issuer, because its
 * providers receive files through Renku's own upload.
 */
export interface ProviderInputLinkIssuer {
  issueLinks(input: { projectFolder: string; paths: readonly ProjectRelativePath[] }): Promise<ProviderInputLink[]>;
}
