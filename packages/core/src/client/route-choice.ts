/**
 * The choices of one generation lane, built from the Skill's Default Model List.
 * Provider ids and model keys are opaque Skill data echoed back on a choice.
 */
import type { GenerationLane } from './generation-lanes.js';
import type { MediaPurpose } from './media-attachments.js';

export interface RouteChoiceModelOption {
  key: string;
  name: string;
  recommended: boolean;
}

export interface RouteChoiceProviderOption {
  provider: string;
  label: string;
  /** False when the provider needs an API key that is not saved. */
  available: boolean;
  models: RouteChoiceModelOption[];
}

export interface RouteChoiceSelection {
  provider: string;
  /** A model key from the provider's options. */
  model: string;
}

export interface RouteChoiceOptions {
  lane: GenerationLane;
  laneLabel: string;
  purpose: MediaPurpose;
  providers: RouteChoiceProviderOption[];
  /** The agent's suggestion, the lane default, or the recommendation; null when nothing is available. */
  preselected: RouteChoiceSelection | null;
  chooseRouteBeforeGenerating: boolean;
}
