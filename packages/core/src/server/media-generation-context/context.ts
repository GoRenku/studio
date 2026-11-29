import { createDiagnosticWarning, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import {
  MEDIA_PURPOSE_OUTPUT_MEDIA_KINDS,
  MEDIA_PURPOSE_TARGET_KINDS,
} from '../../client/media-attachments.js';
import type {
  MediaGenerationContextListReport,
  MediaGenerationContextReport,
  ReadMediaGenerationContextInput,
  ReadMediaGenerationContextsInput,
} from '../../client/media-generation-context.js';
import { readProjectRecord } from '../database/access/project.js';
import { readRenkuConfig, type RenkuConfig } from '../config/document.js';
import { readCodexPluginInstallation } from '../installation/codex-plugin.js';
import { readProjectSettingsFromSession } from '../project-settings/service.js';
import { resolveGenerationWorkflowPolicy } from '../project-settings/generation-policy.js';
import { ProjectDataError } from '../project-data-error.js';
import { withProject, type ProjectOperationHandle } from '../project-operation.js';
import { readCanonicalScreenplay } from '../screenplay/projections/screenplay.js';
import {
  studioProjectInformationResourceKey,
  studioProjectSettingsResourceKey,
} from '../studio-coordination/resource-keys.js';
import { MEDIA_GENERATION_PURPOSE_BUILDERS, mediaGenerationOutputGuidance } from './purpose-registry.js';
import { projectMediaGenerationContext } from './project-context.js';
import { GenerationAssetFiles } from './reference-assets.js';
import { sliceMediaGenerationContext } from './sections.js';

/** What the workflow policy reads outside the Project: the global config and the Codex plugin installation. */
interface GenerationHostSetup {
  config: RenkuConfig;
  codexPluginInstalled: boolean;
}

export async function readMediaGenerationContext(
  input: ReadMediaGenerationContextInput,
): Promise<MediaGenerationContextReport> {
  validateInput(input);
  const setup = await readGenerationHostSetup(input.homeDir);
  return withProject(input, (handle) => projectMediaGenerationContextReport(handle, setup, input));
}

/**
 * The contexts of several targets of one purpose, in the order given, read in
 * one Project session. With sections, each answer keeps the envelope and those
 * sections only. A Scene Beats revision or Beat scope names one Scene, so it
 * takes one target.
 */
export async function readMediaGenerationContexts(
  input: ReadMediaGenerationContextsInput,
): Promise<MediaGenerationContextListReport> {
  const { targets, sections, ...shared } = input;
  validateTargets(input);
  const setup = await readGenerationHostSetup(input.homeDir);
  return withProject(input, (handle) => ({
    contexts: targets.map((target) => {
      const report = projectMediaGenerationContextReport(handle, setup, { ...shared, target });
      return sections ? sliceMediaGenerationContext(report, sections) : report;
    }),
  }));
}

async function readGenerationHostSetup(homeDir: string | undefined): Promise<GenerationHostSetup> {
  return {
    config: await readRenkuConfig({ homeDir }),
    codexPluginInstalled: await readCodexPluginInstallation({ homeDir }),
  };
}

function projectMediaGenerationContextReport(
  { session, projectFolder, files }: ProjectOperationHandle,
  { config, codexPluginInstalled }: GenerationHostSetup,
  input: ReadMediaGenerationContextInput,
): MediaGenerationContextReport {
  const projectRecord = readProjectRecord(session);
  if (!projectRecord) {
    throw new ProjectDataError('PROJECT_DATA021', `Project database has no project row: ${session.databasePath}.`);
  }
  const warnings: DiagnosticIssue[] = [];
  const assetFiles = new GenerationAssetFiles();
  const project = projectMediaGenerationContext({
    session,
    projectName: projectRecord.projectName,
    projectId: projectRecord.id,
    projectFolder,
  });
  const outputMediaKind = MEDIA_PURPOSE_OUTPUT_MEDIA_KINDS[input.purpose];
  const purposeContext = MEDIA_GENERATION_PURPOSE_BUILDERS[input.purpose]({
    assetFiles,
    session,
    projectFolder,
    files,
    screenplay: readCanonicalScreenplay(session),
    purpose: input.purpose,
    target: input.target,
    sceneStoryboardScope: input.sceneStoryboardScope,
    warnings,
  });
  if (purposeExpectsVisualLanguage(input.purpose) && purposeContext.visualLanguage.length === 0) {
    warnings.push(createDiagnosticWarning(
      'CORE_MEDIA_GENERATION_CONTEXT_GAP',
      'No relevant Lookbook is currently available for this generation context.',
      { path: ['visualLanguage'] },
      'The context is still usable; author a Lookbook only when it is useful for the current request.',
    ));
  }
  return {
    valid: true,
    project,
    purpose: input.purpose,
    target: input.target,
    outputMediaKind,
    workflowPolicy: resolveGenerationWorkflowPolicy({
      codexPluginInstalled,
      config,
      settings: readProjectSettingsFromSession(session).settings,
      purpose: input.purpose,
    }),
    outputGuidance: mediaGenerationOutputGuidance(input.purpose, project.aspectRatio),
    ...purposeContext,
    assetFiles: assetFiles.values(),
    warnings,
    resourceKeys: [...new Set([
      studioProjectInformationResourceKey(),
      studioProjectSettingsResourceKey(),
      ...purposeContext.resourceKeys,
    ])],
  };
}

function validateTargets(input: ReadMediaGenerationContextsInput): void {
  if (input.targets.length === 0) {
    throw new ProjectDataError('CORE_GENERATION_TARGET_INVALID', 'Name at least one generation target.', {
      suggestion: 'Pass --target <target>, once per target.',
    });
  }
  const scope = input.sceneStoryboardScope;
  if (input.targets.length > 1 && scope && (scope.sceneBeatsRevisionId !== undefined || scope.beatIds.length > 0)) {
    throw new ProjectDataError(
      'CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID',
      'A Scene Beats revision and Beat scope name one Scene; with several targets, each Scene uses its active revision and all its Beats.',
      { suggestion: 'Drop --revision and --beat, or pass one --target with them.' },
    );
  }
  for (const target of input.targets) {
    validateInput({ ...input, target });
  }
}

function validateInput(input: ReadMediaGenerationContextInput): void {
  const targetKind = MEDIA_PURPOSE_TARGET_KINDS[input.purpose];
  if (input.target.kind !== targetKind) {
    throw new ProjectDataError(
      'CORE_GENERATION_TARGET_INVALID',
      `${input.purpose} requires a ${targetKind} target, not ${input.target.kind}.`,
    );
  }
  if (input.target.kind === 'project' && input.target.id !== 'project') {
    throw new ProjectDataError(
      'CORE_GENERATION_TARGET_INVALID',
      `${input.purpose} requires the canonical project target.`,
    );
  }
  if (input.sceneStoryboardScope && input.purpose !== 'scene.storyboard-sheet') {
    throw new ProjectDataError(
      'CORE_MEDIA_GENERATION_CONTEXT_SCOPE_INVALID',
      'Scene Storyboard revision and Beat scope is only valid for scene.storyboard-sheet.',
    );
  }
}

function purposeExpectsVisualLanguage(purpose: ReadMediaGenerationContextInput['purpose']): boolean {
  return purpose !== 'image.edit'
    && purpose !== 'video.edit'
    && purpose !== 'cast.voice-sample'
    && purpose !== 'shot-plan.dialogue-audio';
}
