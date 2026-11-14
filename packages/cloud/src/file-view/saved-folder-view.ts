import { savePieceKey, storedFileKey, temporaryFileKey, temporaryFilesPrefix, type AccountScope } from '../storage/bucket-layout.js';
import { listAllObjects } from '../storage/bucket-listing.js';
import { pinnedProjectScope, type FileViewProps, type PinnedProject } from './saved-view-pin.js';

/** One file in the saved view, keyed `<project folder>/<project-relative path>`. */
export interface ViewFile {
  key: string;
  size: number;
  modifiedMs: number;
  etag: string;
  /** Where the bytes are in the bucket. */
  bucketKey: string;
}

export interface ViewListing {
  files: ViewFile[];
  folders: string[];
  /** The last key or folder returned when the listing stopped at its limit. */
  truncatedAfter: string | null;
}

interface SavedFileListEntry {
  path: string;
  hash: string;
  size: number;
  modifiedMs: number;
}

/** Saves never change, so a save's files are kept for later requests in the same isolate. */
const SAVE_FILES = new Map<string, ViewFile[]>();
const SAVE_FILES_LIMIT = 64;
/** Temporary files are listed once per wake and folder, since the pin leaves out later ones. */
const TEMPORARY_FILES = new Map<string, ViewFile[]>();
const TEMPORARY_FILES_LIMIT = 64;

const TEMPORARY_FOLDER = 'tmp';

/**
 * The pinned saves laid out as folders, the read-only lower layer of the
 * sandbox's project folders. The project database is never part of it: file
 * lists never include it, and the sandbox restores it separately.
 */
export class SavedFolderView {
  private readonly projects: Map<string, PinnedProject>;

  constructor(
    private readonly env: Env,
    private readonly props: FileViewProps
  ) {
    this.projects = new Map(props.pin.projects.map((project) => [project.projectFolder, project]));
  }

  /** The file at a key, or null when the key names no file. */
  async findFile(key: string): Promise<ViewFile | null> {
    const files = await this.filesOfFolder(firstSegment(key));
    const candidate = files?.[indexOf(files, key)];
    return candidate?.key === key ? candidate : null;
  }

  /** Whether some file lies under `folderKey`, which ends with a slash. */
  async hasFolder(folderKey: string): Promise<boolean> {
    const files = await this.filesOfFolder(firstSegment(folderKey));
    if (!files) {
      return false;
    }
    return files[indexOf(files, folderKey)]?.key.startsWith(folderKey) ?? false;
  }

  /** S3-style listing: files and folders directly under `prefix`, up to `limit` entries, after `after`. */
  async list(prefix: string, delimiter: string, after: string, limit: number): Promise<ViewListing> {
    const candidates = prefix.includes('/') ? (await this.filesOfFolder(firstSegment(prefix))) ?? [] : this.projectFolderMarkers(prefix);
    return listUnder(candidates, prefix, delimiter, after, limit);
  }

  /** At the top level only project folders exist; each is represented by one marker per folder. */
  private projectFolderMarkers(prefix: string): ViewFile[] {
    return [...this.projects.keys()]
      .filter((folder) => `${folder}/`.startsWith(prefix))
      .sort()
      .map((folder) => ({ key: `${folder}/`, size: 0, modifiedMs: 0, etag: '', bucketKey: '' }));
  }

  private async filesOfFolder(folder: string): Promise<ViewFile[] | null> {
    const project = this.projects.get(folder);
    if (!project) {
      return null;
    }
    const [saved, temporary] = await Promise.all([this.savedFiles(project), this.temporaryFiles(project)]);
    return [...saved, ...temporary].sort(byKey);
  }

