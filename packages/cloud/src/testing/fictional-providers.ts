// Cloud tests compose Engines' fictional providers in place of Renku's own,
// as tests outside Engines and the skills do (ADR 0114): wherever the cloud's
// objects take Renku's providers from Engines, they get the fictional ones.
import { vi } from 'vitest';

vi.mock('@gorenku/studio-engines', async (importOriginal) => {
  const { createAcmeMediaProvider, FICTIONAL_PROVIDER_DESCRIPTORS } = await import('@gorenku/studio-engines/testing');
  return {
    ...await importOriginal<typeof import('@gorenku/studio-engines')>(),
    createMediaProviders: () => [createAcmeMediaProvider()],
    listProviderDescriptors: () => [...FICTIONAL_PROVIDER_DESCRIPTORS],
  };
});
