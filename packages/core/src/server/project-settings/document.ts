import type { ErrorObject } from 'ajv/dist/2020.js';
import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { projectSettingsValidator } from '#json-validators/project-settings.js';
import { GENERATION_TYPES } from '../../client/generation-types.js';
import type { GenerationTypeSettings, ProjectSettingsDocument } from '../../client/project-settings.js';
import { ProjectDataError } from '../project-data-error.js';
import { PROJECT_SETTINGS_VERSION } from './document-schema.js';

export const DEFAULT_PROJECT_SETTINGS: ProjectSettingsDocument = {
  version: PROJECT_SETTINGS_VERSION,
  screenplayImport: {
    createContinuitySubjects: true,
    generateContinuityImages: false,
    runScreenplayAnalysis: false,
    generateSceneBeats: false,
    generateBeatStoryboardImages: false,
  },
  generation: {
    enableProviderPromptExpansion: true,
    image: {
      provider: 'codex',
      model: null,
      chooseRouteBeforeGenerating: true,
      askBeforeGenerating: false,
      runGenerationsConcurrently: true,
      maxConcurrentGenerations: 5,
    },
    imageEdit: {
      provider: null,
      model: null,
      chooseRouteBeforeGenerating: true,
      askBeforeGenerating: true,
      runGenerationsConcurrently: false,
      maxConcurrentGenerations: 1,
    },
    video: {
      provider: null,
      model: null,
      chooseRouteBeforeGenerating: true,
      askBeforeGenerating: true,
      runGenerationsConcurrently: false,
      maxConcurrentGenerations: 1,
    },
    audio: {
      provider: null,
      model: null,
      chooseRouteBeforeGenerating: true,
      askBeforeGenerating: true,
      runGenerationsConcurrently: false,
      maxConcurrentGenerations: 1,
    },
  },
  casting: {
    candidateRoutes: [],
    characterSheetRoutes: [],
    candidateDetail: 'lowest',
    characterSheetDetail: 'highest',
  },
};

export function parseStoredProjectSettings(contents: string): ProjectSettingsDocument {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch {
    throw invalidProjectSettings([
      createDiagnosticError(
        'PROJECT_SETTINGS002',
        'Stored Project Settings must be valid JSON.',
        { path: ['projectSettings'] },
        'Repair the selected Project through the supported migration or settings workflow.'
      ),
    ]);
  }
  return validateProjectSettingsDocument(value, ['projectSettings']);
}

export function validateProjectSettingsDocument(
  value: unknown,
  basePath: string[] = []
): ProjectSettingsDocument {
  if (!projectSettingsValidator(value)) {
    throw invalidProjectSettings(
      mapAjvErrors(projectSettingsValidator.errors ?? [], basePath)
    );
  }
  const settings = value as ProjectSettingsDocument;
  const unchosen = GENERATION_TYPES.filter((generationType) => !askedWhenUnchosen(settings.generation[generationType]));
  if (unchosen.length > 0) {
    throw invalidProjectSettings(unchosen.map((generationType) => createDiagnosticError(
      'PROJECT_SETTINGS002',
      UNCHOSEN_PROVIDER_MESSAGE,
      { path: [...basePath, 'generation', generationType, 'chooseRouteBeforeGenerating'], context: 'Project Settings' },
      UNCHOSEN_PROVIDER_SUGGESTION
    )));
  }
  return settings;
}

export const UNCHOSEN_PROVIDER_MESSAGE = 'Choose Provider and Model Each Time must stay on while no provider is chosen.';
export const UNCHOSEN_PROVIDER_SUGGESTION = 'Choose a provider for this generation type first, or keep Choose Provider and Model Each Time on.';

/** A generation type with no provider must ask before each generation, so it never runs without one. */
export function askedWhenUnchosen(settings: Pick<GenerationTypeSettings, 'provider' | 'chooseRouteBeforeGenerating'>): boolean {
  return settings.provider !== null || settings.chooseRouteBeforeGenerating;
}

export function serializeProjectSettings(value: ProjectSettingsDocument): string {
  validateProjectSettingsDocument(value);
  return JSON.stringify(value);
}

function invalidProjectSettings(issues: DiagnosticIssue[]): ProjectDataError {
  return new ProjectDataError(
    'PROJECT_SETTINGS002',
    'Project Settings document is invalid.',
    {
      issues,
      suggestion:
        'Provide one complete current-version Project Settings document and fix every reported issue.',
    }
  );
}

function mapAjvErrors(errors: ErrorObject[], basePath: string[]): DiagnosticIssue[] {
  return errors.map((error) => {
    const path = [...basePath, ...pointerToPath(error.instancePath)];
    const issuePath =
      error.keyword === 'required'
        ? [...path, String(error.params.missingProperty)]
        : error.keyword === 'additionalProperties'
          ? [...path, String(error.params.additionalProperty)]
          : path;
    return createDiagnosticError(
      'PROJECT_SETTINGS002',
      projectSettingsIssueMessage(error),
      { path: issuePath, context: 'Project Settings' },
      `Use the complete current version ${PROJECT_SETTINGS_VERSION} Project Settings contract.`
    );
  });
}

function projectSettingsIssueMessage(error: ErrorObject): string {
  if (error.keyword === 'required') {
    return `${String(error.params.missingProperty)} is required.`;
  }
  if (error.keyword === 'additionalProperties') {
    return `Unknown Project Settings field: ${String(error.params.additionalProperty)}.`;
  }
  if (error.keyword === 'const') {
    return `Project Settings version must be ${PROJECT_SETTINGS_VERSION}.`;
  }
  if (error.keyword === 'minimum' || error.keyword === 'maximum') {
    return 'Maximum concurrent generations must be an integer from 1 through 5.';
  }
  return `Invalid Project Settings value${error.message ? `: ${error.message}` : '.'}`;
}

function pointerToPath(pointer: string): string[] {
  if (!pointer) {
    return [];
  }
  return pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
}
