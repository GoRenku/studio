// Loads what scripts/generate-product-files.mjs wrote to generated/, for Node tests.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BundledProductFiles } from '../product-files/bundled-product-file-source.js';

const productFilesPath = fileURLToPath(new URL('../../generated/product-files.js', import.meta.url).href);

export async function readGeneratedProductFiles(): Promise<BundledProductFiles> {
  if (!existsSync(productFilesPath)) {
    throw new Error('CLOUD_TEST_PRODUCT_FILES_NOT_GENERATED Run `node scripts/generate-product-files.mjs` in packages/cloud (its pretest script does).');
  }
  return ((await import(/* @vite-ignore */ productFilesPath)) as { default: BundledProductFiles }).default;
}
