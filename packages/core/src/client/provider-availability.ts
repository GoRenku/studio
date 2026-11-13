/**
 * Why a provider can or cannot generate here: locally, whether its key is
 * saved; in Renku Cloud, whether the person's AI app reaches it through the
 * provider's own MCP server, or it is not offered in the cloud.
 */
export type ProviderAvailabilityReason = 'key-saved' | 'key-missing' | 'through-ai-app' | 'not-in-cloud';

/** What a provider makes: images, video, audio, or 3D models such as a Location World. */
export type ProviderMediaKind = 'image' | 'video' | 'audio' | 'model';

export interface ProviderAvailability {
  provider: string;
  /** The provider's name as people see it. */
  label: string;
  mediaKinds: ProviderMediaKind[];
  available: boolean;
  reason: ProviderAvailabilityReason;
}

/** Every provider this runtime knows, with whether each can generate here. */
export interface ProviderAvailabilityResource {
  providers: ProviderAvailability[];
}
