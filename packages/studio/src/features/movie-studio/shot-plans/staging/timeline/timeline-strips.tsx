import type { StagingCameraRun, StagingDialogueLine } from '@gorenku/studio-core/client';
import { figureKey } from '../scene/staging-entities';
import type { LaneScale } from './lane-pointer';

/** Folded Cameras: where any camera films extra coverage. */
export function CameraStrip({ runs, scale }: { runs: StagingCameraRun[]; scale: LaneScale }) {
  return runs.flatMap((run) => run.extra.map((part) => (
    <span key={`${run.camera}-${part.startFrame}`} className='absolute top-1/2 h-2 -translate-y-1/2 rounded-sm border border-dashed border-sky-500 bg-sky-500/10'
      style={{ left: scale.at(part.startFrame), width: scale.span(part.startFrame, part.endFrame) }} />
  )));
}

/** Folded Dialogue: every line in its speaker's colour. */
export function DialogueStrip({ lines, colors, scale }: { lines: StagingDialogueLine[]; colors: ReadonlyMap<string, string>; scale: LaneScale }) {
  return lines.map((line) => (
    <span key={line.id} className='absolute top-1/2 h-2 -translate-y-1/2 rounded-sm'
      style={{ left: scale.at(line.startFrame), width: `calc(${scale.span(line.startFrame, line.endFrame)} - 1px)`, backgroundColor: colors.get(figureKey(line.speaker)) ?? '#999999' }} />
  ));
}

/** Folded Cast and dressing: every mark as a small diamond in its owner's colour. */
export function MarkStrip({ owners, scale }: { owners: Array<{ key: string; color?: string; marks: ReadonlyArray<{ id: string; frame: number; cue?: string }> }>; scale: LaneScale }) {
  return owners.flatMap((owner) => owner.marks.map((mark) => (
    <span key={`${owner.key}-${mark.id}`} className='absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-foreground/60'
      style={{ left: scale.at(mark.frame), backgroundColor: owner.color ?? 'transparent', borderColor: owner.color }} />
  )));
}
