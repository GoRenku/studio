// Node test stand-in for the sample film placement of a CoreHost whose test places none.
import type { SampleFilmPlacement } from '@gorenku/studio-core/server';

export const NO_SAMPLE_FILM_PLACEMENT: SampleFilmPlacement = {
  place: async () => {
    throw new Error('This test places no sample film.');
  },
};
