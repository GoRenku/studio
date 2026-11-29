import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';
import {
  GENERATION_TYPES,
  GENERATION_TYPE_SLUGS,
  type GenerationType,
  type GenerationTypeModel,
  type UpdateGenerationTypeSettingsChange,
} from '@gorenku/studio-core/client';
import { createProjectDataService } from '@gorenku/studio-core/server';
import type { RenkuCliIo } from '../../cli.js';
import { appendStudioResourceChangedEvent } from '../studio-resource-event-command.js';

export interface GenerationTypeCommandFlags {
  project?: string;
  generationType?: string;
  provider?: string;
  model?: string;
  modelName?: string;
  clearModel?: boolean;
  chooseRoute?: string;
  askBeforeGenerating?: string;
}

export interface RunGenerationTypeCommandOptions {
  input: string[];
  flags: GenerationTypeCommandFlags;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
}

type ProjectDataService = ReturnType<typeof createProjectDataService>;

const subcommands: Record<string, (options: RunGenerationTypeCommandOptions) => Promise<number>> = {
  show: showGenerationTypes,
  set: setGenerationType,
};

export async function runGenerationTypeCommand(
  options: RunGenerationTypeCommandOptions
): Promise<number> {
  const run = subcommands[options.input[0] ?? ''];
  if (!run) {
    throw invalidFlag('subcommand', 'Unknown settings generation command. Usage: renku settings generation show|set ...');
  }
  return run(options);
}

async function showGenerationTypes(options: RunGenerationTypeCommandOptions): Promise<number> {
  const service = createProjectDataService();
  const projectName = await resolveProjectName(service, options);
  const resource = await service.readProjectSettings({ projectName, homeDir: options.homeDir });
  const generationTypes = options.flags.generationType ? [parseGenerationType(options.flags.generationType)] : [...GENERATION_TYPES];
  const report = {
    enableProviderPromptExpansion: resource.settings.generation.enableProviderPromptExpansion,
    generationTypes: Object.fromEntries(generationTypes.map((generationType) => [generationType, resource.settings.generation[generationType]])),
  };
  if (!options.json) {
    options.io.stdout.log(`Generation Settings: ${resource.project.name}`);
  }
  options.io.stdout.log(JSON.stringify(report, null, 2));
  return 0;
}

async function setGenerationType(options: RunGenerationTypeCommandOptions): Promise<number> {
  const change = parseGenerationTypeChange(options.flags);
  const service = createProjectDataService();
  const projectName = await resolveProjectName(service, options);
  const report = await service.updateGenerationTypeSettings({
    projectName,
    homeDir: options.homeDir,
    ...change,
  });
  await appendStudioResourceChangedEvent({
    runtime: {
      projectName,
      homeDir: options.homeDir,
      json: options.json,
      io: options.io,
      projectDataService: service,
    },
    report: {
      project: {
        projectName: report.resource.project.name,
        id: report.resource.project.id,
      },
      resourceKeys: report.resourceKeys,
    },
    command: 'renku settings generation set',
  });
  if (options.json) {
    options.io.stdout.log(JSON.stringify(report, null, 2));
  } else {
    options.io.stdout.log(`Generation type updated: ${GENERATION_TYPE_SLUGS[change.generationType]}`);
    options.io.stdout.log(JSON.stringify(report.resource.settings.generation[change.generationType], null, 2));
  }
  return 0;
}

function parseGenerationTypeChange(flags: GenerationTypeCommandFlags): UpdateGenerationTypeSettingsChange {
  if (!flags.generationType) {
    throw invalidFlag('type', 'Missing required flag: --type.');
  }
  const change: UpdateGenerationTypeSettingsChange = { generationType: parseGenerationType(flags.generationType) };
  if (flags.provider !== undefined) {
    change.provider = flags.provider;
  }
  const model = parseModel(flags);
  if (model !== undefined) {
    change.model = model;
  }
  if (flags.chooseRoute !== undefined) {
    change.chooseRouteBeforeGenerating = parseOnOff(flags.chooseRoute, 'choose-route');
  }
  if (flags.askBeforeGenerating !== undefined) {
    change.askBeforeGenerating = parseOnOff(flags.askBeforeGenerating, 'ask-before-generating');
  }
  return change;
}

function parseGenerationType(value: string): GenerationType {
  const generationType = GENERATION_TYPES.find((candidate) => GENERATION_TYPE_SLUGS[candidate] === value);
  if (!generationType) {
    const accepted = GENERATION_TYPES.map((candidate) => GENERATION_TYPE_SLUGS[candidate]).join(', ');
    throw invalidFlag('type', `Unknown generation type: ${value}. Use one of: ${accepted}.`);
  }
  return generationType;
}

function parseModel(flags: GenerationTypeCommandFlags): GenerationTypeModel | null | undefined {
  if (flags.clearModel) {
    if (flags.model !== undefined || flags.modelName !== undefined) {
      throw invalidFlag('clear-model', 'Use either --clear-model or --model with --model-name, not both.');
    }
    return null;
  }
  if (flags.model === undefined && flags.modelName === undefined) {
    return undefined;
  }
  if (!flags.model || !flags.modelName) {
    throw invalidFlag('model', '--model and --model-name must be provided together.');
  }
  return { key: flags.model, name: flags.modelName };
}

function parseOnOff(value: string, flag: string): boolean {
  if (value === 'on') {
    return true;
  }
  if (value === 'off') {
    return false;
  }
  throw invalidFlag(flag, `--${flag} must be on or off.`);
}

async function resolveProjectName(
  service: ProjectDataService,
  options: RunGenerationTypeCommandOptions
): Promise<string> {
  const project = await service.resolveStudioProjectRef({
    projectName: options.flags.project,
    homeDir: options.homeDir,
  });
  return project.name;
}

function invalidFlag(flag: string, message: string): StructuredError {
  return new StructuredError({
    code: 'CLI167',
    message,
    issues: [
      createDiagnosticError(
        'CLI167',
        message,
        { path: [flag], context: 'renku settings generation' },
        'Run renku settings generation set --type image|image-edit|video|audio with --provider, --model and --model-name, --clear-model, --choose-route on|off or --ask-before-generating on|off.'
      ),
    ],
  });
}
