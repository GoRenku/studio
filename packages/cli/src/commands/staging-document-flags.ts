import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';

/**
 * Reads `--expected-version`: `new` when no document exists yet, otherwise the
 * version the new document was based on.
 */
export function parseExpectedVersionFlag(value: string | undefined): number | null {
  const text = value?.trim();
  if (text === 'new') {
    return null;
  }
  if (text && /^[1-9][0-9]*$/.test(text)) {
    return Number(text);
  }
  const suggestion = 'Pass --expected-version new for a first write, or the version printed by the show command.';
  throw new StructuredError({
    code: 'CLI_STAGING_EXPECTED_VERSION_INVALID',
    message: '--expected-version must be `new` or a positive whole number.',
    issues: [createDiagnosticError('CLI_STAGING_EXPECTED_VERSION_INVALID', `Received: ${text ?? '(none)'}.`, { path: ['--expected-version'], context: 'renku CLI arguments' }, suggestion)],
    suggestion,
  });
}
