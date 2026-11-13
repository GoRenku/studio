/** What a provider makes: images, video, audio, or 3D models such as a Location World. */
export type ProviderMediaKind = 'image' | 'video' | 'audio' | 'model';

/**
 * Who a provider is outside Engines: the names Renku Settings, the key file
 * and provider availability show, and the facts Core checks requests with.
 * Engines is the only owner of these names; every other package receives
 * them from the composition root that loaded Engines.
 */
export interface ProviderDescriptor {
  id: string;
  /** The provider's name as people see it. */
  label: string;
  /** The variable the provider's key is saved under in Renku's key file. */
  environmentVariable: string;
  mediaKinds: readonly ProviderMediaKind[];
  /** Hosts of the provider's short-lived file links, which a saved request may not hold. */
  temporaryMediaHosts: readonly string[];
}
