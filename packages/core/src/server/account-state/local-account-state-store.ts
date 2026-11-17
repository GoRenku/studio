import path from 'node:path';
import {
  resolveRenkuConfigDir,
  resolveRenkuConfigPath,
  resolveRenkuStateDir,
  type RenkuConfigPathOptions,
} from '../config/paths.js';
import { decodePersonalModelGuide } from '../media-model-library/document.js';
import { accountDocumentNameInvalid } from './account-state-errors.js';
import {
  readPersonalModelGuideRouteKey,
  readProviderMetadataEntryKey,
  type AccountDocumentName,
  type AccountStateStore,
  type StudioBrowserSessions,
  type StudioEventLog,
} from './account-state-store.js';
import {
  readModelLibraryFile,
  removeModelLibraryFile,
  updateModelLibraryFile,
  writeModelLibraryFile,
} from './local-model-library-files.js';
import {
  readPlainDocumentFile,
  removePlainDocumentFile,
  writePlainDocumentFile,
} from './local-plain-document-files.js';
import { LocalStudioBrowserSessions } from './local-studio-browser-sessions.js';
import { LocalStudioEventLog } from './local-studio-event-log.js';

/**
 * Where a document lives on this computer and how it is protected there.
 * `modelLibrary` documents keep the personal media model library's rules (see
 * local-model-library-files.ts) and say how their bytes become text.
 */
type LocalAccountDocumentFile =
  | { path: string; protection: 'plain' }
  | { path: string; protection: 'modelLibrary'; decode: (bytes: Buffer) => string };

/** The file that holds an account document on this computer. */
export function resolveLocalAccountDocumentPath(name: AccountDocumentName, options: RenkuConfigPathOptions = {}): string {
  return resolveLocalAccountDocumentFile(name, options).path;
}

function resolveLocalAccountDocumentFile(name: AccountDocumentName, options: RenkuConfigPathOptions): LocalAccountDocumentFile {
  const providerMetadataKey = readProviderMetadataEntryKey(name);
  if (providerMetadataKey !== null) {
    return { path: path.join(resolveRenkuStateDir(options), 'cache', 'provider-metadata', `${providerMetadataKey}.json`), protection: 'plain' };
  }
  const guideRouteKey = readPersonalModelGuideRouteKey(name);
  if (guideRouteKey !== null) {
    return {
      path: path.join(resolveModelLibraryDir(options), 'guides', `${guideRouteKey}.md`),
      protection: 'modelLibrary',
      decode: decodePersonalModelGuide,
    };
  }
  switch (name) {
    case 'renkuConfig':
      return { path: resolveRenkuConfigPath(options), protection: 'plain' };
    case 'currentProject':
      return { path: path.join(resolveRenkuStateDir(options), 'current-project.json'), protection: 'plain' };
    case 'defaultModelListSource':
      return { path: path.join(resolveRenkuStateDir(options), 'default-model-list-source.json'), protection: 'plain' };
    case 'starNote':
      return { path: path.join(resolveRenkuStateDir(options), 'star-note.json'), protection: 'plain' };
    case 'personalMediaModelLibrary':
      return {
        path: path.join(resolveModelLibraryDir(options), 'library.json'),
        protection: 'modelLibrary',
        decode: (bytes) => bytes.toString('utf8'),
      };
  }
  throw accountDocumentNameInvalid(name);
}

function resolveModelLibraryDir(options: RenkuConfigPathOptions): string {
  return path.join(resolveRenkuConfigDir(options), 'model-library');
}

/**
 * Account state in this computer's Renku config and state folders, for the
 * home folder in `options` (or this user's). Plain documents are replaced
 * atomically and, as before, take no lock: an update is a read followed by a
 * whole replacement. Only the personal media model library's documents take
 * a lock file while they update.
 */
export class LocalAccountStateStore implements AccountStateStore {
  readonly studioEvents: StudioEventLog;
  readonly studioBrowserSessions: StudioBrowserSessions;

  constructor(private readonly options: RenkuConfigPathOptions) {
    this.studioEvents = new LocalStudioEventLog(options);
    this.studioBrowserSessions = new LocalStudioBrowserSessions(options);
  }

  async readDocument(name: AccountDocumentName): Promise<string | null> {
    const file = resolveLocalAccountDocumentFile(name, this.options);
    if (file.protection === 'plain') {
      return await readPlainDocumentFile(file.path);
    }
    const bytes = await readModelLibraryFile(file.path);
    return bytes === null ? null : file.decode(bytes);
  }

  async writeDocument(name: AccountDocumentName, text: string): Promise<void> {
    const file = resolveLocalAccountDocumentFile(name, this.options);
    if (file.protection === 'plain') {
      await writePlainDocumentFile(file.path, text);
      return;
    }
    await writeModelLibraryFile(file.path, text);
  }

  async removeDocument(name: AccountDocumentName): Promise<void> {
    const file = resolveLocalAccountDocumentFile(name, this.options);
    if (file.protection === 'plain') {
      await removePlainDocumentFile(file.path);
      return;
    }
    await removeModelLibraryFile(file.path);
  }

  async updateDocument(name: AccountDocumentName, update: (current: string | null) => string): Promise<string> {
    const file = resolveLocalAccountDocumentFile(name, this.options);
    if (file.protection === 'plain') {
      const text = update(await readPlainDocumentFile(file.path));
      await writePlainDocumentFile(file.path, text);
      return text;
    }
    return await updateModelLibraryFile(file.path, (bytes) => update(bytes === null ? null : file.decode(bytes)));
  }

  documentLocation(name: AccountDocumentName): string {
    return resolveLocalAccountDocumentFile(name, this.options).path;
  }
}
