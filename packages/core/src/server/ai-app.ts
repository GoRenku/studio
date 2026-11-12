import { StructuredError } from '@gorenku/studio-diagnostics';

/** The AI app a Renku Cloud command runs for: Codex, or another app such as Claude Code. */
export type RenkuAiApp = 'codex' | 'other';

/**
 * Reads the AI app from `RENKU_AI_APP`, which the cloud sandbox sets for each
 * command from the MCP session that sent it. Local installs leave it unset, so
 * `null` means the app is not known here. Any other value is a broken setup
 * and fails clearly instead of guessing.
 */
export function readRenkuAiApp(value: string | undefined = process.env.RENKU_AI_APP): RenkuAiApp | null {
  if (value === undefined) {
    return null;
  }
  if (value === 'codex' || value === 'other') {
    return value;
  }
  throw new StructuredError({
    code: 'CORE_AI_APP_INVALID',
    message: `RENKU_AI_APP must be "codex", "other" or unset, not "${value}".`,
    suggestion: 'Unset RENKU_AI_APP on your own computer; only the Renku Cloud sandbox sets it, for each command it runs.',
  });
}
