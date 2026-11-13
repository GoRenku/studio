import type { GenerationType } from './generation-types.js';
import type { JsonValue } from './json.js';

/** Model-neutral image detail, from the cheapest output size a route offers to the largest. */
export const IMAGE_DETAIL_LEVELS = ['lowest', 'mid', 'highest'] as const;
export type ImageDetailLevel = (typeof IMAGE_DETAIL_LEVELS)[number];

/** The image and image edit generation types, whose provider entries say what each detail level means. */
export const IMAGE_DETAIL_GENERATION_TYPES = ['image', 'imageEdit'] as const satisfies readonly GenerationType[];

/** A provider offering a model family, with the route the generation type uses there. */
export interface DefaultModelListProvider {
  provider: string;
  /** The exact provider route for the generation type's main operation; opaque Skill data, used to look up its price. */
  route: string;
  /**
   * Image generation types only: the native request fields that give each detail level on
   * this route, such as its output size. Opaque Skill data that Studio passes on
   * unread.
   */
  detail?: Record<ImageDetailLevel, Record<string, JsonValue>>;
}

/**
 * One trusted model family a user may pick as a generation type default. Studio and Core
 * only list these; the Skill maps a family to the exact operation route.
 */
export interface DefaultModelListEntry {
  /** Skill model guide key. */
  model: string;
  name: string;
  providers: DefaultModelListProvider[];
  /** Providers for which this family is the Skill recommendation. */
  recommendedFor: string[];
}

export type DefaultModelListGenerationTypes = Record<GenerationType, DefaultModelListEntry[]>;

export type DefaultModelListResource =
  | { state: 'notLinked' }
  | { state: 'linked'; file: string; generationTypes: DefaultModelListGenerationTypes };

export interface DefaultModelListLinkReport {
  /** Absolute path of the Skill's Default Model List that Renku now reads. */
  file: string;
  /** False when Renku already read this file. */
  changed: boolean;
  generationTypes: DefaultModelListGenerationTypes;
}

/** The native fields of one detail level for a provider route in the image generation types, or undefined when the list has none. */
export function findImageDetailFields(
  generationTypes: DefaultModelListGenerationTypes,
  route: { provider: string; route: string },
  level: ImageDetailLevel,
): Record<string, JsonValue> | undefined {
  return IMAGE_DETAIL_GENERATION_TYPES
    .flatMap((generationType) => generationTypes[generationType])
    .flatMap((entry) => entry.providers)
    .find((offered) => offered.provider === route.provider && offered.route === route.route)
    ?.detail?.[level];
}
