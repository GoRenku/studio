import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type {
  VisualLanguageCatalogDifficulty,
  VisualLanguageCatalogIllustration,
} from '../../../client/index.js';
import type { ProductFileSource } from '../../product-files/product-file-source.js';

export interface CatalogReadContext {
  /** Where the catalog ships from. */
  files: ProductFileSource;
  /** Every file of the catalog, by catalog-relative path. */
  catalogFiles: ReadonlySet<string>;
  issues: DiagnosticIssue[];
}

export interface ExplanationFrontmatter {
  id: string;
  category: string;
  name: string;
  summary: string;
  promptTemplate: string;
  illustration: VisualLanguageCatalogIllustration;
  tags: string[];
  appliesTo: string[];
  difficulty?: VisualLanguageCatalogDifficulty;
}
