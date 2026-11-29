import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StructuredError, createDiagnosticError } from '@gorenku/studio-diagnostics';

/** Finds the installed Studio web app the local server serves. */
export function resolveStudioProductLayout(): {
  webAssetFiles: string;
} {
  let studioServerIndex: string;
  try {
    studioServerIndex = fileURLToPath(import.meta.resolve('@gorenku/studio/server'));
  } catch (error) {
    throw incompleteStudioRuntimeError([
      `@gorenku/studio/server (${error instanceof Error ? error.message : String(error)})`,
    ]);
  }
  const packageRoot = path.dirname(path.dirname(studioServerIndex));
  const webAssetFiles = path.join(packageRoot, 'dist');
  const missing = [webAssetFiles].filter((candidate) => !existsSync(candidate));
  if (missing.length > 0) {
    throw incompleteStudioRuntimeError(missing);
  }
  return { webAssetFiles };
}

function incompleteStudioRuntimeError(missing: string[]): StructuredError {
  return new StructuredError({
    code: 'CLI161',
    message: 'The Renku Studio runtime is incomplete.',
    issues: missing.map((candidate) =>
      createDiagnosticError(
        'CLI161',
        `Required Studio runtime path is missing: ${candidate}.`,
        { path: ['studio', 'start'], context: 'installed Renku product' },
        'Re-run the Renku installer and retry renku studio start.'
      )
    ),
  });
}
