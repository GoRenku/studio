import { parseCliArguments } from '../arguments.js';

/** How the renku CLI itself reads an argument list: its command words and its --project flag. */
export interface RenkuInvocation {
  commandWords: string[];
  projectName: string | undefined;
}

export function readRenkuInvocation(args: readonly string[]): RenkuInvocation {
  const { cli } = parseCliArguments([...args]);
  const project = (cli.flags as { project?: unknown }).project;
  return { commandWords: [...cli.input], projectName: typeof project === 'string' && project.length > 0 ? project : undefined };
}
