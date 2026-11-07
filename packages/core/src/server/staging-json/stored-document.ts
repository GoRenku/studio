import { invalid, parseStagingJsonText, stagingJsonIssue, stagingJsonShapeIssues, type StagingJsonKind } from './validator.js';

/** A versioned document stored in one JSON column: `{ version, <field>: document }`. */
export interface StoredStagingDocument<T> {
  version: number;
  document: T;
}

/**
 * Validates a stored column value on read. Fails with `code` when the stored
 * JSON no longer matches the current contract.
 */
export function parseStoredStagingDocument<T>(input: {
  kind: StagingJsonKind;
  field: string;
  text: string;
  code: string;
  path: string[];
  suggestion: string;
  semanticIssues?: (document: T, basePath: string[]) => ReturnType<typeof stagingJsonShapeIssues>;
}): StoredStagingDocument<T> {
  const context = { code: input.code, suggestion: input.suggestion, basePath: input.path };
  const value = parseStagingJsonText(input.text, context) as Record<string, unknown>;
  const version = value.version;
  const issues = typeof version === 'number' && Number.isSafeInteger(version) && version >= 1
    ? []
    : [stagingJsonIssue('Stored version must be a positive integer.', ['version'], context)];
  const unknownKeys = Object.keys(value).filter((key) => key !== 'version' && key !== input.field);
  issues.push(...unknownKeys.map((key) => stagingJsonIssue(`Stored document has an unknown field: ${key}.`, [key], context)));
  const basePath = [...input.path, input.field];
  const shape = stagingJsonShapeIssues(input.kind, value[input.field], { ...context, basePath });
  issues.push(...shape);
  if (shape.length === 0 && input.semanticIssues) {
    issues.push(...input.semanticIssues(value[input.field] as T, basePath));
  }
  if (issues.length > 0) {
    throw invalid(context, issues, `The stored ${input.kind} at ${input.path.join('.')} does not match the current contract.`);
  }
  return { version: version as number, document: value[input.field] as T };
}

export function serializeStoredStagingDocument(field: string, stored: StoredStagingDocument<unknown>): string {
  return JSON.stringify({ version: stored.version, [field]: stored.document });
}
