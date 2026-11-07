import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { LOCATION_SET_LAYOUT_BLOCK_LIMIT } from '../../client/location-set-layouts/set-layout-json-schema.js';
import type { LocationSetLayout } from '../../client/location-set-layouts/types.js';
import { parseStoredStagingDocument, type StoredStagingDocument } from '../staging-json/stored-document.js';
import { invalid, stagingJsonIssue, stagingJsonShapeIssues, type StagingJsonIssueContext } from '../staging-json/validator.js';

const INVALID = 'CORE_SET_LAYOUT_INVALID';
const STORED_INVALID = 'CORE_SET_LAYOUT_STORED_INVALID';
const SUGGESTION = 'Print the contract with `renku location set-layout schema`, fix the reported issues and write the layout again.';

export function assertLocationSetLayout(layout: unknown, filePath?: string): asserts layout is LocationSetLayout {
  const context = { code: INVALID, suggestion: SUGGESTION, ...(filePath ? { filePath } : {}) };
  const issues = stagingJsonShapeIssues('setLayout', layout, context);
  if (issues.length === 0) {
    issues.push(...setLayoutSemanticIssues(layout as LocationSetLayout, context));
  }
  if (issues.length > 0) {
    throw invalid(context, issues, 'The Location set layout failed validation.');
  }
}

export function parseStoredLocationSetLayout(text: string, locationId: string): StoredStagingDocument<LocationSetLayout> {
  return parseStoredStagingDocument<LocationSetLayout>({
    kind: 'setLayout',
    field: 'layout',
    text,
    code: STORED_INVALID,
    path: ['location', locationId, 'setLayout'],
    suggestion: 'Write the layout again with `renku location set-layout write`.',
    semanticIssues: (layout, basePath) => setLayoutSemanticIssues(layout, { code: STORED_INVALID, suggestion: '', basePath }),
  });
}

function setLayoutSemanticIssues(layout: LocationSetLayout, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const issues: DiagnosticIssue[] = [];
  const keys = new Set<string>();
  layout.objects.forEach((object, index) => {
    if (keys.has(object.key)) {
      issues.push(stagingJsonIssue(`Set object key ${object.key} is used more than once.`, ['objects', String(index), 'key'], context));
    }
    keys.add(object.key);
  });
  const blockCount = layout.objects.reduce((total, object) => total + object.blocks.length, 0);
  if (blockCount > LOCATION_SET_LAYOUT_BLOCK_LIMIT) {
    issues.push(stagingJsonIssue(
      `A set layout can hold at most ${LOCATION_SET_LAYOUT_BLOCK_LIMIT} blocks; this one has ${blockCount}.`,
      ['objects'],
      context
    ));
  }
  return issues;
}
