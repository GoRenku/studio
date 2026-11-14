import type { CommandFamily } from './registry.js';

/**
 * What a renku command works on, apart from the Project its --project names:
 * - `project`: a Project, the one --project names or else the current one;
 * - `namedProject`: the Project its next word names, as `project open <name>`;
 * - `newProject`: the Project it creates, named by its next word;
 * - `focusedProject`: the Project Studio's focus shows, when a tab shows one;
 * - `account`: the account alone, such as its settings, models or the
 *   current Project's name.
 */
export type CommandWorkplace = 'project' | 'namedProject' | 'newProject' | 'focusedProject' | 'account';

type FamilyWorkplace = CommandWorkplace | { bySubcommand: Readonly<Record<string, CommandWorkplace>>; otherwise: CommandWorkplace };

/** Where each command family works; a family whose commands differ names its subcommands. */
const COMMAND_WORKPLACES: Readonly<Record<CommandFamily, FamilyWorkplace>> = {
  create: 'newProject',
  init: 'account',
  about: 'account',
  asset: 'project',
  cast: 'project',
  director: 'project',
  info: 'project',
  settings: 'project',
  credentials: 'account',
  'production-design': 'project',
  inspiration: 'project',
  // Personal models and guides, the Default Model List, recorded prices and schemas are the account's.
  generation: { bySubcommand: { models: 'account', 'default-models': 'account', price: 'account', schema: 'account' }, otherwise: 'project' },
  lookbook: 'project',
  media: 'project',
  location: 'project',
  prop: 'project',
  // The current Project's name is the account's; opening, migrating or selecting one works on that Project.
  project: { bySubcommand: { open: 'namedProject', migrate: 'namedProject', select: 'namedProject' }, otherwise: 'account' },
  screenplay: 'project',
  'shot-plan': 'project',
  studio: { bySubcommand: { current: 'focusedProject', 'notify-refresh': 'project' }, otherwise: 'account' },
  'sample-film': 'account',
  codex: 'account',
  cloud: 'account',
  telemetry: 'account',
  update: 'account',
  trash: 'project',
};

/** Where a command works, from its command words; an unknown command, or none, is the account's. */
export function commandWorkplace(commandWords: readonly string[]): CommandWorkplace {
  const [family, subcommand] = commandWords;
  if (family === undefined || !Object.hasOwn(COMMAND_WORKPLACES, family)) {
    return 'account';
  }
  const workplace = COMMAND_WORKPLACES[family as CommandFamily];
  if (typeof workplace === 'string') {
    return workplace;
  }
  return subcommand !== undefined && Object.hasOwn(workplace.bySubcommand, subcommand) ? workplace.bySubcommand[subcommand]! : workplace.otherwise;
}
