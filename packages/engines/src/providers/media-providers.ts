import type { MediaProvider } from '../media/contracts.js';
import { createComfyRouterMediaProvider } from './comfy-router/index.js';
import { createElevenLabsMediaProvider } from './elevenlabs/index.js';
import { createFalMediaProvider } from './fal-ai/index.js';
import { createPikaMediaProvider } from './pika/index.js';
import { createReplicateMediaProvider } from './replicate/index.js';
import { createWaveSpeedMediaProvider } from './wavespeed/index.js';

/** Every media provider Renku ships, for the media engine a runtime composes. */
export function createMediaProviders(): MediaProvider[] {
  return [
    createFalMediaProvider(),
    createPikaMediaProvider(),
    createComfyRouterMediaProvider(),
    createReplicateMediaProvider(),
    createWaveSpeedMediaProvider(),
    createElevenLabsMediaProvider(),
  ];
}
