import type { PrevisCue, PrevisPlayback, PrevisSubject } from '../../client/shot-plan-previs.js';
import type { ResolvedStaging, StagingFigureRef } from '../../client/shot-plan-staging/types.js';
import { validatePrevisPlayback } from '../shot-plan-previs/timeline.js';

/**
 * Derives the Previs direction timeline from a staging: cuts become shot
 * segments, mark notes become action and camera cues, lines become dialogue
 * cues. Text is copied as written.
 */
export function deriveStagingPlayback(resolved: ResolvedStaging): PrevisPlayback {
  const { staging } = resolved;
  const subjects = stagingSubjects(resolved);
  const subjectKey = (ref: StagingFigureRef) => subjects.get(figureRefKey(ref))!.key;
  const cameraLabels = new Map(staging.cameras.map((camera) => [camera.key, camera.label]));
  const figures = [
    ...staging.cast.map((entry) => ({ ref: { kind: 'cast', castMemberId: entry.castMemberId } as const, marks: entry.marks })),
    ...staging.extras.map((entry) => ({ ref: { kind: 'extra', key: entry.key } as const, marks: entry.marks })),
  ];
  const cues: PrevisCue[] = [
    ...figures.flatMap(({ ref, marks }) => marks.flatMap((mark): PrevisCue[] => mark.cue
      ? [{ id: mark.id, kind: 'action', startFrame: mark.frame, subject: subjectKey(ref), text: mark.cue }]
      : [])),
    ...[...staging.props, ...staging.dressing].flatMap((entry) => entry.marks.flatMap((mark): PrevisCue[] => mark.cue
      ? [{ id: mark.id, kind: 'action', startFrame: mark.frame, text: mark.cue }]
      : [])),
    ...staging.cameras.flatMap((camera) => camera.marks.flatMap((mark): PrevisCue[] => mark.cue
      ? [{ id: mark.id, kind: 'camera', startFrame: mark.frame, text: mark.cue }]
      : [])),
    ...staging.dialogue.map((line): PrevisCue => ({
      id: line.id,
      kind: 'dialogue',
      startFrame: line.startFrame,
      endFrame: line.endFrame,
      speaker: subjectKey(line.speaker),
      text: line.text,
      ...(line.audio ? { audio: { ...line.audio } } : {}),
    })),
  ].sort((first, second) => first.startFrame - second.startFrame);
  return validatePrevisPlayback({
    frameRate: staging.frameRate,
    frameCount: staging.frameCount,
    segments: staging.cuts.map((cut) => ({ id: cut.id, startFrame: cut.frame, label: cut.label ?? cameraLabels.get(cut.camera)! })),
    subjects: [...subjects.values()],
    cues,
  }).playback;
}

function figureRefKey(ref: StagingFigureRef): string {
  return ref.kind === 'cast' ? `cast:${ref.castMemberId}` : `extra:${ref.key}`;
}

/** Readable, unique subject keys derived from names, in staging order. */
function stagingSubjects(resolved: ResolvedStaging): Map<string, PrevisSubject> {
  const used = new Set<string>();
  const unique = (base: string) => {
    let key = base;
    for (let suffix = 2; used.has(key); suffix += 1) {
      key = `${base}-${suffix}`;
    }
    used.add(key);
    return key;
  };
  const subjects = new Map<string, PrevisSubject>();
  for (const entry of resolved.castStandIns) {
    subjects.set(`cast:${entry.castMemberId}`, { key: unique(slug(entry.name)), label: entry.name, color: entry.standIn.color });
  }
  for (const extra of resolved.staging.extras) {
    subjects.set(`extra:${extra.key}`, { key: unique(extra.key), label: extra.label, color: extra.standIn.color });
  }
  return subjects;
}

function slug(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'figure';
}
