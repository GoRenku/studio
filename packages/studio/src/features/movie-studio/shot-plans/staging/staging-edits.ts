import type {
  CastStandIn,
  ShotPlanStaging,
  StagingCamera,
  StagingCameraMark,
  StagingFigureMark,
  StagingObjectMark,
} from '@gorenku/studio-core/client';
import type { CameraPose } from './scene/staging-evaluation';

export type FigureMarkFields = Partial<Omit<StagingFigureMark, 'id' | 'frame'>>;
export type ObjectMarkFields = Partial<Omit<StagingObjectMark, 'id' | 'frame'>>;
export type CameraFields = Partial<Pick<CameraPose, 'position' | 'aim' | 'lens'>>;
export type FollowFields = Partial<Record<'heading' | 'distance' | 'height' | 'aimHeight' | 'lookAhead', number>>;

type Marked<M> = { marks: M[] };

/**
 * Sets what a figure does at the playhead. At or before its first mark this
 * changes how it starts; later it edits the mark at `frame` or adds one there.
 * `undefined` clears a field. Facing and turn-to replace each other.
 */
export function setFigureMarkFields(staging: ShotPlanStaging, figureKey: string, frame: number, fields: FigureMarkFields): ShotPlanStaging {
  return updateFigure(staging, figureKey, (owner, label) => ({
    ...owner,
    marks: upsertMark(staging, owner.marks, editFrame(owner.marks, frame), exclusiveFigureFields(fields), label),
  }));
}

/** Moves a later change into the figure's start, so it holds from the beginning. A cue note stays where it was. */
export function makeFigureMarkTheStart(staging: ShotPlanStaging, figureKey: string, markId: string): ShotPlanStaging {
  return updateFigure(staging, figureKey, (owner) => ({ ...owner, marks: moveIntoStart(owner.marks, markId, exclusiveFigureFields) }));
}

function exclusiveFigureFields(fields: FigureMarkFields): FigureMarkFields {
  if (fields.facing !== undefined) return { ...fields, turnTo: undefined };
  if (fields.turnTo !== undefined) return { ...fields, facing: undefined };
  return fields;
}

export function removeFigureMark(staging: ShotPlanStaging, figureKey: string, markId: string): ShotPlanStaging {
  return updateFigure(staging, figureKey, (owner) => ({ ...owner, marks: owner.marks.filter((mark) => mark.id !== markId) }));
}

/** Sets what a prop or dressing piece does at the playhead, with the same start rule as figures. */
export function setObjectMarkFields(staging: ShotPlanStaging, objectKey: string, frame: number, fields: ObjectMarkFields): ShotPlanStaging {
  return updateObject(staging, objectKey, (owner, label) => ({
    ...owner,
    marks: upsertMark(staging, owner.marks, editFrame(owner.marks, frame), fields, label),
  }));
}

export function makeObjectMarkTheStart(staging: ShotPlanStaging, objectKey: string, markId: string): ShotPlanStaging {
  return updateObject(staging, objectKey, (owner) => ({ ...owner, marks: moveIntoStart(owner.marks, markId) }));
}

export function removeObjectMark(staging: ShotPlanStaging, objectKey: string, markId: string): ShotPlanStaging {
  return updateObject(staging, objectKey, (owner) => ({ ...owner, marks: owner.marks.filter((mark) => mark.id !== markId) }));
}

/**
 * Changes a fixed camera. Without camera marks this moves the camera itself;
 * once it moves, the change goes to its camera mark at `frame`.
 */
export function setCameraFields(staging: ShotPlanStaging, cameraKey: string, frame: number, fields: CameraFields): ShotPlanStaging {
  return updateCamera(staging, cameraKey, (camera) => {
    if (camera.placement.kind === 'follow') {
      return fields.lens === undefined ? camera : { ...camera, lens: fields.lens };
    }
    if (camera.marks.length === 0) {
      return {
        ...camera,
        lens: fields.lens ?? camera.lens,
        placement: { ...camera.placement, position: fields.position ?? camera.placement.position, aim: fields.aim ?? camera.placement.aim },
      };
    }
    return { ...camera, marks: upsertMark(staging, camera.marks, frame, fields as Partial<Omit<StagingCameraMark, 'id' | 'frame'>>, camera.key) };
  });
}

/** Starts a camera move: holds the current view at `frame`, so later changes travel from here. */
export function startCameraMove(staging: ShotPlanStaging, cameraKey: string, frame: number, pose: CameraPose): ShotPlanStaging {
  return updateCamera(staging, cameraKey, (camera) => ({
    ...camera,
    marks: upsertMark(staging, camera.marks, frame, { position: [...pose.position], aim: [...pose.aim], lens: pose.lens }, camera.key),
  }));
}

export function removeCameraMark(staging: ShotPlanStaging, cameraKey: string, markId: string): ShotPlanStaging {
  return updateCamera(staging, cameraKey, (camera) => ({ ...camera, marks: camera.marks.filter((mark) => mark.id !== markId) }));
}

export function setFollowFields(staging: ShotPlanStaging, cameraKey: string, fields: FollowFields): ShotPlanStaging {
  return updateCamera(staging, cameraKey, (camera) => camera.placement.kind === 'follow'
    ? { ...camera, placement: { ...camera.placement, ...fields } }
    : camera);
}

