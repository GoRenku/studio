import { describe, expect, it } from 'vitest';
import {
  MEDIA_GENERATION_CONTEXT_ENVELOPE_KEYS,
  MEDIA_GENERATION_CONTEXT_SECTIONS,
  type MediaGenerationContextReport,
} from '../../client/media-generation-context.js';
import { parseMediaGenerationContextSectionNames, sliceMediaGenerationContext } from './sections.js';

const REPORT_KEYS = [
  'valid', 'project', 'purpose', 'target', 'outputMediaKind', 'workflowPolicy', 'outputGuidance',
  'targetContext', 'visualLanguage', 'assetFiles', 'suggestedReferences', 'warnings', 'resourceKeys',
] as const satisfies readonly (keyof MediaGenerationContextReport)[];

/** A stand-in report: each key holds its own name, so a slice shows exactly which keys it kept. */
const report = Object.fromEntries(REPORT_KEYS.map((key) => [key, key])) as unknown as MediaGenerationContextReport;

describe('media generation context sections', () => {
  it('A4: every report key outside the envelope belongs to exactly one section', () => {
    const sectionKeys = Object.values(MEDIA_GENERATION_CONTEXT_SECTIONS).flat();
    expect(new Set(sectionKeys).size).toBe(sectionKeys.length);
    expect([...MEDIA_GENERATION_CONTEXT_ENVELOPE_KEYS, ...sectionKeys].sort()).toEqual([...REPORT_KEYS].sort());
  });

  it('A4: a slice keeps the envelope and the chosen sections, in the report order', () => {
    expect(Object.keys(sliceMediaGenerationContext(report, ['media', 'output-guidance']))).toEqual([
      'valid', 'project', 'purpose', 'target', 'outputMediaKind', 'outputGuidance', 'assetFiles', 'warnings',
    ]);
    expect(sliceMediaGenerationContext(report, [])).toEqual({
      valid: 'valid', project: 'project', purpose: 'purpose', target: 'target', warnings: 'warnings',
    });
    expect(sliceMediaGenerationContext(report, Object.keys(MEDIA_GENERATION_CONTEXT_SECTIONS) as never)).toEqual(report);
  });

  it('A4: section names come back once each, in the order given', () => {
    expect(parseMediaGenerationContextSectionNames(['target-context', 'media', 'target-context'])).toEqual(['target-context', 'media']);
  });

  it('A4: unknown section names fail together, and the error lists the valid names', () => {
    let failure: unknown;
    try {
      parseMediaGenerationContextSectionNames(['media', 'prompts', 'targetContext']);
    } catch (error) {
      failure = error;
    }
    const suggestion = `Use one of: ${Object.keys(MEDIA_GENERATION_CONTEXT_SECTIONS).join(', ')}.`;
    expect(failure).toMatchObject({
      code: 'CORE_MEDIA_GENERATION_CONTEXT_SECTION_UNKNOWN',
      suggestion,
      issues: [
        { message: 'Unknown generation context section: prompts.', location: { path: ['sections', '1'] }, suggestion },
        { message: 'Unknown generation context section: targetContext.', location: { path: ['sections', '2'] }, suggestion },
      ],
    });
  });
});
