import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import { STAGING_LIMITS } from '../../client/shot-plan-staging/staging-json-schema.js';
import type { ShotPlanStaging, StagingTargetRef } from '../../client/shot-plan-staging/types.js';
import { stagingJsonIssue, stagingJsonShapeIssues, type StagingJsonIssueContext } from '../staging-json/validator.js';
import { coverageIssues } from './coverage-validation.js';

export const STAGING_SUGGESTION =
  'Print the contract with `renku shot-plan staging schema`, fix the reported issues and write the staging again.';

/** Keys of everything in one staging, for resolving references inside it. */
interface StagingIndex {
  cast: ReadonlySet<string>;
  extras: ReadonlySet<string>;
  props: ReadonlySet<string>;
  dressing: ReadonlySet<string>;
  cameras: ReadonlySet<string>;
}

type TargetResolvers = { [K in StagingTargetRef['kind']]: (ref: Extract<StagingTargetRef, { kind: K }>, index: StagingIndex) => boolean };

/** One resolver per reference kind; a reference must name an entry of this staging. */
const TARGET_RESOLVERS: TargetResolvers = {
  cast: (ref, index) => index.cast.has(ref.castMemberId),
  extra: (ref, index) => index.extras.has(ref.key),
  prop: (ref, index) => index.props.has(ref.propId),
  dressing: (ref, index) => index.dressing.has(ref.key),
  camera: (ref, index) => index.cameras.has(ref.key),
};

interface MarkOwner {
  path: string[];
  kind: 'figure' | 'object' | 'camera';
  marks: ReadonlyArray<{ id: string; frame: number; position?: unknown; unroll?: number }>;
  imageCard: boolean;
  follows: boolean;
}

type DocumentCheck = (staging: ShotPlanStaging, index: StagingIndex, context: StagingJsonIssueContext) => DiagnosticIssue[];

/**
 * Structural validation of a staging document: the JSON Schema first, then
 * every rule that needs only the document itself. Project references are
 * checked separately.
 */
export function stagingStructureIssues(value: unknown, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const shape = stagingJsonShapeIssues('staging', value, context);
  if (shape.length > 0) {
    return shape;
  }
  const staging = value as ShotPlanStaging;
  const index = indexStaging(staging);
  return DOCUMENT_CHECKS.flatMap((check) => check(staging, index, context));
}

const DOCUMENT_CHECKS: DocumentCheck[] = [
  checkUniqueKeys,
  checkFrames,
  checkSizes,
  checkMarkContents,
  checkCuts,
  (staging, index, context) => coverageIssues(staging, index.cameras, context),
  checkTargets,
];

function indexStaging(staging: ShotPlanStaging): StagingIndex {
  return {
    cast: new Set(staging.cast.map((entry) => entry.castMemberId)),
    extras: new Set(staging.extras.map((entry) => entry.key)),
    props: new Set(staging.props.map((entry) => entry.propId)),
    dressing: new Set(staging.dressing.map((entry) => entry.key)),
    cameras: new Set(staging.cameras.map((entry) => entry.key)),
  };
}

function markOwners(staging: ShotPlanStaging): MarkOwner[] {
  const owner = (path: string[], kind: MarkOwner['kind'], marks: MarkOwner['marks'], extra: Partial<MarkOwner> = {}): MarkOwner =>
    ({ path, kind, marks, imageCard: false, follows: false, ...extra });
  return [
    ...staging.cast.map((entry, index) => owner(['cast', String(index)], 'figure', entry.marks)),
    ...staging.extras.map((entry, index) => owner(['extras', String(index)], 'figure', entry.marks)),
    ...staging.props.map((entry, index) => owner(['props', String(index)], 'object', entry.marks)),
    ...staging.dressing.map((entry, index) => owner(['dressing', String(index)], 'object', entry.marks, { imageCard: Boolean(entry.imageCard) })),
    ...staging.cameras.map((entry, index) => owner(['cameras', String(index)], 'camera', entry.marks, { follows: entry.placement.kind === 'follow' })),
  ];
}

