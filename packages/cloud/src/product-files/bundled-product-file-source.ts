import {
  installedSkillFileUnavailable,
  validateProductFilePath,
  type InstalledSkillFile,
  type ProductFileArea,
  type ProductFileSource,
} from '@gorenku/studio-core/server';

/** The files of each area, by area-relative path, as text: what scripts/generate-product-files.mjs writes. */
export type BundledProductFiles = Readonly<Record<ProductFileArea, Readonly<Record<string, string>>>>;

/**
 * The files that ship with Renku Cloud, bundled into the Worker: the
 * visual-language catalog and the committed files of Renku's Skills with
 * their release record. Both areas always ship. No Skill is installed on a
 * computer here, so a Skill file named by a path is refused.
 */
export class BundledProductFileSource implements ProductFileSource {
  readonly #files: BundledProductFiles;

  constructor(files: BundledProductFiles) {
    this.#files = files;
  }

  ships(): boolean {
    return true;
  }

  async listFiles(area: ProductFileArea): Promise<string[]> {
    return Object.keys(this.#files[area]).sort();
  }

  async readText(area: ProductFileArea, filePath: string): Promise<string | null> {
    validateProductFilePath(area, filePath);
    const files = this.#files[area];
    return Object.hasOwn(files, filePath) ? files[filePath]! : null;
  }

  location(area: ProductFileArea, filePath: string): string {
    return `renku-cloud-bundle:${area}/${validateProductFilePath(area, filePath)}`;
  }

  async readInstalledSkillFile(filePath: string): Promise<InstalledSkillFile> {
    throw installedSkillFileUnavailable(filePath);
  }
}
