import { StructuredError } from '@gorenku/studio-diagnostics';
import { currentCommandFiles } from '../../runtime/command-files.js';

/** Writes a generation answer as a JSON document at `output`, where the run's command files keep it, replacing a regular file there. */
export async function writeGenerationJsonOutput(output: string, value: unknown, subject: string): Promise<string> {
  try {
    return await currentCommandFiles().writeText(output, `${JSON.stringify(value, null, 2)}\n`);
  } catch (error) {
    throw new StructuredError({
      code: 'CLI166',
      message: `Could not write ${subject} output: ${output}.`,
      suggestion: error instanceof Error ? error.message : undefined,
    });
  }
}