  private async savedFiles(project: PinnedProject): Promise<ViewFile[]> {
    const scope = pinnedProjectScope(project, this.props);
    const cacheKey = `${scope.accountId}/${project.projectId}/${project.saveId}/${project.projectFolder}`;
    const cached = SAVE_FILES.get(cacheKey);
    if (cached) {
      return cached;
    }
    const object = await this.env.RENKU_BUCKET.get(savePieceKey(scope, project.projectId, project.saveId, 'file-list'));
    if (!object) {
      return [];
    }
    const fileList = (await new Response(object.body.pipeThrough(new DecompressionStream('gzip'))).json()) as { files: SavedFileListEntry[] };
    const files = fileList.files.map((entry) => ({
      key: `${project.projectFolder}/${entry.path}`,
      size: entry.size,
      modifiedMs: entry.modifiedMs,
      etag: entry.hash,
      bucketKey: storedFileKey(scope, project.projectId, entry.hash),
    }));
    remember(SAVE_FILES, SAVE_FILES_LIMIT, cacheKey, files);
    return files;
  }

  /** The person's temporary files as they were at the pin; the sample film has none. */
  private async temporaryFiles(project: PinnedProject): Promise<ViewFile[]> {
    if (project.source !== 'account') {
      return [];
    }
    const scope: AccountScope = this.props;
    const cacheKey = `${scope.accountId}/${project.projectId}/${this.props.pin.pinnedAt}`;
    const cached = TEMPORARY_FILES.get(cacheKey);
    if (cached) {
      return cached;
    }
    const prefix = temporaryFilesPrefix(scope, project.projectId);
    const { objects } = await listAllObjects(this.env.RENKU_BUCKET, { prefix, include: ['customMetadata'] });
    const files = objects
      .filter((object) => object.uploaded.getTime() <= this.props.pin.pinnedAt)
      .map((object) => {
        const relativePath = object.key.slice(prefix.length);
        return {
          key: `${project.projectFolder}/${TEMPORARY_FOLDER}/${relativePath}`,
          size: object.size,
          modifiedMs: Date.parse(object.customMetadata?.modifiedAt ?? object.uploaded.toISOString()),
          etag: object.etag,
          bucketKey: temporaryFileKey(scope, project.projectId, relativePath),
        };
      });
    remember(TEMPORARY_FILES, TEMPORARY_FILES_LIMIT, cacheKey, files);
    return files;
  }
}

function remember(cache: Map<string, ViewFile[]>, limit: number, key: string, files: ViewFile[]): void {
  if (cache.size >= limit) {
    cache.delete(cache.keys().next().value!);
  }
  cache.set(key, files);
}

function listUnder(files: ViewFile[], prefix: string, delimiter: string, after: string, limit: number): ViewListing {
  const listing: ViewListing = { files: [], folders: [], truncatedAfter: null };
  let lastEntry = '';
  for (let index = indexOf(files, prefix); index < files.length && files[index]!.key.startsWith(prefix); index += 1) {
    const file = files[index]!;
    const rest = file.key.slice(prefix.length);
    const cut = delimiter ? rest.indexOf(delimiter) : -1;
    const entry = cut >= 0 ? prefix + rest.slice(0, cut + delimiter.length) : file.key;
    if (rest.length === 0 || entry <= after || entry === lastEntry) {
      continue;
    }
    if (listing.files.length + listing.folders.length === limit) {
      listing.truncatedAfter = lastEntry;
      return listing;
    }
    if (cut >= 0) {
      listing.folders.push(entry);
    } else {
      listing.files.push(file);
    }
    lastEntry = entry;
  }
  return listing;
}

/** The first position whose key is not before `key`, in files sorted by key. */
function indexOf(files: ViewFile[], key: string): number {
  let low = 0;
  let high = files.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (files[middle]!.key < key) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function firstSegment(key: string): string {
  const slash = key.indexOf('/');
  return slash >= 0 ? key.slice(0, slash) : key;
}

/** Plain code-unit order, the same order `indexOf` searches in. */
function byKey(left: ViewFile, right: ViewFile): number {
  if (left.key === right.key) {
    return 0;
  }
  return left.key < right.key ? -1 : 1;
}
