import { parseCliArguments } from '../arguments.js';
import { commandWorkplace } from '../commands/command-workplaces.js';

/**
 * What one renku command needs in order to run, read with the CLI's own
 * parser: a Project it names (with --project, or as `project open <name>`
 * does), the current Project, the Project Studio's focus shows, the account
 * alone, or a new Project it creates.
 */
export type RenkuCommandTarget =
  | { kind: 'namedProject'; projectName: string }
  | { kind: 'currentProject' }
  | { kind: 'focusedProject' }
  | { kind: 'account' }
  | { kind: 'newProject'; projectName: string };

export function readRenkuCommandTarget(args: readonly string[]): RenkuCommandTarget {
  const { cli } = parseCliArguments([...args]);
  const words = cli.input;
  const project = (cli.flags as { project?: unknown }).project;
  const flagProject = typeof project === 'string' && project.length > 0 ? project : undefined;
  switch (commandWorkplace(words)) {
    case 'project':
      return flagProject ? { kind: 'namedProject', projectName: flagProject } : { kind: 'currentProject' };
    // `project open <name>`: the name follows the two command words.
    case 'namedProject':
      return words[2] ? { kind: 'namedProject', projectName: words[2] } : { kind: 'account' };
    // `create <name>`: the name follows the command word.
    case 'newProject':
      return words[1] ? { kind: 'newProject', projectName: words[1] } : { kind: 'account' };
    case 'focusedProject':
      return { kind: 'focusedProject' };
    case 'account':
      return { kind: 'account' };
  }
}

