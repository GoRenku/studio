import path from 'node:path';
import {
  buildDiagnosticResult,
  createDiagnosticError,
  throwIfDiagnosticResultInvalid,
} from '@gorenku/studio-diagnostics';
import type {
  ReadVisualLanguageCatalogEntryInput,
  VisualLanguageCatalog,
  VisualLanguageCatalogEntry,
} from '../../../client/index.js';
import { currentCoreHost } from '../../core-host/core-host.js';
import { listBundledVisualLanguageCatalogFiles } from './bundled-catalog.js';
import { VisualLanguageCatalogError } from './errors.js';
import type { CatalogReadContext } from './contracts.js';
import {
  findExplanationFiles,
  readRequiredCatalogFile,
  requireCatalogFile,
  resolveCatalogEntryPath,
} from './file-resolution.js';
import {
  parseCatalogFrontmatter,
  readExplanationFrontmatter,
} from './frontmatter.js';

/** The Visual Language Catalog that ships with this Renku. */
export async function readVisualLanguageCatalog(
): Promise<VisualLanguageCatalog> {
  const files = currentCoreHost().productFiles;
  const context: CatalogReadContext = {
    files,
    catalogFiles: new Set(await listBundledVisualLanguageCatalogFiles(files)),
    issues: [],
  };
  const explanationPaths = findExplanationFiles(context.catalogFiles);
  const entries = (
    await Promise.all(
      explanationPaths.map((explanationPath) =>
        readCatalogEntryFromExplanation(context, explanationPath)
      )
    )
  ).filter((entry): entry is VisualLanguageCatalogEntry => entry !== null);

  const seenIds = new Set<string>();
  for (const entry of entries) {
    if (seenIds.has(entry.id)) {
      context.issues.push(
        createDiagnosticError(
          'VISUAL_LANGUAGE_CATALOG010',
          `Catalog entry id ${entry.id} appears more than once.`,
          { path: [entry.id], context: 'visual language catalog' },
          'Use a unique stable id for each catalog entry.'
        )
      );
    }
    seenIds.add(entry.id);
  }

  const result = buildDiagnosticResult(context.issues);
  throwIfDiagnosticResultInvalid(result, {
    code: 'VISUAL_LANGUAGE_CATALOG999',
    message: 'Visual language catalog failed validation.',
    suggestion: 'Fix the reported catalog errors and try again.',
  });

  return {
    entries: entries.sort((left, right) => left.id.localeCompare(right.id)),
    warnings: result.warnings,
  };
}

export async function readVisualLanguageCatalogEntry(
  input: ReadVisualLanguageCatalogEntryInput
): Promise<VisualLanguageCatalogEntry> {
  const catalog = await readVisualLanguageCatalog();
  const entry = catalog.entries.find((candidate) => candidate.id === input.id);
  if (!entry) {
    throw new VisualLanguageCatalogError(
      'VISUAL_LANGUAGE_CATALOG011',
      `Visual language catalog entry ${input.id} was not found.`,
      {
        suggestion:
          'List the catalog entries and use one of the returned stable entry ids.',
      }
    );
  }
  return entry;
}

async function readCatalogEntryFromExplanation(
  context: CatalogReadContext,
  explanationPath: string
): Promise<VisualLanguageCatalogEntry | null> {
  const entryDir = path.posix.dirname(explanationPath);
  const catalogPath = explanationPath;
  const explanation = await context.files.readText('visualLanguageCatalog', explanationPath);
  if (explanation === null) {
    throw new VisualLanguageCatalogError(
      'VISUAL_LANGUAGE_CATALOG999',
      `The bundled Visual Language Catalog changed while it was read: ${catalogPath} is gone.`,
      { suggestion: 'Try again.' }
    );
  }
  const { frontmatter, body } = parseCatalogFrontmatter(
    explanation,
    context,
    catalogPath
  );
  if (!frontmatter) {
    return null;
  }

  const metadata = readExplanationFrontmatter(context, frontmatter, catalogPath);
  if (!metadata) {
    return null;
  }

  const promptTemplatePath = resolveCatalogEntryPath(context, {
    entryDir,
    relativePath: metadata.promptTemplate,
    sourcePath: catalogPath,
    field: 'promptTemplate',
  });
  const illustrationPath = resolveCatalogEntryPath(context, {
    entryDir,
    relativePath: metadata.illustration.catalogRelativePath,
    sourcePath: catalogPath,
    field: 'illustration.file',
  });
  if (!promptTemplatePath || !illustrationPath) {
    return null;
  }

  const promptTemplateMarkdown = await readRequiredCatalogFile(context, {
    filePath: promptTemplatePath,
    sourcePath: catalogPath,
    field: 'promptTemplate',
  });
  requireCatalogFile(context, {
    filePath: illustrationPath,
    sourcePath: catalogPath,
    field: 'illustration.file',
  });
  if (promptTemplateMarkdown === null) {
    return null;
  }

  return {
    id: metadata.id,
    category: metadata.category,
    name: metadata.name,
    summary: metadata.summary,
    explanationMarkdown: body.trim(),
    promptTemplateMarkdown: promptTemplateMarkdown.trim(),
    illustration: {
      catalogRelativePath: illustrationPath,
      mediaKind: metadata.illustration.mediaKind,
    },
    tags: metadata.tags,
    appliesTo: metadata.appliesTo,
    difficulty: metadata.difficulty,
  };
}
