import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { currentCoreHost, runWithCoreHost } from '../../core-host/core-host.js';
import { LocalProductFileSource } from '../../product-files/local-product-file-source.js';
import {
  readVisualLanguageCatalog,
  readVisualLanguageCatalogEntry,
} from './reader.js';

/** Runs the work with the catalog at `catalogRoot` as the one that ships with Renku. */
function withCatalogAt<T>(catalogRoot: string, work: () => Promise<T>): Promise<T> {
  const productFiles = new LocalProductFileSource({ visualLanguageCatalog: catalogRoot });
  return runWithCoreHost({ ...currentCoreHost(), productFiles }, work);
}

describe('visual language catalog reader', () => {
  it('reads frontmatter, prompt template, and illustration metadata', async () => {
    const catalogRoot = await writeCatalogEntry({
      id: 'camera.locked-off-tripod',
      category: 'camera',
      entrySlug: 'locked-off-tripod',
    });

    const catalog = await withCatalogAt(catalogRoot, readVisualLanguageCatalog);

    expect(catalog.entries).toHaveLength(1);
    expect(catalog.entries[0]).toMatchObject({
      id: 'camera.locked-off-tripod',
      category: 'camera',
      name: 'Locked-off tripod',
      summary: 'Stable, restrained camera.',
      explanationMarkdown: '# Explanation\n\nA stable camera position.',
      promptTemplateMarkdown: '# Prompt\n\nLocked-off tripod shot.',
      illustration: {
        catalogRelativePath: 'camera/locked-off-tripod/illustration.svg',
        mediaKind: 'image',
      },
      tags: ['camera'],
      appliesTo: ['scene.video'],
      difficulty: 'beginner',
    });

    await expect(
      withCatalogAt(catalogRoot, () =>
        readVisualLanguageCatalogEntry({ id: 'camera.locked-off-tripod' })
      )
    ).resolves.toMatchObject({ name: 'Locked-off tripod' });
  });

  it('fails when a prompt template is missing', async () => {
    const catalogRoot = await writeCatalogEntry({
      id: 'lighting.practical-candlelight',
      category: 'lighting',
      entrySlug: 'practical-candlelight',
      skipPromptTemplate: true,
    });

    await expect(
      withCatalogAt(catalogRoot, readVisualLanguageCatalog)
    ).rejects.toMatchObject({ code: 'VISUAL_LANGUAGE_CATALOG999' });
  });

  it('reads the bundled catalog without exposing its absolute root', async () => {
    const catalog = await readVisualLanguageCatalog();

    expect(catalog.entries.length).toBeGreaterThan(0);
    expect(catalog).not.toHaveProperty('catalogRoot');
    await expect(
      readVisualLanguageCatalogEntry({ id: catalog.entries[0]!.id })
    ).resolves.toMatchObject({ id: catalog.entries[0]!.id });
  });
});

async function writeCatalogEntry(input: {
  id: string;
  category: string;
  entrySlug: string;
  skipPromptTemplate?: boolean;
}): Promise<string> {
  const catalogRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-catalog-'));
  const entryDir = path.join(catalogRoot, input.category, input.entrySlug);
  await fs.mkdir(entryDir, { recursive: true });
  await fs.writeFile(
    path.join(entryDir, 'explanation.md'),
    `---
id: ${input.id}
category: ${input.category}
name: Locked-off tripod
summary: Stable, restrained camera.
promptTemplate: prompt-template.md
illustration:
  file: illustration.svg
  mediaKind: image
tags:
  - camera
appliesTo:
  - scene.video
difficulty: beginner
---
# Explanation

A stable camera position.
`,
    'utf8'
  );
  if (!input.skipPromptTemplate) {
    await fs.writeFile(
      path.join(entryDir, 'prompt-template.md'),
      '# Prompt\n\nLocked-off tripod shot.\n',
      'utf8'
    );
  }
  await fs.writeFile(
    path.join(entryDir, 'illustration.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'utf8'
  );
  return catalogRoot;
}
