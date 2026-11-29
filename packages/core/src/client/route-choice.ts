/**
 * The choices of one generation type, built from the Skill's Default Model List.
 * Provider ids and model keys are opaque Skill data echoed back on a choice.
 */
import type { GenerationType } from './generation-types.js';
import type { MediaPurpose } from './media-attachments.js';
import type { ProviderAvailabilityReason } from './provider-availability.js';

export interface RouteChoiceModelOption {
  key: string;
  name: string;
  recommended: boolean;
}

/** Why a provider is or is not available: its availability here, or `built-in` for Codex's own generation, which needs no key. */
export type RouteChoiceProviderReason = ProviderAvailabilityReason | 'built-in';

export interface RouteChoiceProviderOption {
  provider: string;
  label: string;
  /** False when the provider cannot generate here: no saved key locally, or not offered in Renku Cloud. */
  available: boolean;
  reason: RouteChoiceProviderReason;
  models: RouteChoiceModelOption[];
}

export interface RouteChoiceSelection {
  provider: string;
  /** A model key from the provider's options. */
  model: string;
}

export interface RouteChoiceOptions {
  generationType: GenerationType;
  generationTypeLabel: string;
  purpose: MediaPurpose;
  providers: RouteChoiceProviderOption[];
  /** The agent's suggestion or the Project's saved choice; null when neither is offered here. */
  preselected: RouteChoiceSelection | null;
  chooseRouteBeforeGenerating: boolean;
}
