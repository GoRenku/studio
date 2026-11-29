import path from 'node:path';
import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import type { ProjectRelativePath, ProviderInputLinkIssuer } from '@gorenku/studio-core/server';
import { answerPath, type AnswerFiles } from '../commands/command-outputs.js';
import type { CloudProjectFileStore, StoredFile } from '../files/cloud-project-file-store.js';
import type { FolderArchiveMember } from '../files/folder-archive.js';
import { linkUrl, signLink, type LinkSigningEnv } from '../links/link-tokens.js';
import type { ProjectIdentity } from './project-identity.js';

/**
 * `download`: a one-hour link that serves the file as a download.
 * `provider-input`: a 24-hour link a provider fetches, served with the file's real content type.
 */
export type ProjectFileLinkKind = 'download' | 'provider-input';

/** A link to one Project file, with the size and content type it is served with. */
export interface ProjectFileLink {
  path: string;
  url: string;
  expiresAt: string;
  size: number;
  contentType: string;
}

/** A folder as one `.tar` archive with a one-hour link, and the files it holds by Project path. */
export interface ProjectFolderArchive {
  folder: string;
  archiveUrl: string;
  expiresAt: string;
  files: { path: string; size: number }[];
}

/** A file renku_view previews: its blob, size and content type. */
export interface ViewSource {
  path: string;
  blobKey: string;
  size: number;
  contentType: string;
}

function downloadNotFound(projectPath: string, projectName: string, what: 'file' | 'folder', cause: StructuredError): StructuredError {
  return new StructuredError({
    code: 'CLOUD_DOWNLOAD_NOT_FOUND',
    message: `${projectPath} is not a ${what} in project ${projectName}: ${cause.message}`,
    suggestion: 'Pass a project-relative path such as cast/ada/candidate.png.',
  });
}

/**
 * The links a Project object signs for its own files: downloads and
 * provider inputs of one file, which the front door streams from R2 by blob
 * key, and folder archives, which the front door builds from the file index
 * and the blobs. Saved command answers are linked the same way.
 */
export class ProjectFileLinks {
  readonly #env: LinkSigningEnv;
  readonly #identity: ProjectIdentity;
  readonly #files: CloudProjectFileStore;

  constructor(input: { env: LinkSigningEnv; identity: ProjectIdentity; files: CloudProjectFileStore }) {
    this.#env = input.env;
    this.#identity = input.identity;
    this.#files = input.files;
  }

  async fileLink(projectPath: string, kind: ProjectFileLinkKind): Promise<ProjectFileLink> {
    const file = this.#storedFile(projectPath);
    const blob = { blobKey: file.blobKey, sha256: file.sha256, size: file.size, fileName: path.posix.basename(file.path) };
    const { token, expiresAt } = kind === 'download'
      ? await signLink(this.#env, { kind: 'download', accountId: this.#identity.accountId, ...blob })
      : await signLink(this.#env, { kind: 'provider-input', accountId: this.#identity.accountId, contentType: file.contentType, ...blob });
    return { path: file.path, url: linkUrl(this.#env, kind, token), expiresAt, size: file.size, contentType: file.contentType };
  }

  async folderArchive(folder: string): Promise<ProjectFolderArchive> {
    const normalized = folder.replace(/\/+$/, '') as ProjectRelativePath;
    const { files } = this.#storedFolder(normalized);
    const { token, expiresAt } = await signLink(this.#env, {
      kind: 'folder', accountId: this.#identity.accountId, projectId: this.#identity.projectId, folder: normalized, archiveName: `${path.posix.basename(normalized)}.tar`,
    });
    return { folder: normalized, archiveUrl: linkUrl(this.#env, 'folder', token), expiresAt, files: files.map((file) => ({ path: file.path, size: file.size })) };
  }

  /** The blobs of files the front door previews for the agent, by Project path. */
  viewSources(paths: readonly string[]): ViewSource[] {
    return paths.map((projectPath) => {
      const file = this.#storedFile(projectPath);
      return { path: file.path, blobKey: file.blobKey, size: file.size, contentType: file.contentType };
    });
  }

  /** The members of a folder's archive, by path inside the folder, for the front door to stream. */
  archiveMembers(folder: string): FolderArchiveMember[] {
    const { files, folders } = this.#storedFolder(folder as ProjectRelativePath);
    const inside = (projectPath: string) => projectPath.slice(folder.length + 1);
    return [
      ...folders.map((entry): FolderArchiveMember => ({ kind: 'folder', path: inside(entry), modifiedMs: this.#files.stat(entry)!.modifiedMs })),
      ...files.map((file): FolderArchiveMember => ({ kind: 'file', path: inside(file.path), modifiedMs: file.modifiedMs, size: file.size, blobKey: file.blobKey })),
    ].sort((left, right) => (left.path < right.path ? -1 : Number(left.path > right.path)));
  }

  /** The members of the whole Project's archive, apart from tmp/, by Project path. */
  projectArchiveMembers(): FolderArchiveMember[] {
    const { files, folders } = this.#files.storedProject();
    return [
      ...folders.map((folder): FolderArchiveMember => ({ kind: 'folder', path: folder.path, modifiedMs: folder.modifiedMs })),
      ...files.map((file): FolderArchiveMember => ({ kind: 'file', path: file.path, modifiedMs: file.modifiedMs, size: file.size, blobKey: file.blobKey })),
    ].sort((left, right) => (left.path < right.path ? -1 : Number(left.path > right.path)));
  }

  /** The Project's folders apart from tmp/, by path: each can be downloaded as one archive. */
  archiveFolders(): string[] {
    return this.#files.storedProject().folders.map((folder) => folder.path);
  }

  /** The provider-input link issuer of the commands this object runs. */
  providerInputIssuer(): ProviderInputLinkIssuer {
    return {
      issueLinks: async ({ paths }) => {
        const links = [];
        for (const projectPath of paths) {
          const link = await this.fileLink(projectPath, 'provider-input');
          links.push({ path: projectPath, url: link.url, expiresAt: link.expiresAt, contentType: link.contentType });
        }
        return links;
      },
    };
  }

  /** Saved answers live under tmp/answers/ in this Project and come back as download links. */
  answerFiles(): AnswerFiles {
    return {
      saveAnswer: async (runId, index, text) => {
        const projectPath = answerPath(runId, index) as ProjectRelativePath;
        await this.#files.writeText(projectPath, text);
        const link = await this.fileLink(projectPath, 'download');
        return { path: link.path, url: link.url, expiresAt: link.expiresAt, characters: text.length };
      },
    };
  }

  #storedFile(projectPath: string): StoredFile {
    try {
      return this.#files.storedFile(projectPath as ProjectRelativePath);
    } catch (error) {
      if (!isStructuredError(error)) throw error;
      throw downloadNotFound(projectPath, this.#identity.projectName, 'file', error);
    }
  }

  #storedFolder(folder: ProjectRelativePath): ReturnType<CloudProjectFileStore['storedFolder']> {
    try {
      return this.#files.storedFolder(folder);
    } catch (error) {
      if (!isStructuredError(error)) throw error;
      throw downloadNotFound(folder, this.#identity.projectName, 'folder', error);
    }
  }
}
