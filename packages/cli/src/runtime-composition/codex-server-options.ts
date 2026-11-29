import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createSharpReferenceThumbnails, PANEL_PAGE_NAMES, PanelStateFolder, type CodexServerOptions, type PanelMediaDelivery, type PanelPageName, type PanelPages } from '@gorenku/studio-codex';
import { resolveRenkuStateDir } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { createCodexProviderComposition } from './codex-provider-composition.js';

const require = createRequire(import.meta.url);

/** Panel and review records live with Renku's other mutable state. */
export function resolveCodexPanelStateFolder(options: { homeDir?: string } = {}): string {
  return path.join(resolveRenkuStateDir({ homeDir: options.homeDir }), 'panel-sessions');
}

/** The Codex MCP server options of the local edition: packaged panel pages, the shared cost estimator, provider availability, panel state and sharp thumbnails. */
export function createCodexServerOptions(options: { homeDir?: string; panelMediaDelivery: PanelMediaDelivery }): CodexServerOptions {
  const manifest = require('../../package.json') as { version: string };
  return {
    version: manifest.version,
    panelPages: packagedPanelPages(),
    ...createCodexProviderComposition({ homeDir: options.homeDir }),
    panelState: new PanelStateFolder(resolveCodexPanelStateFolder({ homeDir: options.homeDir })),
    panelMediaDelivery: options.panelMediaDelivery,
    referenceThumbnails: createSharpReferenceThumbnails(),
    homeDir: options.homeDir,
  };
}

/** The panel pages Studio packages, each resolved at startup and read from its file on every resource read. */
function packagedPanelPages(): PanelPages {
  const files = new Map<PanelPageName, string>(PANEL_PAGE_NAMES.map((page) => [page, resolvePackagedPanelPage(page)]));
  return { read: async (page) => await fs.readFile(files.get(page)!, 'utf8') };
}

function resolvePackagedPanelPage(page: PanelPageName): string {
  try {
    return require.resolve(`@gorenku/studio/codex-apps/${page}.html`);
  } catch {
    throw new StructuredError({ code: 'CODEX_REVIEW_UNSUPPORTED', message: 'The packaged Codex app resources are unavailable.', suggestion: 'Build or reinstall the complete Renku Studio runtime before connecting its MCP server.' });
  }
}
