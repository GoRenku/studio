import { runWithCoreHost, type CoreHost, type ProviderInputLinkIssuer, type RenkuAiApp } from '@gorenku/studio-core/server';
import { runRenkuCommand } from '@gorenku/studio-cli';
import type { CommandFiles } from '@gorenku/studio-cli/runtime-composition';

/** Where one command runs inside a cloud object, and for whom. */
export interface InProcessCommand {
  args: readonly string[];
  coreHost: CoreHost;
  aiApp: RenkuAiApp;
  /** The Project files its --file, --receipt and --output paths name. */
  commandFiles: CommandFiles;
  /** Who links a native request's media references; only a Project object has one. */
  providerInputLinks?: ProviderInputLinkIssuer;
}

/** What a command printed, as the renku program writes it: each line its CLI writes, then a newline. */
export interface InProcessOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Runs one renku command in this object, with the CLI's own parsing and
 * commands under the object's Core host. What it prints is captured; while
 * it runs, `onStarted` is given a way to read what it has printed so far.
 * A failure the CLI does not report itself is reported as its error output.
 */
export async function runCommandInProcess(command: InProcessCommand, onStarted?: (printed: () => string) => void): Promise<InProcessOutput> {
  let stdout = '';
  let stderr = '';
  onStarted?.(() => stdout);
  try {
    const exitCode = await runWithCoreHost(command.coreHost, () => runRenkuCommand([...command.args], {
      io: {
        stdout: { log: (message: string) => void (stdout += `${message}\n`) },
        stderr: { error: (message: string) => void (stderr += `${message}\n`) },
      },
      commandFiles: command.commandFiles,
      providerInputLinks: command.providerInputLinks,
      aiApp: command.aiApp,
    }));
    return { exitCode, stdout, stderr };
  } catch (error) {
    return { exitCode: 1, stdout, stderr: `${stderr}${error instanceof Error ? error.message : String(error)}\n` };
  }
}
