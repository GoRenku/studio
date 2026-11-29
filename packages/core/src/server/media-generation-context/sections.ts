import { createDiagnosticError } from '@gorenku/studio-diagnostics';
import {
  MEDIA_GENERATION_CONTEXT_ENVELOPE_KEYS,
  MEDIA_GENERATION_CONTEXT_SECTIONS,
  type MediaGenerationContextReport,
  type MediaGenerationContextSectionName,
  type MediaGenerationContextSlice,
} from '../../client/media-generation-context.js';
import { ProjectDataError } from '../project-data-error.js';

const SECTION_NAMES = Object.keys(MEDIA_GENERATION_CONTEXT_SECTIONS) as MediaGenerationContextSectionName[];

/** The named sections, once each in the order given; fails naming every name that is not a section. */
export function parseMediaGenerationContextSectionNames(names: readonly string[]): MediaGenerationContextSectionName[] {
  const suggestion = `Use one of: ${SECTION_NAMES.join(', ')}.`;
  const issues = names.flatMap((name, index) => isSectionName(name)
    ? []
    : [createDiagnosticError(
        'CORE_MEDIA_GENERATION_CONTEXT_SECTION_UNKNOWN',
        `Unknown generation context section: ${name}.`,
        { path: ['sections', String(index)] },
        suggestion,
      )]);
  if (issues.length > 0) {
    throw new ProjectDataError(
      'CORE_MEDIA_GENERATION_CONTEXT_SECTION_UNKNOWN',
      issues.length === 1 ? issues[0]!.message : `${issues.length} generation context sections are unknown.`,
      { issues, suggestion },
    );
  }
  return [...new Set(names as MediaGenerationContextSectionName[])];
}

/** The report's envelope and the keys of the chosen sections. */
export function sliceMediaGenerationContext(
  report: MediaGenerationContextReport,
  sections: readonly MediaGenerationContextSectionName[],
): MediaGenerationContextSlice {
  const keys = [
    ...MEDIA_GENERATION_CONTEXT_ENVELOPE_KEYS,
    ...sections.flatMap((section) => MEDIA_GENERATION_CONTEXT_SECTIONS[section]),
  ];
  return Object.fromEntries(
    Object.entries(report).filter(([key]) => (keys as readonly string[]).includes(key)),
  ) as MediaGenerationContextSlice;
}

function isSectionName(name: string): name is MediaGenerationContextSectionName {
  return (SECTION_NAMES as readonly string[]).includes(name);
}
