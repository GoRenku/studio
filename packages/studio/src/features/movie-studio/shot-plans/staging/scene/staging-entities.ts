import type {
  CastStandIn,
  ResolvedStaging,
  StagingFigureMark,
  StagingFigureRef,
  StagingObjectMark,
  StagingTargetRef,
} from '@gorenku/studio-core/client';

/** A Cast Member or extra as the stage shows it. */
export interface StageFigure {
  key: string;
  ref: StagingFigureRef;
  label: string;
  standIn: CastStandIn;
  marks: StagingFigureMark[];
  shared: boolean;
}

/** A Prop or dressing piece as the stage shows it. */
export interface StageObject {
  key: string;
  kind: 'prop' | 'dressing';
  label: string;
  marks: StagingObjectMark[];
}

export function figureKey(ref: StagingFigureRef): string {
  return ref.kind === 'cast' ? `cast:${ref.castMemberId}` : `extra:${ref.key}`;
}

export function targetKey(ref: StagingTargetRef): string {
  switch (ref.kind) {
    case 'cast':
    case 'extra':
      return figureKey(ref);
    case 'prop':
      return `prop:${ref.propId}`;
    case 'dressing':
      return `dressing:${ref.key}`;
    case 'camera':
      return `camera:${ref.key}`;
  }
}

export function stageFigures(resolved: Pick<ResolvedStaging, 'staging' | 'castStandIns'>): StageFigure[] {
  const castNames = new Map(resolved.castStandIns.map((entry) => [entry.castMemberId, entry]));
  return [
    ...resolved.staging.cast.map((entry): StageFigure => {
      const shared = castNames.get(entry.castMemberId)!;
      return {
        key: `cast:${entry.castMemberId}`,
        ref: { kind: 'cast', castMemberId: entry.castMemberId },
        label: shared.name,
        standIn: shared.standIn,
        marks: entry.marks,
        shared: true,
      };
    }),
    ...resolved.staging.extras.map((extra): StageFigure => ({
      key: `extra:${extra.key}`,
      ref: { kind: 'extra', key: extra.key },
      label: extra.label,
      standIn: extra.standIn,
      marks: extra.marks,
      shared: false,
    })),
  ];
}

export function stageObjects(resolved: Pick<ResolvedStaging, 'staging' | 'propStandIns'>): StageObject[] {
  const propNames = new Map(resolved.propStandIns.map((entry) => [entry.propId, entry.name]));
  return [
    ...resolved.staging.props.map((entry): StageObject => ({
      key: `prop:${entry.propId}`, kind: 'prop', label: propNames.get(entry.propId)!, marks: entry.marks,
    })),
    ...resolved.staging.dressing.map((entry): StageObject => ({
      key: `dressing:${entry.key}`, kind: 'dressing', label: entry.label, marks: entry.marks,
    })),
  ];
}

export function framesToSeconds(frames: number, rate: { numerator: number; denominator: number }): number {
  return frames * rate.denominator / rate.numerator;
}

export function secondsToFrames(seconds: number, rate: { numerator: number; denominator: number }): number {
  return Math.round(seconds * rate.numerator / rate.denominator);
}

/** Default blend for pose, turn and look changes: 0.6 seconds. */
export function defaultBlendFrames(rate: { numerator: number; denominator: number }): number {
  return secondsToFrames(0.6, rate);
}
