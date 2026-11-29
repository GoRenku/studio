import { createMediaEngine, createMediaProviders, type MediaEngine } from '@gorenku/studio-engines';

export function createRenkuMediaEngine(): MediaEngine {
  return createMediaEngine(createMediaProviders());
}