function duplicateIssues(values: Array<{ value: string; path: string[] }>, what: string, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const seen = new Set<string>();
  return values.flatMap(({ value, path }) => {
    if (seen.has(value)) {
      return [stagingJsonIssue(`${what} ${value} is used more than once.`, path, context, 'CORE_STAGING_KEY_DUPLICATE')];
    }
    seen.add(value);
    return [];
  });
}

function checkUniqueKeys(staging: ShotPlanStaging, _index: StagingIndex, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const list = <T>(entries: T[], section: string, field: keyof T & string) =>
    entries.map((entry, index) => ({ value: String(entry[field]), path: [section, String(index), field] }));
  const markIds = markOwners(staging).flatMap((owner) =>
    owner.marks.map((mark, index) => ({ value: mark.id, path: [...owner.path, 'marks', String(index), 'id'] })));
  return [
    ...duplicateIssues(list(staging.cast, 'cast', 'castMemberId'), 'Cast Member', context),
    ...duplicateIssues(list(staging.extras, 'extras', 'key'), 'Extra key', context),
    ...duplicateIssues(list(staging.props, 'props', 'propId'), 'Prop', context),
    ...duplicateIssues(list(staging.dressing, 'dressing', 'key'), 'Dressing key', context),
    ...duplicateIssues(list(staging.cameras, 'cameras', 'key'), 'Camera key', context),
    ...duplicateIssues(list(staging.cuts, 'cuts', 'id'), 'Cut id', context),
    ...duplicateIssues([...markIds, ...list(staging.dialogue, 'dialogue', 'id')], 'Mark or line id', context),
  ];
}

function checkFrames(staging: ShotPlanStaging, _index: StagingIndex, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const issue = (message: string, path: string[]) => stagingJsonIssue(message, path, context, 'CORE_STAGING_FRAME_RANGE');
  const last = staging.frameCount - 1;
  const markIssues = markOwners(staging).flatMap((owner) => owner.marks.flatMap((mark, index) => {
    const path = [...owner.path, 'marks', String(index), 'frame'];
    if (mark.frame > last) {
      return [issue(`Mark ${mark.id} is at frame ${mark.frame}; the last frame is ${last}.`, path)];
    }
    const previous = owner.marks[index - 1];
    return previous && mark.frame <= previous.frame
      ? [issue(`Marks must be listed in increasing frame order; ${mark.id} does not follow ${previous.id}.`, path)]
      : [];
  }));
  const cutIssues = staging.cuts.flatMap((cut, index) => cut.frame > last
    ? [issue(`Cut ${cut.id} is at frame ${cut.frame}; the last frame is ${last}.`, ['cuts', String(index), 'frame'])]
    : []);
  const lineIssues = staging.dialogue.flatMap((line, index) => {
    const path = ['dialogue', String(index)];
    if (line.startFrame > last) {
      return [issue(`Line ${line.id} starts at frame ${line.startFrame}; the last frame is ${last}.`, [...path, 'startFrame'])];
    }
    return line.endFrame <= line.startFrame || line.endFrame > staging.frameCount
      ? [issue(`Line ${line.id} must end after it starts and no later than frame ${staging.frameCount}.`, [...path, 'endFrame'])]
      : [];
  });
  return [...markIssues, ...cutIssues, ...lineIssues];
}

function checkSizes(staging: ShotPlanStaging, _index: StagingIndex, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const issue = (message: string, path: string[]) => stagingJsonIssue(message, path, context, 'CORE_STAGING_SIZE_LIMIT');
  const markCount = markOwners(staging).reduce((total, owner) => total + owner.marks.length, 0);
  const seconds = staging.frameCount * staging.frameRate.denominator / staging.frameRate.numerator;
  return [
    ...(markCount > STAGING_LIMITS.marks ? [issue(`A staging can hold at most ${STAGING_LIMITS.marks} marks; this one has ${markCount}.`, [])] : []),
    ...(seconds > STAGING_LIMITS.seconds ? [issue(`A staging can last at most ${STAGING_LIMITS.seconds / 60} minutes.`, ['frameCount'])] : []),
  ];
}

