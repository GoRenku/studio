import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readBundledSkillsRelease,
  readVisualLanguageCatalog,
  runWithCoreHost,
  type CoreHost,
} from '@gorenku/studio-core/server';
import { describeProductFileSourceContract } from '@gorenku/studio-core/testing/product-file-source-contract';
import { describe, expect, it } from 'vitest';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import { createAccountObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { readGeneratedProductFiles } from '../testing/generated-product-files.js';
import { NO_SAMPLE_FILM_PLACEMENT } from '../testing/sample-film-placements.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { BundledProductFileSource } from './bundled-product-file-source.js';
import { noStudioConnections } from '../testing/no-studio-connections.js';

const coreCatalogFolder = fileURLToPath(new URL('../../node_modules/@gorenku/studio-core/catalog/visual-language/', import.meta.url).href);

describeProductFileSourceContract('BundledProductFileSource', async (contents) => new BundledProductFileSource(contents));

/** Core composed as an AccountObject composes it, with the generated bundle. */
async function bundledCoreHost(): Promise<CoreHost> {
  return createAccountObjectCoreHost({
    publicOrigin: 'https://renku.example',
    library: {
      listProjects: async () => ({ storageRoot: '/renku-cloud/acct-a', projects: [] }),
      deleteProject: async (projectName) => ({ projectFolder: `/renku-cloud/acct-a/${projectName}` }),
    },
    accountState: new AccountObjectStateStore({ storage: sqliteDurableStorage(), accountId: 'acct-a', sockets: noStudioConnections }),
    productFiles: new BundledProductFileSource(await readGeneratedProductFiles()),
    sampleFilm: NO_SAMPLE_FILM_PLACEMENT,
  });
}

function catalogOnDisk(): Record<string, string> {
  const entries = readdirSync(coreCatalogFolder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return Object.fromEntries(entries.map((entry) => {
    const file = path.join(entry.parentPath, entry.name);
    return [path.relative(coreCatalogFolder, file).split(path.sep).join('/'), readFileSync(file, 'utf8')];
  }));
}

describe('the files that ship with Renku Cloud', () => {
  it('refuses a Skill file named by a path on a computer', async () => {
    const source = new BundledProductFileSource({ visualLanguageCatalog: {}, skills: {} });
    await expect(source.readInstalledSkillFile('/Users/someone/.agents/skills/media-producer/references/default-models.json'))
      .rejects.toMatchObject({ code: 'CORE_SKILL_FILE_PATH_UNAVAILABLE' });
  });

  it('bundles Core\'s visual-language catalog as it is now, and Core reads the catalog from the bundle', async () => {
    const files = await readGeneratedProductFiles();
    expect(files.visualLanguageCatalog).toEqual(catalogOnDisk());

    const catalog = await runWithCoreHost(await bundledCoreHost(), readVisualLanguageCatalog);
    expect(catalog.entries.map((entry) => entry.id)).toEqual(['camera.locked-off-tripod', 'lighting.practical-candlelight']);
    expect(catalog.entries[0]!.illustration.catalogRelativePath).toBe('camera/locked-off-tripod/illustration.svg');
  });

  it('K2: bundles the committed studio-skills files with the commit they came from, which Core reads as the bundled release', async () => {
    const files = await readGeneratedProductFiles();
    const release = JSON.parse(files.skills['SKILLS_RELEASE.json']!) as { repository: string; commit: string; tag: string | null; latestRelease: string | null; requiredRelease: string | null; files: number };
    const skillFiles = Object.keys(files.skills).filter((filePath) => filePath.startsWith('skills/'));
    expect(release).toMatchObject({ repository: 'studio-skills', commit: expect.stringMatching(/^[0-9a-f]{40}$/) });
    expect(skillFiles).toHaveLength(release.files);
    expect(Object.keys(files.skills)).toEqual([...skillFiles, 'SKILLS_RELEASE.json'].sort());
    const repository = process.env.RENKU_SKILLS_REPOSITORY || path.resolve(fileURLToPath(new URL('../../../../', import.meta.url).href), '..', 'studio-skills');
    const committed = execFileSync('git', ['-C', repository, 'show', `${release.commit}:skills/media-producer/references/default-models.json`], { encoding: 'utf8' });
    expect(files.skills['skills/media-producer/references/default-models.json']).toBe(committed);
    const latestRelease = execFileSync('git', ['-C', repository, 'tag', '--merged', release.commit, '--list', 'v*', '--sort=-version:refname'], { encoding: 'utf8' })
      .split('\n').find((tag) => /^v\d+\.\d+\.\d+$/.test(tag)) ?? null;
    const required = JSON.parse(execFileSync('git', ['-C', repository, 'show', `${release.commit}:cloud-plugin-required-release.json`], { encoding: 'utf8' })) as { requiredRelease: string | null };
    expect(release).toMatchObject({ latestRelease, requiredRelease: required.requiredRelease });

    await expect(runWithCoreHost(await bundledCoreHost(), readBundledSkillsRelease))
      .resolves.toEqual({ commit: release.commit, tag: release.tag, latestRelease, requiredRelease: required.requiredRelease });
  });
});
