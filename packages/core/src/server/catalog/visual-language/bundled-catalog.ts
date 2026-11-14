import type { ProductFileSource } from '../../product-files/product-file-source.js';
import { VisualLanguageCatalogError } from './errors.js';

/** The files of the Visual Language Catalog that ships with this Renku, by catalog-relative path. */
export async function listBundledVisualLanguageCatalogFiles(files: ProductFileSource): Promise<string[]> {
  if (!files.ships('visualLanguageCatalog')) {
    throw new VisualLanguageCatalogError(
      'VISUAL_LANGUAGE_CATALOG999',
      'The bundled Visual Language Catalog is missing or unreadable.',
      {
        suggestion: 'Repair or reinstall Renku, then try again.',
      }
    );
  }
  return await files.listFiles('visualLanguageCatalog');
}
