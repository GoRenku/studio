export type StudioEdition = 'local' | 'cloud';

/** The edition the Studio server injected into the page; the Vite dev server serves the local edition. */
export function readStudioEdition(): StudioEdition {
  return window.__RENKU_STUDIO_BOOTSTRAP__?.edition ?? 'local';
}
