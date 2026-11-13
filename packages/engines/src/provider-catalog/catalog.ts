import { COMFY_ROUTER_PROVIDER } from '../providers/comfy-router/index.js';
import { ELEVENLABS_PROVIDER } from '../providers/elevenlabs/index.js';
import { FAL_AI_PROVIDER } from '../providers/fal-ai/index.js';
import { PIKA_PROVIDER } from '../providers/pika/index.js';
import { REPLICATE_PROVIDER } from '../providers/replicate/index.js';
import { WAVESPEED_PROVIDER } from '../providers/wavespeed/index.js';
import { WORLD_LABS_PROVIDER } from '../providers/world-labs/index.js';
import type { ProviderDescriptor } from './contracts.js';

const PROVIDER_DESCRIPTORS: readonly ProviderDescriptor[] = Object.freeze([
  FAL_AI_PROVIDER,
  PIKA_PROVIDER,
  COMFY_ROUTER_PROVIDER,
  REPLICATE_PROVIDER,
  WAVESPEED_PROVIDER,
  ELEVENLABS_PROVIDER,
  WORLD_LABS_PROVIDER,
]);

/** Every provider Renku ships, in the order Renku Settings lists them. */
export function listProviderDescriptors(): readonly ProviderDescriptor[] {
  return PROVIDER_DESCRIPTORS;
}
