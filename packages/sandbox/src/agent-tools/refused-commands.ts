import { readRenkuInvocation, type RenkuInvocation } from '@gorenku/studio-cli/runtime-composition';

/** A renku command, or a way of running one, that the cloud sandbox refuses, and why. */
export interface RefusedCommandUse {
  /** What is refused, as the agent would type it. */
  name: string;
  reason: string;
  matches(invocation: RenkuInvocation): boolean;
}

const MACHINE_SETUP = 'This sets up or runs Renku on a computer; Renku Cloud runs it for you.';
const CLOUD_GENERATION = 'In Renku Cloud, generation runs through the provider\'s own MCP server in your AI app; Renku Cloud holds no provider keys. Follow the skill\'s cloud note: generate with the provider\'s tools, then bring the file in with renku_upload and renku_command ["media", "import", ...].';
const TELEMETRY = 'Renku Cloud sends no usage statistics from your sandbox, so there is nothing to turn on or off. renku telemetry status still works.';
const STORAGE_ROOT = 'Renku Cloud keeps every project in your own library; a command cannot point at another folder. Name a project with --project instead.';
const STANDARD_INPUT = 'renku_command has no standard input. Write the document with the command\'s files (under tmp/) and pass its path, such as --file tmp/operations/cast-operations.json.';

function family(words: readonly string[], reason: string): RefusedCommandUse {
  return {
    name: `renku ${words.join(' ')}`,
    reason,
    matches: ({ commandWords }) => words.every((word, index) => commandWords[index] === word),
  };
}

/** The only list of what renku_command refuses, matched with the CLI's own argument parser. */
export const REFUSED_COMMAND_USES: readonly RefusedCommandUse[] = [
  family(['studio', 'start'], MACHINE_SETUP),
  family(['studio', 'stop'], MACHINE_SETUP),
  family(['studio', 'mcp'], MACHINE_SETUP),
  family(['studio', 'server'], MACHINE_SETUP),
  family(['init'], MACHINE_SETUP),
  family(['credentials'], 'Renku Cloud stores no provider keys.'),
  family(['codex', 'permissions'], MACHINE_SETUP),
  family(['update'], 'Renku Cloud keeps itself up to date.'),
  family(['cloud'], 'renku cloud signs in and sends projects from a person\'s own computer; inside Renku Cloud the projects are already here.'),
  family(['generation', 'execute'], CLOUD_GENERATION),
  family(['generation', 'recover'], CLOUD_GENERATION),
  family(['telemetry', 'enable'], TELEMETRY),
  family(['telemetry', 'disable'], TELEMETRY),
  { name: '--storage-root', reason: STORAGE_ROOT, matches: ({ storageRoot }) => storageRoot !== undefined },
  // The parser reads `--file=-` as the value "-", and `--file -` as a lone "-" argument; both mean standard input.
  { name: '--file -', reason: STANDARD_INPUT, matches: ({ inputFiles, commandWords }) => inputFiles.includes('-') || commandWords.includes('-') },
];

/** The refusal these arguments meet, if any. */
export function refusedCommandUseFor(args: readonly string[]): RefusedCommandUse | undefined {
  const invocation = readRenkuInvocation(args);
  return REFUSED_COMMAND_USES.find((use) => use.matches(invocation));
}
