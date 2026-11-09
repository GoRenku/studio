import type { ShotPlanStaging } from '@gorenku/studio-core/client';
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from '@/ui/context-menu';
import { cameraMoveAt, makeCameraStill, removeCameraMove, startCameraMove } from '../edits/camera-move-edits';
import { addCoverageFrom, coverageAt, filmsAt, removeCoverage } from '../edits/coverage-edits';
import { cutToCamera } from '../edits/cut-edits';

export interface CameraRowMenuProps {
  staging: ShotPlanStaging;
  cameraKey: string;
  /** The frame that was right-clicked; every action happens there. */
  frame: number;
  edit(next: ShotPlanStaging): void;
  onSelectCoverage(coverageId: string): void;
}

/**
 * What can happen on a camera's row at the right-clicked moment: removing the
 * move or the coverage under the click, adding coverage, cutting to the
 * camera, or starting a move.
 */
export function CameraRowMenu({ staging, cameraKey, frame, edit, onSelectCoverage }: CameraRowMenuProps) {
  const camera = staging.cameras.find((entry) => entry.key === cameraKey)!;
  const fixed = camera.placement.kind === 'fixed';
  const move = cameraMoveAt(camera, frame);
  const marked = fixed && camera.marks.length > 0;
  const coverage = coverageAt(staging, cameraKey, frame);
  const addCoverage = () => {
    const next = addCoverageFrom(staging, cameraKey, frame);
    edit(next);
    const added = coverageAt(next, cameraKey, frame);
    if (added) onSelectCoverage(added.id);
  };
  return (
    // The menu is portalled, but React still bubbles its events to the lanes; keep presses from scrubbing.
    <ContextMenuContent className='min-w-48' onPointerDown={(event) => event.stopPropagation()}>
      {move ? <ContextMenuItem onSelect={() => edit(removeCameraMove(staging, cameraKey, move))}>Remove this move</ContextMenuItem> : null}
      {marked ? <ContextMenuItem onSelect={() => edit(makeCameraStill(staging, cameraKey, frame))}>Make the camera still</ContextMenuItem> : null}
      {marked ? <ContextMenuSeparator /> : null}
      {coverage ? <ContextMenuItem onSelect={() => edit(removeCoverage(staging, coverage.id))}>Remove coverage</ContextMenuItem> : null}
      {!coverage && !filmsAt(staging, cameraKey, frame) ? <ContextMenuItem onSelect={addCoverage}>Add coverage here</ContextMenuItem> : null}
      <ContextMenuItem disabled={staging.cuts.some((cut) => cut.frame === frame && cut.camera === cameraKey)} onSelect={() => edit(cutToCamera(staging, cameraKey, frame))}>
        Cut to this camera here
      </ContextMenuItem>
      {fixed && !move ? (
        <ContextMenuItem disabled={camera.marks.some((mark) => mark.frame === frame)} onSelect={() => edit(startCameraMove(staging, cameraKey, frame))}>
          Start a camera move here
        </ContextMenuItem>
      ) : null}
    </ContextMenuContent>
  );
}
