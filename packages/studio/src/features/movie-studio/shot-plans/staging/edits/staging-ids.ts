import type { ShotPlanStaging } from '@gorenku/studio-core/client';

/** Mark, line, cut and coverage ids are unique in a staging; adds a suffix when needed. */
export function uniqueId(staging: ShotPlanStaging, base: string): string {
  const used = new Set([
    ...staging.cast.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.extras.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.props.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.dressing.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.cameras.flatMap((entry) => entry.marks.map((mark) => mark.id)),
    ...staging.dialogue.map((line) => line.id),
    ...staging.cuts.map((cut) => cut.id),
    ...(staging.coverage ?? []).map((entry) => entry.id),
  ]);
  const clean = base.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 56) || 'mark';
  return withSuffix(clean, used);
}

/** A lowercase camera key no camera of this staging uses yet. */
export function uniqueCameraKey(staging: ShotPlanStaging, base: string): string {
  const clean = base.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z0-9]+/, '').replace(/-+$/, '').slice(0, 56) || 'camera';
  return withSuffix(clean, new Set(staging.cameras.map((camera) => camera.key)));
}

function withSuffix(base: string, used: ReadonlySet<string>): string {
  let id = base;
  for (let suffix = 2; used.has(id); suffix += 1) id = `${base}-${suffix}`;
  return id;
}
