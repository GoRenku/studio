import type { ScreenplayAnalysis } from '../../client/screenplay-analysis/index.js';

/**
 * The part of an analysis about some Scenes: their Scene analyses, and the
 * Act segments and Scene groups holding them, each listing only those Scenes.
 * The story line, key beats, audience questions and suggested Scenes stay whole.
 */
export function limitScreenplayAnalysisToScenes(
  analysis: ScreenplayAnalysis,
  sceneIds: ReadonlySet<string>,
): ScreenplayAnalysis {
  const limitSceneIds = <T extends { sceneIds: string[] }>(parts: T[]): T[] => parts
    .map((part) => ({ ...part, sceneIds: part.sceneIds.filter((sceneId) => sceneIds.has(sceneId)) }))
    .filter((part) => part.sceneIds.length > 0);
  return {
    ...analysis,
    actSegments: limitSceneIds(analysis.actSegments),
    ...(analysis.sceneGroups ? { sceneGroups: limitSceneIds(analysis.sceneGroups) } : {}),
    sceneAnalyses: analysis.sceneAnalyses.filter((sceneAnalysis) => sceneIds.has(sceneAnalysis.sceneId)),
  };
}
