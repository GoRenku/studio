import {
  createDiagnosticError,
  isStructuredError,
  StructuredError,
  type DiagnosticIssue,
} from '@gorenku/studio-diagnostics';

/** A request command's `--file` values, in the order given; at least one. */
export function requestFileFlagValues(value: string | string[] | undefined): string[] {
  const files = value === undefined ? [] : [value].flat();
  if (files.length === 0) {
    throw new StructuredError({ code: 'CLI001', message: 'Missing required flag: --file.' });
  }
  return files;
}

/**
 * Answers each request file, in order. Every file is tried; when any fails,
 * the command fails once, naming each failing file with its own error, so a
 * list is fixed in one pass.
 */
export async function answerEachGenerationRequest<T>(
  files: readonly string[],
  answer: (file: string) => Promise<T>,
): Promise<T[]> {
  const answers: T[] = [];
  const issues: DiagnosticIssue[] = [];
  let failed = 0;
  for (const [index, file] of files.entries()) {
    try {
      answers.push(await answer(file));
    } catch (error) {
      if (!isStructuredError(error)) {
        throw error;
      }
      failed += 1;
      issues.push(
        createDiagnosticError(error.code, `${file}: ${error.message}`, { filePath: file, path: ['files', String(index)] }, error.suggestion),
        ...error.issues.map((issue) => ({ ...issue, location: { ...issue.location, filePath: issue.location.filePath ?? file } })),
      );
    }
  }
  if (failed > 0) {
    throw new StructuredError({
      code: 'CLI_GENERATION_REQUESTS_FAILED',
      message: `${failed} of ${files.length} generation requests failed.`,
      issues,
      suggestion: 'Fix each request named in the issues, then run the command again with every --file.',
    });
  }
  return answers;
}
