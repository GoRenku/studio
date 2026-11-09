import type { PrevisFrameRate } from './shot-plan-previs.js';

/** One video of a previs revision: the edit (filmed through the cuts), or a coverage video of one camera. */
export type PrevisVideoIdentity =
  | { kind: 'edit' }
  | { kind: 'coverage'; cameraLabel: string; startFrame: number; endFrame: number; frameRate: PrevisFrameRate };

/** Seconds at a frame, with one decimal, as previs video names show them. */
export function formatPrevisSeconds(frame: number, frameRate: PrevisFrameRate): string {
  return (frame * frameRate.denominator / frameRate.numerator).toFixed(1);
}

/** "24.0–30.0 s" */
export function formatPrevisVideoTimes(startFrame: number, endFrame: number, frameRate: PrevisFrameRate): string {
  return `${formatPrevisSeconds(startFrame, frameRate)}–${formatPrevisSeconds(endFrame, frameRate)} s`;
}

/** "Edit" or "Loukas close 24.0–30.0 s" */
export function formatPrevisVideoLabel(video: PrevisVideoIdentity): string {
  return video.kind === 'edit'
    ? 'Edit'
    : `${video.cameraLabel} ${formatPrevisVideoTimes(video.startFrame, video.endFrame, video.frameRate)}`;
}

/**
 * The name the director and the agent both use for a previs video:
 * "Revision 2 · Edit" or "Revision 2 · Loukas close 24.0–30.0 s".
 */
export function formatPrevisVideoName(input: { revisionNumber: number; video: PrevisVideoIdentity }): string {
  return `Revision ${input.revisionNumber} · ${formatPrevisVideoLabel(input.video)}`;
}
