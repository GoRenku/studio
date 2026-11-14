import path from 'node:path';
import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import type { CatalogReadContext } from './contracts.js';

const EXPLANATION_FILE_NAME = 'explanation.md';

export function findExplanationFiles(catalogFiles: ReadonlySet<string>): string[] {
  return [...catalogFiles]
    .filter((filePath) => path.posix.basename(filePath) === EXPLANATION_FILE_NAME)
    .sort();
}

/** The catalog-relative path a frontmatter field names, or null with an issue when it leaves the catalog. */
export function resolveCatalogEntryPath(
  context: CatalogReadContext,
  input: {
    entryDir: string;
    relativePath: string;
    sourcePath: string;
    field: string;
  }
): string | null {
  if (path.posix.isAbsolute(input.relativePath) || path.win32.isAbsolute(input.relativePath)) {
    context.issues.push(
      createDiagnosticError(
        'VISUAL_LANGUAGE_CATALOG008',
        `${input.sourcePath} frontmatter ${input.field} must be relative.`,
        {
          filePath: input.sourcePath,
          path: [input.field],
          context: 'visual language catalog',
        }
      )
    );
    return null;
  }
  const resolvedPath = path.posix.normalize(path.posix.join(input.entryDir, input.relativePath));
  if (resolvedPath === '..' || resolvedPath.startsWith('../')) {
    context.issues.push(
      createDiagnosticError(
        'VISUAL_LANGUAGE_CATALOG008',
        `${input.sourcePath} frontmatter ${input.field} must stay inside the catalog root.`,
        {
          filePath: input.sourcePath,
          path: [input.field],
          context: 'visual language catalog',
        }
      )
    );
    return null;
  }
  return resolvedPath;
}

export async function readRequiredCatalogFile(
  context: CatalogReadContext,
  input: {
    filePath: string;
    sourcePath: string;
    field: string;
  }
): Promise<string | null> {
  const contents = context.catalogFiles.has(input.filePath)
    ? await context.files.readText('visualLanguageCatalog', input.filePath)
    : null;
  if (contents === null) {
    context.issues.push(missingCatalogFile(input));
  }
  return contents;
}

/** Reports the file as an issue when the catalog does not have it. */
export function requireCatalogFile(
  context: CatalogReadContext,
  input: {
    filePath: string;
    sourcePath: string;
    field: string;
  }
): void {
  if (!context.catalogFiles.has(input.filePath)) {
    context.issues.push(missingCatalogFile(input));
  }
}

function missingCatalogFile(input: { sourcePath: string; field: string }) {
  return createDiagnosticError(
    'VISUAL_LANGUAGE_CATALOG009',
    `${input.sourcePath} frontmatter ${input.field} references a missing file.`,
    {
      filePath: input.sourcePath,
      path: [input.field],
      context: 'visual language catalog',
    },
    'Create the referenced catalog file or update the frontmatter path.'
  );
}
