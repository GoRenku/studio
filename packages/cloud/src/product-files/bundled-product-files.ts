import productFiles from '../../generated/product-files.js';
import { BundledProductFileSource } from './bundled-product-file-source.js';

/** The files that ship with Renku, as scripts/generate-product-files.mjs wrote them for the Worker bundle. */
export const BUNDLED_PRODUCT_FILES = new BundledProductFileSource(productFiles);
