import { readRenkuInvocation } from '@gorenku/studio-cli/runtime-composition';

/** A renku command family the cloud sandbox does not run, and why. */
export interface RefusedCommandFamily {
  words: readonly string[];
  reason: string;
}

const MACHINE_SETUP = 'This sets up or runs Renku on a computer; Renku Cloud runs it for you.';
const CLOUD_GENERATION = 'In Renku Cloud, generation runs through the provider\'s own MCP server in your AI app; Renku Cloud holds no provider keys. Follow the skill\'s cloud note: generate with the provider\'s tools, then bring the file in with renku_upload and renku_command ["media", "import", ...].';

/** The only list of commands renku_command refuses. */
export const REFUSED_COMMAND_FAMILIES: readonly RefusedCommandFamily[] = [
  { words: ['studio', 'start'], reason: MACHINE_SETUP },
  { words: ['studio', 'stop'], reason: MACHINE_SETUP },
  { words: ['studio', 'mcp'], reason: MACHINE_SETUP },
  { words: ['studio', 'server'], reason: MACHINE_SETUP },
  { words: ['init'], reason: MACHINE_SETUP },
  { words: ['credentials'], reason: 'Renku Cloud stores no provider keys.' },
  { words: ['codex', 'permissions'], reason: MACHINE_SETUP },
  { words: ['update'], reason: 'Renku Cloud keeps itself up to date.' },
  { words: ['sample-film', 'install'], reason: 'The sandbox cannot download the sample film; it has no Internet access.' },
  { words: ['generation', 'execute'], reason: CLOUD_GENERATION },
  { words: ['generation', 'recover'], reason: CLOUD_GENERATION },
];

/** The refused family these arguments belong to, read with the CLI's own argument parser. */
export function refusedFamilyFor(args: readonly string[]): RefusedCommandFamily | undefined {
  const { commandWords } = readRenkuInvocation(args);
  return REFUSED_COMMAND_FAMILIES.find((family) => family.words.every((word, index) => commandWords[index] === word));
}