function checkMarkContents(staging: ShotPlanStaging, _index: StagingIndex, context: StagingJsonIssueContext): DiagnosticIssue[] {
  return markOwners(staging).flatMap((owner) => {
    const issues: DiagnosticIssue[] = [];
    const first = owner.marks[0];
    if (owner.kind !== 'camera' && first && first.position === undefined) {
      issues.push(stagingJsonIssue(`The first mark (${first.id}) must set a position.`, [...owner.path, 'marks', '0', 'position'], context));
    }
    if (owner.follows && owner.marks.length > 0) {
      issues.push(stagingJsonIssue('A following camera has no camera marks; it moves with its subjects.', [...owner.path, 'marks'], context));
    }
    owner.marks.forEach((mark, index) => {
      if (mark.unroll !== undefined && !owner.imageCard) {
        issues.push(stagingJsonIssue(`Only image cards unroll; mark ${mark.id} sets unroll.`, [...owner.path, 'marks', String(index), 'unroll'], context));
      }
    });
    return issues;
  });
}

function checkCuts(staging: ShotPlanStaging, index: StagingIndex, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const issue = (message: string, path: string[]) => stagingJsonIssue(message, path, context, 'CORE_STAGING_CUTS_INVALID');
  return staging.cuts.flatMap((cut, position) => {
    const path = ['cuts', String(position)];
    const issues: DiagnosticIssue[] = [];
    if (position === 0 && cut.frame !== 0) {
      issues.push(issue('The first cut must be at frame 0.', [...path, 'frame']));
    }
    const previous = staging.cuts[position - 1];
    if (previous && cut.frame <= previous.frame) {
      issues.push(issue(`Cuts must be in increasing frame order; ${cut.id} does not follow ${previous.id}.`, [...path, 'frame']));
    }
    if (!index.cameras.has(cut.camera)) {
      issues.push(issue(`Cut ${cut.id} names an unknown camera: ${cut.camera}.`, [...path, 'camera']));
    }
    return issues;
  });
}

function checkTargets(staging: ShotPlanStaging, index: StagingIndex, context: StagingJsonIssueContext): DiagnosticIssue[] {
  const refs: Array<{ ref: StagingTargetRef; path: string[] }> = [];
  const figureMarks = [
    ...staging.cast.map((entry, at) => ({ marks: entry.marks, path: ['cast', String(at)] })),
    ...staging.extras.map((entry, at) => ({ marks: entry.marks, path: ['extras', String(at)] })),
  ];
  for (const owner of figureMarks) {
    owner.marks.forEach((mark, at) => {
      const path = [...owner.path, 'marks', String(at)];
      if (mark.turnTo) {
        refs.push({ ref: mark.turnTo, path: [...path, 'turnTo'] });
      }
      if (mark.lookAt) {
        refs.push({ ref: mark.lookAt, path: [...path, 'lookAt'] });
      }
    });
  }
  staging.cameras.forEach((camera, at) => {
    if (camera.placement.kind === 'follow') {
      camera.placement.subjects.forEach((ref, subject) => refs.push({ ref, path: ['cameras', String(at), 'placement', 'subjects', String(subject)] }));
    }
  });
  staging.dialogue.forEach((line, at) => refs.push({ ref: line.speaker, path: ['dialogue', String(at), 'speaker'] }));
  return refs.flatMap(({ ref, path }) => resolvesTarget(ref, index)
    ? []
    : [stagingJsonIssue(`${describeTarget(ref)} is not part of this staging.`, path, context, 'CORE_STAGING_REFERENCE_MISSING')]);
}

function resolvesTarget(ref: StagingTargetRef, index: StagingIndex): boolean {
  const resolver = TARGET_RESOLVERS[ref.kind] as (target: StagingTargetRef, stagingIndex: StagingIndex) => boolean;
  return resolver(ref, index);
}

function describeTarget(ref: StagingTargetRef): string {
  switch (ref.kind) {
    case 'cast': return `Cast Member ${ref.castMemberId}`;
    case 'prop': return `Prop ${ref.propId}`;
    default: return `${ref.kind[0]!.toUpperCase()}${ref.kind.slice(1)} ${ref.key}`;
  }
}
