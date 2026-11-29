import { createProjectDataService, type ProviderInputLinkIssuer, type RenkuAiApp } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type {
  MediaEngine,
  ProviderCatalogContext,
  ProviderExecutionContext,
} from '@gorenku/studio-engines';
import type { RenkuCliIo } from '../../cli.js';
import {
  dispatchCliCommand,
  writeJson,
  type CliCommandHandler,
  type CliCommandRuntime,
} from '../structured-command.js';
import { executeGenerationRequest } from './execute.js';
import { recoverGenerationRequest } from './recover.js';
import { showGenerationPreview } from './preview.js';
import { validateGenerationRequest } from './validate.js';
import { prepareGenerationRequest } from './prepare.js';
import { showGenerationContext } from './context.js';
import { renderGenerationContextAnswer } from './context-output/index.js';
import { renderGenerationExecution } from './execution-output.js';
import type { GenerationExecutionReport } from './execution-result.js';
import { showGenerationSchema } from './schema.js';
import { recordGenerationSchema } from './schema-record.js';
import { listGenerationModels, showGenerationModel } from './models/queries.js';
import { importGenerationModel, removeGenerationModel } from './models/mutations.js';
import { showGenerationModelGuide, writeGenerationModelGuide } from './models/guides.js';
import { linkGenerationDefaultModels } from './default-models-link.js';
import { showGenerationRouteOptions } from './route-options.js';
import { estimateGenerationRequest } from './estimate.js';
import { recordGenerationPrice, showGenerationPrice } from './price.js';
import { buildGenerationNativeRequests } from './native-request.js';
import { closeGenerationJob, listGenerationJobs, recordGenerationJobs } from './jobs.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';
import type { ProviderContextInput, ProviderExecutionContextInput } from './engine-context.js';

export interface GenerationCommandFlags {
  project?: string;
  file?: string | string[];
  output?: string;
  requestId?: string;
  expectedRequestSha256?: string[];
  purpose?: string;
  target?: string[];
  section?: string[];
  listSections?: boolean;
  revision?: string;
  beat?: string | string[];
  provider?: string;
  model?: string;
  detail?: string;
  routeIndex?: string[];
  query?: string;
  ifRevision?: string;
  generationType?: string;
  job?: string;
  reason?: string;
  unfinished?: boolean;
}

export type GenerationCommandRuntime = CliCommandRuntime & {
  mediaEngine?: MediaEngine;
  createCatalogContext?: (input: ProviderContextInput) => Promise<ProviderCatalogContext>;
  createProviderExecutionContext?: (input: ProviderExecutionContextInput) => Promise<ProviderExecutionContext>;
  /** Who links a native request's media references in Renku Cloud, passed with the run. */
  providerInputLinks?: ProviderInputLinkIssuer;
  /** The AI app the command runs for, when its runtime knows it. */
  aiApp?: RenkuAiApp;
};
export type GenerationCommandInput = Parameters<
  CliCommandHandler<GenerationCommandFlags, GenerationCommandRuntime>['run']
>[0];

const handlers = [
  { path: ['models', 'list'], run: listGenerationModels },
  { path: ['models', 'show'], run: showGenerationModel },
  { path: ['models', 'import'], run: importGenerationModel },
  { path: ['models', 'remove'], run: removeGenerationModel },
  { path: ['models', 'guide', 'show'], run: showGenerationModelGuide },
  { path: ['models', 'guide', 'write'], run: writeGenerationModelGuide },
  { path: ['default-models', 'link'], run: linkGenerationDefaultModels },
  { path: ['route', 'options'], run: showGenerationRouteOptions },
  { path: ['price', 'show'], run: showGenerationPrice },
  { path: ['price', 'record'], run: recordGenerationPrice },
  { path: ['estimate'], run: estimateGenerationRequest },
  { path: ['context'], run: showGenerationContext },
  { path: ['schema', 'show'], run: showGenerationSchema },
  { path: ['schema', 'record'], run: recordGenerationSchema },
  { path: ['validate'], run: validateGenerationRequest },
  { path: ['prepare'], run: prepareGenerationRequest },
  { path: ['preview', 'show'], run: showGenerationPreview },
  { path: ['native-request'], run: buildGenerationNativeRequests },
  { path: ['job', 'record'], run: recordGenerationJobs },
  { path: ['job', 'list'], run: listGenerationJobs },
  { path: ['job', 'close'], run: closeGenerationJob },
  { path: ['execute'], run: executeGenerationRequest },
  { path: ['recover'], run: recoverGenerationRequest },
] satisfies CliCommandHandler<GenerationCommandFlags, GenerationCommandRuntime>[];

const textRenderers: Record<string, (report: unknown) => string> = {
  context: (report) => renderGenerationContextAnswer(report as Awaited<ReturnType<typeof showGenerationContext>>),
  execute: (report) => renderGenerationExecution(report as GenerationExecutionReport),
  recover: (report) => renderGenerationExecution(report as GenerationExecutionReport),
};

export async function runGenerationCommand(options: {
  input: string[];
  flags: GenerationCommandFlags;
  json: boolean;
  io: RenkuCliIo;
  homeDir?: string;
  mediaEngine?: MediaEngine;
  providerCatalog?: ProviderCatalog;
  providerInputLinks?: ProviderInputLinkIssuer;
  aiApp?: RenkuAiApp;
}): Promise<number> {
  const runtime: GenerationCommandRuntime = {
    projectName: options.flags.project,
    homeDir: options.homeDir,
    json: options.json,
    io: options.io,
    projectDataService: createProjectDataService(),
    mediaEngine: options.mediaEngine,
    providerCatalog: options.providerCatalog,
    providerInputLinks: options.providerInputLinks,
    aiApp: options.aiApp,
  };
  const result = await dispatchCliCommand({
    commandPath: options.input,
    flags: options.flags,
    runtime,
    handlers,
    unknownCommand: (commandPath) => new StructuredError({
      code: 'CLI019',
      message: `Unknown generation command: ${commandPath.join(' ') || '(none)'}.`,
      suggestion: 'Use generation context, models, models guide show|write, default-models link, route options, price show|record, estimate, schema show|record, prepare, validate, preview show, native-request, job record|list|close, execute, or recover.',
    }),
  });
  const render = textRenderers[options.input.join(' ')];
  if (!options.json && render) {
    options.io.stdout.log(render(result));
  } else {
    writeJson(options.io, result);
  }
  return 0;
}
