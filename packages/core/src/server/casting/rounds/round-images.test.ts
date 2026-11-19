import { describe, expect, it } from 'vitest';
import { assertCastingImageHasRound } from './round-images.js';

describe('casting images', () => {
  it.each(['casting_candidate', 'character_sheet'])('refuses a %s without a round', (assetFileType) => {
    expect(() => assertCastingImageHasRound({ assetFileType, castingRoundId: undefined }))
      .toThrow(expect.objectContaining({ code: 'CASTING_IMAGE_ROUND_REQUIRED' }));
    expect(() => assertCastingImageHasRound({ assetFileType, castingRoundId: 'casting_round_1' })).not.toThrow();
  });

  it('leaves other images alone', () => {
    expect(() => assertCastingImageHasRound({ assetFileType: 'cast_profile', castingRoundId: undefined })).not.toThrow();
  });
});
