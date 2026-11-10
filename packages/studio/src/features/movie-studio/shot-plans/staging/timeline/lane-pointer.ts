/** Positions on a lane, from frames to CSS and from the pointer to frames. */
export interface LaneScale {
  frameCount: number;
  at(frame: number): string;
  span(from: number, to: number): string;
}

export function laneScale(frameCount: number): LaneScale {
  const end = Math.max(1, frameCount);
  return {
    frameCount,
    at: (frame) => `${(Math.min(frame, end) / end) * 100}%`,
    span: (from, to) => `${((Math.min(to, end) - from) / end) * 100}%`,
  };
}

/** The frame under the pointer on a lane element. */
export function frameAtPointer(lane: HTMLElement, clientX: number, frameCount: number): number {
  const rect = lane.getBoundingClientRect();
  const fraction = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0;
  return Math.min(Math.max(0, frameCount - 1), Math.round(fraction * frameCount));
}

const DRAG_THRESHOLD_PX = 3;

/**
 * Whether a press is a plain left press. Any other button belongs to the
 * context menu, so it stops here instead of starting a drag or a scrub.
 */
export function isPrimaryPress(event: React.PointerEvent<HTMLElement>): boolean {
  if (event.button === 0) return true;
  event.stopPropagation();
  return false;
}

/**
 * Follows one pointer press on a lane. `onDrag` runs once the pointer has
 * moved a few pixels; `onClick` runs on release when it never did. It listens
 * on the window, so a drag survives the pressed element being redrawn, as
 * when dragging a stretch's start edge moves the stretch.
 */
export function followLanePointer(
  event: React.PointerEvent<HTMLElement>,
  lane: HTMLElement,
  frameCount: number,
  handlers: { onDrag?(frame: number, startFrame: number): void; onClick?(frame: number): void; onEnd?(): void },
): void {
  event.stopPropagation();
  const view = event.currentTarget.ownerDocument.defaultView!;
  const { pointerId } = event;
  const startX = event.clientX;
  const startFrame = frameAtPointer(lane, startX, frameCount);
  let dragging = false;
  event.currentTarget.setPointerCapture?.(pointerId);
  const move = (moveEvent: PointerEvent) => {
    if (moveEvent.pointerId !== pointerId) return;
    if (!dragging && Math.abs(moveEvent.clientX - startX) < DRAG_THRESHOLD_PX) return;
    dragging = true;
    handlers.onDrag?.(frameAtPointer(lane, moveEvent.clientX, frameCount), startFrame);
  };
  const up = (upEvent: PointerEvent) => {
    if (upEvent.pointerId !== pointerId) return;
    view.removeEventListener('pointermove', move);
    view.removeEventListener('pointerup', up);
    view.removeEventListener('pointercancel', up);
    if (!dragging) handlers.onClick?.(frameAtPointer(lane, upEvent.clientX, frameCount));
    handlers.onEnd?.();
  };
  view.addEventListener('pointermove', move);
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', up);
}
