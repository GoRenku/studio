/**
 * Type-only contracts shared by the Codex Route Chooser runtime and the Studio Route Chooser app.
 * This file is the `@gorenku/studio-codex/route-choice` package export; keep it free of runtime code.
 * The generation type's provider and model options are Core's RouteChoiceOptions.
 */
import type { GenerationType, GenerationTypeModel, MediaPurpose, RouteChoiceOptions } from '@gorenku/studio-core/client';

export type RouteChoiceAnswer =
  | { kind: 'chosen'; provider: string; model: string }
  | { kind: 'canceled' };

export interface RouteChooser extends RouteChoiceOptions {
  choiceId: string;
  revision: number;
  answer: RouteChoiceAnswer | null;
}

export interface RouteChooseInput {
  project: string;
  purpose: MediaPurpose;
  generationType: GenerationType;
  defaultModelList: string;
  suggested?: { provider: string; model: string };
}

export interface RouteRespondInput {
  choiceId: string;
  choice: RouteChoiceAnswer;
  saveAsProjectDefault: boolean;
  chooseRouteBeforeGenerating: boolean;
}

export interface RouteConsumeInput {
  choiceId: string;
}

export type RouteConsumeResult =
  | {
    status: 'chosen';
    choiceId: string;
    chosen: { provider: string; providerLabel: string; model: GenerationTypeModel };
    generationTypeSettingsChanged: boolean;
  }
  | { status: 'canceled'; choiceId: string }
  | { status: 'alreadyConsumed'; choiceId: string };
