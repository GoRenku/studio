import { describe, expect, it, vi } from 'vitest';
import type { MediaGenerationReviewDocument } from '../../client/media-generation-review.js';
import { resolveReviewMediaReferences } from './media-references.js';
import type { ProviderInputLinkIssuer } from './provider-input-links.js';

const DOCUMENT: MediaGenerationReviewDocument = {
  provider: 'fixture',
  model: 'still',
  mediaKind: 'image',
  prompt: 'A harbor',
  request: {
    prompt: 'A harbor',
    image_url: { $file: 'assets/harbor.png', mimeType: 'image/png', reviewLabel: 'Harbor' },
    reference_urls: [
      { $file: 'assets/ada.png', reviewLabel: 'Ada' },
      { $file: 'assets/harbor.png', reviewLabel: 'Harbor again' },
    ],
  },
};

describe('review media references as provider-input links', () => {
  it('C6: replaces each whole $file marker with its link and asks for each file once', async () => {
    const issueLinks = vi.fn<ProviderInputLinkIssuer['issueLinks']>(async ({ paths }) => paths.map((path) => ({
      path, url: `https://links.example/${path}`, expiresAt: '2026-11-13T00:00:00.000Z', contentType: 'image/png',
    })));

    const request = await resolveReviewMediaReferences({ document: DOCUMENT, projectFolder: '/projects/film', issuer: { issueLinks } });

    expect(request).toEqual({
      prompt: 'A harbor',
      image_url: 'https://links.example/assets/harbor.png',
      reference_urls: ['https://links.example/assets/ada.png', 'https://links.example/assets/harbor.png'],
    });
    expect(issueLinks).toHaveBeenCalledWith({ projectFolder: '/projects/film', paths: ['assets/harbor.png', 'assets/ada.png'] });
    expect(DOCUMENT.request).toMatchObject({ image_url: { $file: 'assets/harbor.png' } });
  });

  it('leaves a request without local files as it is, with or without an issuer', async () => {
    const document = { ...DOCUMENT, request: { prompt: 'A harbor' } };
    await expect(resolveReviewMediaReferences({ document, projectFolder: '/projects/film', issuer: null })).resolves.toEqual({ prompt: 'A harbor' });
  });

  it('fails locally, where no link issuer exists, for a request that names local files', async () => {
    await expect(resolveReviewMediaReferences({ document: DOCUMENT, projectFolder: '/projects/film', issuer: null }))
      .rejects.toMatchObject({ code: 'CORE_PROVIDER_INPUT_LINKS_UNAVAILABLE' });
  });
});