/** Cuts to `cameraKey` at `frame`, replacing the camera of a cut already there. */
export function cutToCamera(staging: ShotPlanStaging, cameraKey: string, frame: number): ShotPlanStaging {
  const existing = staging.cuts.find((cut) => cut.frame === frame);
  if (existing) {
    return { ...staging, cuts: staging.cuts.map((cut) => cut === existing ? { id: cut.id, frame: cut.frame, camera: cameraKey } : cut) };
  }
  const cut = { id: uniqueId(staging, `cut-${cameraKey}-${frame}`), frame, camera: cameraKey };
  return { ...staging, cuts: [...staging.cuts, cut].sort((first, second) => first.frame - second.frame) };
}

export function removeCut(staging: ShotPlanStaging, cutId: string): ShotPlanStaging {
  return { ...staging, cuts: staging.cuts.filter((cut, index) => index === 0 || cut.id !== cutId) };
}

export function setExtraStandIn(staging: ShotPlanStaging, extraKey: string, standIn: CastStandIn): ShotPlanStaging {
  return { ...staging, extras: staging.extras.map((extra) => extra.key === extraKey ? { ...extra, standIn } : extra) };
}

export function setDescription(staging: ShotPlanStaging, description: string): ShotPlanStaging {
  return { ...staging, description };
}

function updateFigure(
  staging: ShotPlanStaging,
  figureKey: string,
  change: <T extends Marked<StagingFigureMark>>(owner: T, label: string) => T,
): ShotPlanStaging {
  const [kind, id] = splitKey(figureKey);
  if (kind === 'cast') {
    return { ...staging, cast: staging.cast.map((entry) => entry.castMemberId === id ? change(entry, 'mark') : entry) };
  }
  return { ...staging, extras: staging.extras.map((entry) => entry.key === id ? change(entry, entry.key) : entry) };
}

function updateObject(
  staging: ShotPlanStaging,
  objectKey: string,
  change: <T extends Marked<StagingObjectMark>>(owner: T, label: string) => T,
): ShotPlanStaging {
  const [kind, id] = splitKey(objectKey);
  if (kind === 'prop') {
    return { ...staging, props: staging.props.map((entry) => entry.propId === id ? change(entry, 'mark') : entry) };
  }
  return { ...staging, dressing: staging.dressing.map((entry) => entry.key === id ? change(entry, entry.key) : entry) };
}

function updateCamera(staging: ShotPlanStaging, cameraKey: string, change: (camera: StagingCamera) => StagingCamera): ShotPlanStaging {
  return { ...staging, cameras: staging.cameras.map((camera) => camera.key === cameraKey ? change(camera) : camera) };
}

/** The frame an edit at the playhead lands on: the first mark when the playhead is at or before it. */
export function editFrame(marks: ReadonlyArray<{ frame: number }>, frame: number): number {
  const first = marks[0];
  return first && frame <= first.frame ? first.frame : frame;
}

function moveIntoStart<M extends { id: string; frame: number; cue?: string }>(marks: M[], markId: string, prepareFields?: (fields: Partial<Omit<M, 'id' | 'frame'>>) => Partial<Omit<M, 'id' | 'frame'>>): M[] {
  const index = marks.findIndex((mark) => mark.id === markId);
  if (index <= 0) return marks;
  const { id, frame, cue, ...fields } = marks[index]! as M & { blendFrames?: number };
  delete (fields as { blendFrames?: number }).blendFrames;
  const changes = prepareFields ? prepareFields(fields as Partial<Omit<M, 'id' | 'frame'>>) : fields;
  const start = { ...marks[0]!, ...changes } as M;
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined) delete (start as Record<string, unknown>)[field];
  }
  const between = marks.filter((_, at) => at !== 0 && at !== index);
  const kept = cue ? [{ id, frame, cue } as M] : [];
  return [start, ...between, ...kept].sort((first, second) => first.frame - second.frame);
}

function splitKey(key: string): [string, string] {
  const at = key.indexOf(':');
  return [key.slice(0, at), key.slice(at + 1)];
}

/** Updates the mark at `frame` or inserts one in frame order; `undefined` fields are removed. */
function upsertMark<M extends { id: string; frame: number }>(
  staging: ShotPlanStaging,
  marks: M[],
  frame: number,
  fields: Partial<Omit<M, 'id' | 'frame'>>,
  idBase: string,
): M[] {
  const existing = marks.find((mark) => mark.frame === frame);
  const merge = (mark: M): M => {
    const next = { ...mark, ...fields } as Record<string, unknown>;
    for (const [field, value] of Object.entries(fields)) {
      if (value === undefined) delete next[field];
    }
    return next as M;
  };
  if (existing) {
    return marks.map((mark) => mark === existing ? merge(mark) : mark);
  }
  const created = merge({ id: uniqueId(staging, `${idBase}-${frame}`), frame } as M);
  return [...marks, created].sort((first, second) => first.frame - second.frame);
}

/** Mark, line and cut ids are unique in a staging; adds a suffix when needed. */
function uniqueId(staging: ShotPlanStaging, base: string): string {
  const used = new Set([
    ...staging.cast.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.extras.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.props.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.dressing.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.cameras.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.dialogue.map((line) => line.id),
    ...staging.cuts.map((cut) => cut.id),
  ]);
  const clean = base.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 56) || 'mark';
  let id = clean;
  for (let suffix = 2; used.has(id); suffix += 1) id = `${clean}-${suffix}`;
  return id;
}
