/** The panel pages Studio builds, by the name of each packaged page (`@gorenku/studio/codex-apps/<name>.html`). */
export const PANEL_PAGE_NAMES = [
  'generation-review',
  'dialogue-direction',
  'image-edit',
  'image-edit-target-chooser',
  'previs-video-chooser',
  'route-chooser',
  'casting-round',
  'casting-board',
  'casting-wardrobe',
] as const;

export type PanelPageName = (typeof PANEL_PAGE_NAMES)[number];

/**
 * Where the panel pages' HTML comes from: the packaged files on a person's
 * computer, read on every resource read, or text bundled with Renku Cloud.
 */
export interface PanelPages {
  read(page: PanelPageName): Promise<string>;
}
