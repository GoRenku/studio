import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import { isGenerationType } from '../../client/generation-types.js';
import type {
  GenerationTypeSettings,
  ProjectSettingsMutationReport,
  UpdateGenerationTypeSettingsChange,
} from '../../client/project-settings.js';
import { replaceProjectSettingsRecord } from '../database/access/project-settings.js';
import { openProjectSession } from '../database/lifecycle/active-session.js';
import type { ReadProjectInput } from '../project-data-service-contracts.js';
import { ProjectDataError } from '../project-data-error.js';
import { studioProjectSettingsResourceKey } from '../studio-coordination/resource-keys.js';
import {
  askedWhenUnchosen,
  serializeProjectSettings,
  UNCHOSEN_PROVIDER_MESSAGE,
  UNCHOSEN_PROVIDER_SUGGESTION,
} from './document.js';
import { readProjectSettingsFromSession } from './service.js';

const GENERATION_TYPE_FIELDS = [
  'provider',
  'model',
  'chooseRouteBeforeGenerating',
  'askBeforeGenerating',
] as const;

/**
 * Focused writer for the per-generation-type fields the CLI, the Route Chooser and the
 * generation review own. Changing the provider without naming a model clears
 * the model, because a model family is only meaningful for its provider.
 */
export async function updateGenerationTypeSettings(
  input: ReadProjectInput & UpdateGenerationTypeSettingsChange
): Promise<ProjectSettingsMutationReport> {
  assertGenerationTypeChange(input);
  const { session } = await openProjectSession(input);
  const current = readProjectSettingsFromSession(session).settings;
  const generationType = current.generation[input.generationType];
  const next: GenerationTypeSettings = {
    ...generationType,
    ...definedGenerationTypeFields(input),
  };
  if (input.provider !== undefined && input.provider !== generationType.provider && input.model === undefined) {
    next.model = null;
  }
  if (!askedWhenUnchosen(next)) {
    throw new ProjectDataError('PROJECT_SETTINGS003', UNCHOSEN_PROVIDER_MESSAGE, {
      issues: [createDiagnosticError(
        'PROJECT_SETTINGS003',
        UNCHOSEN_PROVIDER_MESSAGE,
        { path: ['chooseRouteBeforeGenerating'], context: 'Generation type settings' }
      )],
      suggestion: UNCHOSEN_PROVIDER_SUGGESTION,
    });
  }
  const settings = {
    ...current,
    generation: { ...current.generation, [input.generationType]: next },
  };
  replaceProjectSettingsRecord(session, serializeProjectSettings(settings));
  return {
    resource: readProjectSettingsFromSession(session),
    resourceKeys: [studioProjectSettingsResourceKey()],
  };
}

function assertGenerationTypeChange(input: UpdateGenerationTypeSettingsChange): void {
  if (!isGenerationType(input.generationType)) {
    throw new ProjectDataError(
      'PROJECT_SETTINGS003',
      `Unknown generation type: ${String(input.generationType)}.`,
      {
        issues: [createDiagnosticError(
          'PROJECT_SETTINGS003',
          'Choose image, imageEdit, video or audio.',
          { path: ['generationType'], context: 'Generation type settings' }
        )],
      }
    );
  }
  if (Object.keys(definedGenerationTypeFields(input)).length === 0) {
    throw new ProjectDataError(
      'PROJECT_SETTINGS003',
      'A generation type change must name at least one field.',
      {
        suggestion: 'Provide provider, model, chooseRouteBeforeGenerating or askBeforeGenerating.',
      }
    );
  }
}

function definedGenerationTypeFields(
  input: UpdateGenerationTypeSettingsChange
): Partial<GenerationTypeSettings> {
  return Object.fromEntries(
    GENERATION_TYPE_FIELDS.filter((field) => input[field] !== undefined).map((field) => [field, input[field]])
  );
}
