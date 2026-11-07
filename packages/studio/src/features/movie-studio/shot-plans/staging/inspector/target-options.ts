import type { StagingFigureMark, StagingTargetRef } from '@gorenku/studio-core/client';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { stageFigures, targetKey } from '../scene/staging-entities';

export interface TargetOption {
  value: string;
  label: string;
  ref: StagingTargetRef;
}

/** Everything a figure can look at or turn to, other than itself. */
export function targetOptions(live: StudioResolvedStaging, exceptKey: string): TargetOption[] {
  const propNames = new Map(live.propStandIns.map((entry) => [entry.propId, entry.name]));
  const options: TargetOption[] = [
    ...stageFigures(live).map((figure) => ({ value: figure.key, label: figure.label, ref: figure.ref as StagingTargetRef })),
    ...live.staging.props.map((prop) => ({ value: `prop:${prop.propId}`, label: propNames.get(prop.propId) ?? prop.propId, ref: { kind: 'prop', propId: prop.propId } as StagingTargetRef })),
    ...live.staging.dressing.map((entry) => ({ value: `dressing:${entry.key}`, label: entry.label, ref: { kind: 'dressing', key: entry.key } as StagingTargetRef })),
    ...live.staging.cameras.map((camera) => ({ value: `camera:${camera.key}`, label: `${camera.label} (camera)`, ref: { kind: 'camera', key: camera.key } as StagingTargetRef })),
  ];
  return options.filter((option) => option.value !== exceptKey);
}

/** The latest mark at or before `frame` that sets `field`. */
export function latestMark(marks: StagingFigureMark[], frame: number, has: (mark: StagingFigureMark) => boolean): StagingFigureMark | undefined {
  let found: StagingFigureMark | undefined;
  for (const mark of marks) {
    if (mark.frame > frame) break;
    if (has(mark)) found = mark;
  }
  return found;
}

export function targetLabel(live: StudioResolvedStaging, ref: StagingTargetRef): string {
  const key = targetKey(ref);
  return targetOptions(live, '').find((option) => option.value === key)?.label ?? key;
}
