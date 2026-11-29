import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { Scene, Screenplay } from '../../client/screenplay/index.js';
import { ProjectDataError } from '../project-data-error.js';
import { projectCanonicalScreenplayStructure } from './projections/structure.js';

const SCENE_RANGE_INVALID = 'SCREENPLAY_SCENE_RANGE_INVALID';
const SCENE_RANGE_SUGGESTION = 'Pass production numbers as <first>-<last>, such as 12-20, or one number. List them with `renku screenplay scene-number list`.';

/**
 * The Scenes of a production-number range, in screenplay order. The range is
 * `<first>-<last>` or one number, and holds every Scene from the first to the
 * last, numbered or not.
 */
export function selectScenesInProductionNumberRange(screenplay: Screenplay, range: string): Scene[] {
  const ordered = projectCanonicalScreenplayStructure(screenplay).scenes;
  const bounds = parseSceneRange(range);
  const [firstIndex, lastIndex] = bounds.map((number) =>
    ordered.findIndex((scene) => scene.productionNumber === number)
  ) as [number, number];
  const issues: DiagnosticIssue[] = [...new Set(bounds)]
    .filter((number) => !ordered.some((scene) => scene.productionNumber === number))
    .map((number) => rangeIssue(`No current Scene has production number ${number}.`));
  if (issues.length === 0 && lastIndex < firstIndex) {
    issues.push(rangeIssue(`Scene ${bounds[1]} comes before Scene ${bounds[0]}.`));
  }
  if (issues.length > 0) {
    throw rangeError(range, issues);
  }
  return ordered.slice(firstIndex, lastIndex + 1);
}

/** The Scenes with these ids, in the order given; fails naming every id that is not a current Scene. */
export function requireScenesById(screenplay: Screenplay, sceneIds: readonly string[]): Scene[] {
  if (sceneIds.length === 0) {
    throw new ProjectDataError('SCREENPLAY_SCENE_IDS_REQUIRED', 'Name at least one Scene.', {
      suggestion: 'Pass --scene <scene-id>, once per Scene.',
    });
  }
  const scenesById = new Map(screenplay.scenes.map((scene) => [scene.id, scene]));
  const issues = sceneIds.flatMap((sceneId, index) => scenesById.has(sceneId)
    ? []
    : [createDiagnosticError('SCREENPLAY_STRUCTURE_ENTRY_NOT_FOUND', `Scene was not found: ${sceneId}.`, { path: ['sceneIds', String(index)] })]);
  if (issues.length > 0) {
    throw new ProjectDataError('SCREENPLAY_STRUCTURE_ENTRY_NOT_FOUND', issues.length === 1 ? issues[0]!.message : `${issues.length} Scenes were not found.`, {
      issues,
      suggestion: 'Use Scene ids from the Screenplay structure resource.',
    });
  }
  return sceneIds.map((sceneId) => scenesById.get(sceneId)!);
}

function parseSceneRange(range: string): [string, string] {
  const parts = range.split('-').map((part) => part.trim());
  if (parts.length > 2 || parts.some((part) => part.length === 0)) {
    throw rangeError(range, [rangeIssue(`Scene range ${JSON.stringify(range)} is not <first>-<last> or one number.`)]);
  }
  return [parts[0]!, parts[parts.length - 1]!];
}

function rangeIssue(message: string): DiagnosticIssue {
  return createDiagnosticError(SCENE_RANGE_INVALID, message, { path: ['scenes'] }, SCENE_RANGE_SUGGESTION);
}

function rangeError(range: string, issues: DiagnosticIssue[]): ProjectDataError {
  return new ProjectDataError(SCENE_RANGE_INVALID, `Scene range ${JSON.stringify(range)} does not name current Scenes.`, {
    issues,
    suggestion: SCENE_RANGE_SUGGESTION,
  });
}
