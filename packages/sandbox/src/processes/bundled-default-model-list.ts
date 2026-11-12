import { linkDefaultModelList } from '@gorenku/studio-core/server';

/** The media-producer skill's Default Model List, from the skills bundled into the image. */
export const BUNDLED_DEFAULT_MODEL_LIST = 'skill:media-producer/references/default-models.json';

/**
 * Links the bundled Default Model List when the sandbox starts, after the
 * restore, so Studio's model menus and casting rounds read it before any
 * agent links one. A restored link to the same file stays as it is.
 */
export async function linkBundledDefaultModelList(options: { homeDir?: string } = {}): Promise<void> {
  await linkDefaultModelList({ file: BUNDLED_DEFAULT_MODEL_LIST, homeDir: options.homeDir });
}
