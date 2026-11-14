import { productFilePathInvalid } from './product-file-errors.js';

/** The kinds of files that ship with Renku: the visual-language catalog and Renku's Skills. */
export type ProductFileArea = 'visualLanguageCatalog' | 'skills';

/** A file of a Skill that an AI app installed on this computer, read at its real path. */
export type InstalledSkillFile =
  | { kind: 'file'; realPath: string; text: string }
  | { kind: 'notAFile'; realPath: string }
  | { kind: 'tooLarge'; realPath: string };

/**
 * The files that ship with Renku, which Core reads and never writes. Each
 * area's files are named by paths relative to the area, with `/` between
 * segments; none belongs to a Project. The local edition reads them from
 * disk: the catalog from Core's package and the Skills from the copy
 * RENKU_SKILLS_ROOT names. The cloud edition reads the copies bundled into
 * its Worker.
 */
export interface ProductFileSource {
  /** Whether this Renku ships the area's files; using an area that does not ship fails with CORE_PRODUCT_FILES_UNAVAILABLE. */
  ships(area: ProductFileArea): boolean;
  /** Every file of the area, as area-relative paths in sorted order; folders are not listed. */
  listFiles(area: ProductFileArea): Promise<string[]>;
  /** The text of the area's file at `filePath`, or null when the area has no file there. */
  readText(area: ProductFileArea, filePath: string): Promise<string | null>;
  /** Where the area's file is, for answers and messages; never used to reach it. */
  location(area: ProductFileArea, filePath: string): string;
  /**
   * A file of a Skill an AI app installed on this computer, named by its path
   * on this computer and read when it holds at most `maxBytes`. Only the
   * local edition has such files; the cloud edition refuses with
   * CORE_SKILL_FILE_PATH_UNAVAILABLE.
   */
  readInstalledSkillFile(filePath: string, maxBytes: number): Promise<InstalledSkillFile>;
}

/**
 * The path itself when it names a file inside the area: relative, with `/`
 * between segments and no empty, `.` or `..` segment. Any other path fails
 * with CORE_PRODUCT_FILE_PATH_INVALID.
 */
export function validateProductFilePath(area: ProductFileArea, filePath: string): string {
  const segments = filePath.split('/');
  if (filePath.includes('\\') || filePath.includes('\0') || segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw productFilePathInvalid(area, filePath);
  }
  return filePath;
}
