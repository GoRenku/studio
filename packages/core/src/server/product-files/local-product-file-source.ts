import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { productFilePathInvalid, productFilesMissing, productFilesUnavailable } from './product-file-errors.js';
import {
  validateProductFilePath,
  type InstalledSkillFile,
  type ProductFileArea,
  type ProductFileSource,
} from './product-file-source.js';

/** The visual-language catalog that ships inside Core's package; found when used, as bundlers may not keep this module's URL. */
function packagedVisualLanguageCatalog(): string {
  return fileURLToPath(new URL('../../../catalog/visual-language', import.meta.url));
}

/** Where the local edition finds each area's files. */
export interface LocalProductFileRoots {
  /** The catalog's folder; Core's packaged catalog when absent. */
  visualLanguageCatalog?: string;
  /**
   * The folder of a copy of Renku's Skills, holding `skills/` and
   * SKILLS_RELEASE.json; RENKU_SKILLS_ROOT, read at each use, when absent.
   * Without either, this Renku ships no Skills, as in every local install.
   */
  skills?: string;
}

/**
 * The files that ship with Renku, read from this computer's disk. No path
 * inside an area may pass through a symbolic link; the area's own folder
 * may be one.
 */
export class LocalProductFileSource implements ProductFileSource {
  readonly #roots: LocalProductFileRoots;

  constructor(roots: LocalProductFileRoots = {}) {
    this.#roots = roots;
  }

  ships(area: ProductFileArea): boolean {
    return this.#root(area) !== null;
  }

  async listFiles(area: ProductFileArea): Promise<string[]> {
    const files: string[] = [];
    await listFolder(await this.#realRoot(area), [], files);
    return files.sort();
  }

  async readText(area: ProductFileArea, filePath: string): Promise<string | null> {
    validateProductFilePath(area, filePath);
    const file = path.join(await this.#realRoot(area), ...filePath.split('/'));
    let realFile: string;
    try {
      realFile = await fs.realpath(file);
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
    if (realFile !== file) {
      throw productFilePathInvalid(area, filePath);
    }
    if (!(await fs.stat(realFile)).isFile()) {
      return null;
    }
    return await fs.readFile(realFile, 'utf8');
  }

  location(area: ProductFileArea, filePath: string): string {
    validateProductFilePath(area, filePath);
    return path.join(this.#requiredRoot(area), ...filePath.split('/'));
  }

  /** Installed Skill files may live beneath linked installation folders, so the file is read at its real path. */
  async readInstalledSkillFile(filePath: string, maxBytes: number): Promise<InstalledSkillFile> {
    const realPath = await fs.realpath(filePath);
    if (!(await fs.lstat(realPath)).isFile()) {
      return { kind: 'notAFile', realPath };
    }
    const handle = await fs.open(realPath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stats = await handle.stat();
      if (!stats.isFile()) {
        return { kind: 'notAFile', realPath };
      }
      if (stats.size > maxBytes) {
        return { kind: 'tooLarge', realPath };
      }
      const bytes = Buffer.alloc(maxBytes + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (bytesRead === 0) {
          break;
        }
        offset += bytesRead;
      }
      return offset > maxBytes
        ? { kind: 'tooLarge', realPath }
        : { kind: 'file', realPath, text: bytes.subarray(0, offset).toString('utf8') };
    } finally {
      await handle.close();
    }
  }

  #root(area: ProductFileArea): string | null {
    if (area === 'visualLanguageCatalog') {
      return this.#roots.visualLanguageCatalog ?? packagedVisualLanguageCatalog();
    }
    return this.#roots.skills ?? (process.env.RENKU_SKILLS_ROOT || null);
  }

  #requiredRoot(area: ProductFileArea): string {
    const root = this.#root(area);
    if (root === null) {
      throw productFilesUnavailable(area);
    }
    return root;
  }

  /** The area's folder at its real path, so that file paths below it compare with their real paths. */
  async #realRoot(area: ProductFileArea): Promise<string> {
    const root = this.#requiredRoot(area);
    try {
      const realRoot = await fs.realpath(root);
      if ((await fs.stat(realRoot)).isDirectory()) {
        return realRoot;
      }
    } catch {
      // Reported below with the root that is not a folder.
    }
    throw productFilesMissing(area, root);
  }
}

/** The regular files below `folder`; links and other entries are not listed. */
async function listFolder(folder: string, segments: string[], files: string[]): Promise<void> {
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      await listFolder(path.join(folder, entry.name), [...segments, entry.name], files);
    } else if (entry.isFile()) {
      files.push([...segments, entry.name].join('/'));
    }
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}
