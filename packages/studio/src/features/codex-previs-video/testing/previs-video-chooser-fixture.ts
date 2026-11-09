import type { PrevisVideoChooser } from '@gorenku/studio-codex/previs-video';

export function previsVideoChooserFixture(change: Partial<PrevisVideoChooser> = {}): PrevisVideoChooser {
  const candidate = (previsRevisionId: string, coverageVideoId: string | null, name: string) => ({
    previsRevisionId,
    coverageVideoId,
    name,
    videoUri: `renku-previs-video://chooser/media/${coverageVideoId ?? previsRevisionId}`,
  });
  return {
    chooserId: 'chooser',
    revision: 1,
    candidates: [
      candidate('revision-2', null, 'Revision 2 · Edit'),
      candidate('revision-2', 'coverage-loukas', 'Revision 2 · Loukas close 24.0–30.0 s'),
      candidate('revision-1', null, 'Revision 1 · Edit'),
    ],
    answer: null,
    ...change,
  };
}
