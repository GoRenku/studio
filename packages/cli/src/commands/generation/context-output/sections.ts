import {
  MEDIA_GENERATION_CONTEXT_SECTIONS,
  type MediaGenerationContextSectionName,
  type MediaGenerationContextSlice,
} from '@gorenku/studio-core/client';
import type { GenerationContextAnswer, GenerationContextSectionList } from '../context.js';
import { renderMedia, renderReferenceSuggestions } from './media.js';
import { renderContextValue } from './values.js';

/** Each section's heading and text, in the order Core lists the sections. */
const SECTION_TEXT: Record<MediaGenerationContextSectionName, { heading: string; render: (report: MediaGenerationContextSlice) => string }> = {
  'workflow-policy': { heading: 'Workflow Policy', render: (report) => renderContextValue(report.workflowPolicy) },
  'output-guidance': {
    heading: 'Output Guidance',
    render: (report) => renderContextValue({ outputMediaKind: report.outputMediaKind, ...report.outputGuidance }),
  },
  'target-context': { heading: 'Target Context', render: (report) => renderContextValue(report.targetContext) },
  'visual-language': { heading: 'Visual Language', render: (report) => renderContextValue(report.visualLanguage) },
  'reference-suggestions': { heading: 'Reference Suggestions', render: renderReferenceSuggestions },
  media: { heading: 'Media', render: renderMedia },
  'resource-keys': { heading: 'Resource Keys', render: (report) => renderContextValue(report.resourceKeys) },
};

/** A context, several contexts, or the section list, as readable text. */
export function renderGenerationContextAnswer(answer: GenerationContextAnswer): string {
  if ('sections' in answer) {
    return renderSectionList(answer);
  }
  if ('contexts' in answer) {
    return answer.contexts
      .map((report, index) => `# Context ${index + 1}\n\n${renderMediaGenerationContext(report)}`)
      .join('\n\n');
  }
  return renderMediaGenerationContext(answer);
}

/** The envelope, then each section the report holds, then its warnings. */
export function renderMediaGenerationContext(report: MediaGenerationContextSlice): string {
  const sections: Array<[string, string]> = [
    ['Generation', renderContextValue({ valid: report.valid, purpose: report.purpose, target: report.target })],
    ['Project', renderContextValue(report.project)],
    ...heldSections(report).map((name): [string, string] => [SECTION_TEXT[name].heading, SECTION_TEXT[name].render(report)]),
    ['Warnings', renderContextValue(report.warnings)],
  ];
  return sections.map(([heading, text]) => `## ${heading}\n${text}`).join('\n\n');
}

function heldSections(report: MediaGenerationContextSlice): MediaGenerationContextSectionName[] {
  return (Object.keys(MEDIA_GENERATION_CONTEXT_SECTIONS) as MediaGenerationContextSectionName[])
    .filter((name) => MEDIA_GENERATION_CONTEXT_SECTIONS[name].every((key) => key in report));
}

function renderSectionList(list: GenerationContextSectionList): string {
  return list.sections.map(({ name, reportKeys }) => `${name}: ${reportKeys.join(', ')}`).join('\n');
}
