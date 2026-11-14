import type { CodexServerEditionParts } from '@gorenku/studio-cli/codex-server-composition';
import panelPages from '../../generated/panel-pages.js';

type PanelPages = CodexServerEditionParts['panelPages'];

/** Every page the panel server reads; a page Studio stops building fails the type check here. */
const PAGES: Readonly<Record<Parameters<PanelPages['read']>[0], string>> = panelPages;

/** The Codex panel pages as Renku Cloud ships them: the pages Studio builds, bundled with the Worker by scripts/generate-panel-pages.mjs. */
export const BUNDLED_PANEL_PAGES: PanelPages = {
  read: async (page) => PAGES[page],
};
