// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShotPlanStaging } from '@gorenku/studio-core/client';
import { fictionalResolved, fictionalStaging } from '../staging-fixtures';
import { createStagingEvaluator } from '../scene/staging-evaluation';
import { StagingTimeline, type StagingTimelineProps } from './staging-timeline';

function renderTimeline(staging: ShotPlanStaging = fictionalStaging(), overrides: Partial<StagingTimelineProps> = {}) {
  const live = fictionalResolved(staging);
  const props: StagingTimelineProps = {
    live,
    state: createStagingEvaluator(live).evaluate(0),
    transport: { frame: 0, playing: false, play: vi.fn(), pause: vi.fn(), toggle: vi.fn(), seek: vi.fn(), step: vi.fn() },
    selection: null,
    onSelect: vi.fn(),
    edit: vi.fn(),
    checkpoint: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<StagingTimeline {...props} />) };
}

describe('StagingTimeline', () => {
  beforeEach(() => {
    window.localStorage.clear();
    // One pixel per frame across the 240-frame lanes.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 240, top: 0, height: 28, right: 240, bottom: 28, x: 0, y: 0, toJSON: () => ({}) });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('folds a group to a strip and remembers it in this browser', () => {
    renderTimeline({ ...fictionalStaging(), coverage: [{ id: 'follow-tail', camera: 'follow', startFrame: 150, endFrame: 200 }] });
    // The Follow cut block stays; the Follow camera row folds away.
    expect(screen.getAllByText('Follow')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Cameras' }));
    expect(screen.getAllByText('Follow')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Cameras' }).getAttribute('aria-expanded')).toBe('false');
    expect(JSON.parse(window.localStorage.getItem('renku-studio.staging-timeline.groups')!)).toMatchObject({ cameras: false, dialogue: true, cast: true });
    cleanup();
    renderTimeline();
    expect(screen.getAllByText('Follow')).toHaveLength(1);
  });

  it('selects a cut on click and opens its menu only on Option-click', async () => {
    const { props } = renderTimeline();
    const block = screen.getAllByRole('button').find((button) => button.getAttribute('title') === 'Wide' && button.style.left !== '0%')!;
    fireEvent.pointerDown(block, { clientX: 140, pointerId: 1, button: 0 });
    fireEvent.pointerUp(block, { clientX: 140, pointerId: 1 });
    expect(props.transport.seek).toHaveBeenCalledWith(140);
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'edit', key: 'edit' });
    expect(screen.queryByRole('menu')).toBeNull();
    vi.mocked(props.transport.seek).mockClear();
    fireEvent.pointerDown(block, { clientX: 150, pointerId: 1, button: 0, altKey: true });
    fireEvent.pointerUp(block, { clientX: 150, pointerId: 1 });
    expect(props.transport.seek).toHaveBeenCalledWith(150);
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'edit', key: 'edit' });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText(/Cut here at/)).toBeTruthy();
    const follow = within(menu).getByRole('menuitem', { name: 'Follow' });
    fireEvent.pointerDown(follow, { clientX: 20, pointerId: 2, button: 0 });
    fireEvent.click(follow);
    expect(props.transport.seek).toHaveBeenCalledTimes(1);
    const edited = vi.mocked(props.edit).mock.calls[0]![0];
    expect(edited.cuts.map((cut) => [cut.frame, cut.camera])).toEqual([[0, 'wide'], [24, 'follow'], [120, 'wide'], [150, 'follow']]);
  });

  it('opens the cut menu on right-click without scrubbing', async () => {
    const { props } = renderTimeline();
    const block = screen.getAllByRole('button').find((button) => button.getAttribute('title') === 'Wide' && button.style.left !== '0%')!;
    fireEvent.pointerDown(block, { clientX: 150, pointerId: 1, button: 2 });
    fireEvent.contextMenu(block, { clientX: 150 });
    expect(await screen.findByRole('menu')).toBeTruthy();
    expect(props.transport.seek).toHaveBeenCalledTimes(1);
    expect(props.transport.seek).toHaveBeenCalledWith(150);
  });

  it('scrubs on a plain drag along a camera row and draws coverage only with Option', () => {
    const { props, container } = renderTimeline();
    // The last camera row is Follow's: the lane around its run handles.
    const handles = container.querySelectorAll('[aria-label="Film from earlier or later"]');
    const follow = handles[handles.length - 1]!.closest('.absolute.inset-0') as HTMLElement;
    fireEvent.pointerDown(follow, { clientX: 150, pointerId: 1, button: 0 });
    fireEvent.pointerMove(follow, { clientX: 200, pointerId: 1 });
    fireEvent.pointerUp(follow, { clientX: 200, pointerId: 1 });
    expect(props.transport.seek).toHaveBeenCalledWith(150);
    expect(props.transport.seek).toHaveBeenCalledWith(200);
    expect(props.edit).not.toHaveBeenCalled();
    fireEvent.pointerDown(follow, { clientX: 150, pointerId: 1, button: 0, altKey: true });
    fireEvent.pointerMove(follow, { clientX: 200, pointerId: 1 });
    fireEvent.pointerUp(follow, { clientX: 200, pointerId: 1 });
    expect(props.checkpoint).toHaveBeenCalledTimes(1);
    expect(vi.mocked(props.edit).mock.calls.at(-1)![0].coverage).toHaveLength(1);
  });

  it('adds coverage, cuts or starts a move from a camera row menu at the right-clicked moment', async () => {
    const { props, container } = renderTimeline();
    const [wide, follow] = container.querySelectorAll('[data-slot="context-menu-trigger"]');
    fireEvent.pointerDown(follow!, { clientX: 150, pointerId: 1, button: 2 });
    fireEvent.contextMenu(follow!, { clientX: 150 });
    let menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Add coverage here', 'Cut to this camera here']);
    expect(props.transport.seek).toHaveBeenCalledTimes(1);
    expect(props.transport.seek).toHaveBeenCalledWith(150);
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'camera', key: 'follow' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Add coverage here' }));
    expect(vi.mocked(props.edit).mock.calls.at(-1)![0].coverage).toEqual([{ id: 'coverage-follow-150', camera: 'follow', startFrame: 150, endFrame: 240 }]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.contextMenu(wide!, { clientX: 60 });
    menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Make the camera still', 'Add coverage here', 'Cut to this camera here', 'Start a camera move here',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Start a camera move here' }));
    expect(vi.mocked(props.edit).mock.calls.at(-1)![0].cameras[0]!.marks.map((mark) => mark.frame)).toEqual([60, 120, 168]);
  });

  it('removes the move under a right-click and draws each move on its row', async () => {
    const { props, container } = renderTimeline();
    const wide = container.querySelector('[data-slot="context-menu-trigger"]')!;
    expect(wide.querySelectorAll('span.bg-primary')).toHaveLength(1);
    fireEvent.contextMenu(wide, { clientX: 140 });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Remove this move', 'Make the camera still', 'Cut to this camera here']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Remove this move' }));
    expect(vi.mocked(props.edit).mock.calls.at(-1)![0].cameras[0]!.marks).toEqual([]);
  });

  it('selects a camera from its row name', () => {
    const { props } = renderTimeline();
    fireEvent.click(screen.getAllByRole('button', { name: 'Follow' }).find((button) => !button.getAttribute('title'))!);
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'camera', key: 'follow' });
  });

  it('keeps the Edit row when Cameras folds and selects the edit from its name', () => {
    const { props } = renderTimeline();
    fireEvent.click(screen.getByRole('button', { name: 'Cameras' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'edit', key: 'edit' });
  });

  it('deletes the cut under the playhead with the Delete key while the edit is selected', () => {
    const live = fictionalResolved();
    const { props } = renderTimeline(live.staging, {
      selection: { kind: 'edit', key: 'edit' },
      state: createStagingEvaluator(live).evaluate(150),
    });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit' }), { key: 'Delete' });
    expect(vi.mocked(props.edit).mock.calls.at(-1)![0].cuts.map((cut) => cut.id)).toEqual(['open', 'walk']);
  });

  it('deletes the chosen stretch of extra coverage with the Delete key while its camera is selected', () => {
    const covered = { ...fictionalStaging(), coverage: [{ id: 'follow-tail', camera: 'follow', startFrame: 150, endFrame: 200 }] };
    const { props } = renderTimeline(covered, { selection: { kind: 'camera', key: 'follow' } });
    const extra = screen.getByRole('button', { name: /Extra coverage/ });
    fireEvent.pointerDown(extra, { clientX: 160, pointerId: 1, button: 0 });
    fireEvent.pointerUp(extra, { clientX: 160, pointerId: 1 });
    expect(props.onSelect).toHaveBeenCalledWith({ kind: 'camera', key: 'follow' });
    fireEvent.keyDown(extra, { key: 'Delete' });
    expect(vi.mocked(props.edit).mock.calls.at(-1)![0].coverage).toBeUndefined();
  });

  it('slides a stretch that stands alone when dragged', () => {
    const covered = { ...fictionalStaging(), coverage: [{ id: 'follow-tail', camera: 'follow', startFrame: 150, endFrame: 200 }] };
    const { props } = renderTimeline(covered);
    const extra = screen.getByRole('button', { name: /Extra coverage/ });
    fireEvent.pointerDown(extra, { clientX: 160, pointerId: 1, button: 0 });
    fireEvent.pointerMove(window, { clientX: 180, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 180, pointerId: 1 });
    expect(props.checkpoint).toHaveBeenCalledTimes(1);
    expect(vi.mocked(props.edit).mock.calls.at(-1)![0].coverage).toEqual([{ id: 'follow-tail', camera: 'follow', startFrame: 170, endFrame: 220 }]);
    expect(props.transport.seek).not.toHaveBeenCalled();
  });

  it('keeps dragging a start edge while the stretch is redrawn', () => {
    const covered = { ...fictionalStaging(), coverage: [{ id: 'follow-tail', camera: 'follow', startFrame: 150, endFrame: 200 }] };
    const { props } = renderTimeline(covered);
    const start = screen.getAllByRole('separator', { name: 'Film from earlier or later' }).at(-1)!;
    fireEvent.pointerDown(start, { clientX: 150, pointerId: 1, button: 0 });
    fireEvent.pointerMove(window, { clientX: 140, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 170, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 170, pointerId: 1 });
    expect(vi.mocked(props.edit).mock.calls.at(-1)![0].coverage).toEqual([{ id: 'follow-tail', camera: 'follow', startFrame: 170, endFrame: 200 }]);
  });

  it('lets a chosen stretch go once another camera is selected', () => {
    const covered = { ...fictionalStaging(), coverage: [{ id: 'follow-tail', camera: 'follow', startFrame: 150, endFrame: 200 }] };
    const { props, rerender } = renderTimeline(covered, { selection: { kind: 'camera', key: 'follow' } });
    const extra = screen.getByRole('button', { name: /Extra coverage/ });
    fireEvent.pointerDown(extra, { clientX: 160, pointerId: 1, button: 0 });
    fireEvent.pointerUp(extra, { clientX: 160, pointerId: 1 });
    rerender(<StagingTimeline {...props} selection={{ kind: 'camera', key: 'wide' }} />);
    fireEvent.keyDown(screen.getByRole('button', { name: /Extra coverage/ }), { key: 'Delete' });
    expect(props.edit).not.toHaveBeenCalled();
  });
});
