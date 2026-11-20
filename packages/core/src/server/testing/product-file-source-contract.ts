import { describe, expect, it } from 'vitest';
import type { ProductFileArea, ProductFileSource } from '../product-files/product-file-source.js';

/** Each area's files, by area-relative path, as text. */
export type ProductFileContents = Record<ProductFileArea, Record<string, string>>;

const CONTENTS: ProductFileContents = {
  visualLanguageCatalog: {
    'lighting/practical-candlelight/explanation.md': '# Candlelight\n',
    'camera/locked-off-tripod/explanation.md': '# Tripod\n',
    'camera/locked-off-tripod/illustration.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  },
  skills: {
    'SKILLS_RELEASE.json': '{"commit":"abc123","tag":null,"latestRelease":null,"requiredRelease":null}\n',
    'skills/acme-producer/references/models.json': '{}\n',
    'skills/acme-producer/SKILL.md': '# Acme producer\n',
  },
};

/**
 * Behavior every ProductFileSource implementation shares. `openSource` gives
 * a source that ships both areas with exactly the files it is given.
 */
export function describeProductFileSourceContract(name: string, openSource: (contents: ProductFileContents) => Promise<ProductFileSource>): void {
  describe(`${name}: ProductFileSource contract`, () => {
    it('ships both areas and lists each area\'s files, sorted, without folders', async () => {
      const source = await openSource(CONTENTS);
      expect(source.ships('visualLanguageCatalog')).toBe(true);
      expect(source.ships('skills')).toBe(true);
      await expect(source.listFiles('visualLanguageCatalog')).resolves.toEqual([
        'camera/locked-off-tripod/explanation.md',
        'camera/locked-off-tripod/illustration.svg',
        'lighting/practical-candlelight/explanation.md',
      ]);
      await expect(source.listFiles('skills')).resolves.toEqual([
        'SKILLS_RELEASE.json',
        'skills/acme-producer/SKILL.md',
        'skills/acme-producer/references/models.json',
      ]);
    });

    it('reads a file\'s text, and answers null for a missing file or a folder', async () => {
      const source = await openSource(CONTENTS);
      await expect(source.readText('skills', 'skills/acme-producer/references/models.json')).resolves.toBe('{}\n');
      await expect(source.readText('visualLanguageCatalog', 'camera/locked-off-tripod/explanation.md')).resolves.toBe('# Tripod\n');
      await expect(source.readText('skills', 'skills/acme-producer/references/absent.json')).resolves.toBeNull();
      await expect(source.readText('skills', 'skills/acme-producer/references')).resolves.toBeNull();
      await expect(source.readText('visualLanguageCatalog', 'SKILLS_RELEASE.json')).resolves.toBeNull();
    });

    it('refuses a path that does not name a file inside the area', async () => {
      const source = await openSource(CONTENTS);
      for (const filePath of ['', '/SKILLS_RELEASE.json', 'skills/../SKILLS_RELEASE.json', './SKILLS_RELEASE.json', 'skills//acme-producer/SKILL.md', 'skills\\acme-producer\\SKILL.md']) {
        await expect(source.readText('skills', filePath), filePath).rejects.toMatchObject({ code: 'CORE_PRODUCT_FILE_PATH_INVALID' });
        expect(() => source.location('skills', filePath), filePath).toThrow(expect.objectContaining({ code: 'CORE_PRODUCT_FILE_PATH_INVALID' }));
      }
    });
  });
}
