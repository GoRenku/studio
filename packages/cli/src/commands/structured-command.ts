import type { ProjectDataService } from '@gorenku/studio-core/server';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { RenkuCliIo } from '../cli.js';
import type { ProviderCatalog } from '@gorenku/studio-core/server';
import { readCommandText } from '../runtime/command-files.js';

export interface CliCommandRuntime {
  projectName?: string;
  homeDir?: string;
  json: boolean;
  io: RenkuCliIo;
  projectDataService: ProjectDataService;
  /** The runtime's providers; unset, Renku's providers from Engines. */
  providerCatalog?: ProviderCatalog;
}

export interface CliCommandHandler<
  Flags,
  Runtime extends CliCommandRuntime = CliCommandRuntime,
> {
  path: readonly string[];
  run(input: {
    flags: Flags;
    runtime: Runtime;
  }): Promise<unknown>;
}

export async function dispatchCliCommand<
  Flags,
  Runtime extends CliCommandRuntime = CliCommandRuntime,
>(input: {
  commandPath: readonly string[];
  flags: Flags;
  runtime: Runtime;
  handlers: readonly CliCommandHandler<Flags, Runtime>[];
  unknownCommand: (commandPath: readonly string[]) => StructuredError;
}): Promise<unknown> {
  assertUniqueCommandPaths(input.handlers);
  const handler = input.handlers.find((candidate) =>
    matchesCommandPath(candidate.path, input.commandPath)
  );
  if (!handler) {
    throw input.unknownCommand(input.commandPath);
  }
  return handler.run({ flags: input.flags, runtime: input.runtime });
}

export function assertUniqueCommandPaths(
  handlers: readonly Pick<CliCommandHandler<unknown>, 'path'>[]
): void {
  const paths = handlers.map((handler) => handler.path.join(' '));
  const duplicate = paths.find(
    (path, index) => path.trim().length === 0 || paths.indexOf(path) !== index
  );
  if (duplicate !== undefined) {
    throw new StructuredError({
      code: 'CLI006',
      message: duplicate
        ? `CLI command handler path is duplicated: ${duplicate}.`
        : 'CLI command handler path must not be empty.',
    });
  }
}

export function requiredFlag(value: string | undefined, flag: string): string {
  if (!value) {
    throw new StructuredError({
      code: 'CLI001',
      message: `Missing required flag: ${flag}.`,
    });
  }
  return value;
}

export async function readJsonFile(filePath: string): Promise<unknown> {
  return JSON.parse(await readCommandText(filePath)) as unknown;
}

export function writeJson(io: RenkuCliIo, value: unknown): void {
  io.stdout.log(JSON.stringify(value, null, 2));
}

function matchesCommandPath(
  expected: readonly string[],
  actual: readonly string[]
): boolean {
  return (
    expected.length === actual.length &&
    expected.every((segment, index) => actual[index] === segment)
  );
}
