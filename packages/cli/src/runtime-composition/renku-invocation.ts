import { parseCliArguments } from '../arguments.js';

/** How the renku CLI itself reads an argument list: its command words and the flags that choose where it works. */
export interface RenkuInvocation {
  commandWords: string[];
  projectName: string | undefined;
  /** The --storage-root value, when the flag is present (an empty string when it has no value). */
  storageRoot: string | undefined;
  /** The --file values: the input documents the command reads. */
  inputFiles: string[];
}

export function readRenkuInvocation(args: readonly string[]): RenkuInvocation {
  const { cli } = parseCliArguments([...args]);
  const project = (cli.flags as { project?: unknown }).project;
  return {
    commandWords: [...cli.input],
    projectName: typeof project === 'string' && project.length > 0 ? project : undefined,
    storageRoot: cli.flags.storageRoot,
    inputFiles: [...(cli.flags.file ?? [])],
  };
}
