import type { MediaGenerationContextSlice } from '@gorenku/studio-core/client';
import { renderContextFields, renderContextValue } from './values.js';

/** Candidates show their Asset's title and path when the answer holds the media section. */
export function renderReferenceSuggestions(report: MediaGenerationContextSlice): string {
  const assetFiles = new Map((report.assetFiles ?? []).map((assetFile) => [assetFile.id, assetFile]));
  return (report.suggestedReferences ?? []).map((group) => {
    const { candidates, ...relationship } = group;
    const entries = candidates.map((candidate) => {
      const assetFile = assetFiles.get(candidate.assetFileId);
      return renderContextFields({
        ...candidate,
        ...(assetFile ? { title: assetFile.title, path: assetFile.projectRelativePath } : {}),
      });
    });
    return `${renderContextFields(relationship)}\nCandidates:\n${entries.join('\n\n') || '[]'}`;
  }).join('\n\n') || '[]';
}

export function renderMedia(report: MediaGenerationContextSlice): string {
  return (report.assetFiles ?? []).map((assetFile) => renderContextValue(assetFile)).join('\n\n') || '[]';
}
