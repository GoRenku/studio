// Assembles the Worker's static assets into the git-ignored generated/static-assets/ folder:
// - Studio's web app, as Studio builds it into its dist/ folder;
// - codex-panels/<name>.html: each Codex panel page the panel server reads (Codex's
//   PANEL_PAGE_NAMES), from `@gorenku/studio/codex-apps/<name>.html` resolved through Studio's
//   package exports to the pages Studio builds, and codex-panels/pages.json listing them.
// The front door serves the web app; the ProjectObjects read the panel pages through the ASSETS
// binding (src/panels/asset-panel-pages.ts), so the pages are not part of the Worker's code.
// Files are cloned where the file system can, so assembling costs little.
// Without Studio's builds, or a page Studio does not export, the script fails.
// Usage: node scripts/assemble-static-assets.mjs (pretest, predev and predeploy run it).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PANEL_PAGE_NAMES } from '@gorenku/studio-codex';

const STUDIO_PACKAGE_NAME = '@gorenku/studio';
const PANEL_PAGES_FOLDER = 'codex-panels';
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputFolder = path.join(packageRoot, 'generated', 'static-assets');

function fail(code, message) {
  throw new Error(`${code} ${message}`);
}

/** Studio's package folder and package.json, found above one of its exports. */
function findStudioPackage() {
  let folder = path.dirname(fileURLToPath(import.meta.resolve(`${STUDIO_PACKAGE_NAME}/server`)));
  while (folder !== path.dirname(folder)) {
    const manifest = path.join(folder, 'package.json');
    if (fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).name === STUDIO_PACKAGE_NAME) {
      return { folder, manifest: JSON.parse(fs.readFileSync(manifest, 'utf8')) };
    }
    folder = path.dirname(folder);
  }
  fail('CLOUD_STATIC_ASSETS_STUDIO_MISSING', `Could not find the ${STUDIO_PACKAGE_NAME} package folder.`);
}

/** The built file of a panel page Studio's package exports. */
function builtPage(manifest, name) {
  if (!Object.hasOwn(manifest.exports ?? {}, `./codex-apps/${name}.html`)) {
    fail('CLOUD_STATIC_ASSETS_PANELS_MISSING', `${STUDIO_PACKAGE_NAME} does not export the panel page ${name}.`);
  }
  const file = fileURLToPath(import.meta.resolve(`${STUDIO_PACKAGE_NAME}/codex-apps/${name}.html`));
  if (!fs.existsSync(file)) {
    fail('CLOUD_STATIC_ASSETS_PANELS_MISSING', `Studio's built panel page ${name} is missing at ${file}. Build Studio first: pnpm --filter ${STUDIO_PACKAGE_NAME} build.`);
  }
  return file;
}

const studio = findStudioPackage();
const webApp = path.join(studio.folder, 'dist');
if (!fs.existsSync(path.join(webApp, 'index.html'))) {
  fail('CLOUD_STATIC_ASSETS_STUDIO_MISSING', `Studio's web app is not built at ${webApp}. Build Studio first: pnpm --filter ${STUDIO_PACKAGE_NAME} build.`);
}
const names = [...PANEL_PAGE_NAMES];
const pages = names.map((name) => ({ name, file: builtPage(studio.manifest, name) }));

fs.rmSync(outputFolder, { recursive: true, force: true });
fs.cpSync(webApp, outputFolder, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
if (fs.existsSync(path.join(outputFolder, PANEL_PAGES_FOLDER))) {
  fail('CLOUD_STATIC_ASSETS_CONFLICT', `Studio's web app has its own ${PANEL_PAGES_FOLDER}/ folder, where the panel pages go.`);
}
fs.mkdirSync(path.join(outputFolder, PANEL_PAGES_FOLDER));
for (const page of pages) {
  fs.copyFileSync(page.file, path.join(outputFolder, PANEL_PAGES_FOLDER, `${page.name}.html`), fs.constants.COPYFILE_FICLONE);
}
fs.writeFileSync(path.join(outputFolder, PANEL_PAGES_FOLDER, 'pages.json'), `${JSON.stringify({ pages: names })}\n`);
const pageBytes = pages.reduce((total, page) => total + fs.statSync(page.file).size, 0);
console.log(`Static assets: Studio's web app and ${names.length} panel pages (${pageBytes} bytes) in ${path.relative(packageRoot, outputFolder)}.`);
