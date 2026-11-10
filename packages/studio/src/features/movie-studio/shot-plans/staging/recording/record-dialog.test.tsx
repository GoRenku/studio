// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShotPlanStaging } from '@gorenku/studio-core/client';
import type { StudioStagingRecording } from '@/services/shot-plan-staging/contracts';
import { fictionalResolved, fictionalStaging } from '../staging-fixtures';
import { RecordDialog, type RecordDialogProps } from './record-dialog';

const stage = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('./stage-camera-renderer', () => ({ createStageCameraRenderer: stage.create }));

function renderDialog(staging: ShotPlanStaging, overrides: Partial<RecordDialogProps> = {}) {
  const props: RecordDialogProps = {
    open: true,
    live: fictionalResolved(staging),
    revisionNumber: 4,
    status: { state: 'idle' },
    edit: vi.fn(),
    onRecord: vi.fn(),
    onCancel: vi.fn(),
    onClose: vi.fn(),
    onShowPrevis: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<RecordDialog {...props} />) };
}

const followTail = { id: 'follow-tail', camera: 'follow', startFrame: 144, endFrame: 192 };
const withFullLength = (staging: ShotPlanStaging, key: string): ShotPlanStaging =>
  ({ ...staging, cameras: staging.cameras.map((camera) => (camera.key === key ? { ...camera, fullLength: true } : camera)) });
const rows = () => within(screen.getByRole('list', { name: 'Videos to record' })).getAllByRole('listitem');

describe('RecordDialog', () => {
  beforeEach(() => {
    stage.create.mockRejectedValue(new Error('WebGL is not available.'));
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists the Edit and each extra coverage video on the staging clock', () => {
    renderDialog({ ...fictionalStaging(), coverage: [followTail] });
    expect(screen.getByText('Record revision 4')).toBeTruthy();
    expect(screen.getByText('2 videos').parentElement!.textContent).toBe('2 videos · 10.0 s · 1280×720 · 24 fps');
    expect(rows().map((row) => row.textContent)).toEqual([
      'Edit3 cuts · 2 cameras10.0 s',
      'FollowExtra coverage · 6.0–8.0 s2.0 s',
    ]);
    expect(screen.getByRole('list', { name: 'Videos to record' }).firstElementChild!.textContent).toBe('0s2s4s6s8s10s');
    expect(screen.getByRole('button', { name: 'Record 2 videos' })).toBeTruthy();
    expect(screen.queryByText(/Direction cues|Description|exact copy/)).toBeNull();
  });

  it('records one video with only the Edit', () => {
    const { props } = renderDialog(fictionalStaging());
    fireEvent.click(screen.getByRole('button', { name: 'Record 1 video' }));
    expect(props.onRecord).toHaveBeenCalledOnce();
  });

  it('lists a full-length camera once, taking in its coverage, and removes it as an edit', () => {
    const { props } = renderDialog(withFullLength({ ...fictionalStaging(), coverage: [followTail] }, 'follow'));
    expect(rows().map((row) => row.textContent)).toEqual([
      'Edit3 cuts · 2 cameras10.0 s',
      'FollowFull length · includes its extra coverage10.0 s',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove full-length video' }));
    const next = vi.mocked(props.edit).mock.calls[0]![0];
    expect(next.cameras[1]).not.toHaveProperty('fullLength');
    expect(next.coverage).toEqual([followTail]);
  });

  it('turns a camera full length from the menu and disables a camera that is already the whole edit', async () => {
    const { props } = renderDialog({ ...fictionalStaging(), cuts: [{ id: 'oner', frame: 0, camera: 'wide' }] });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Full-length video' }), { button: 0, ctrlKey: false });
    const menu = await screen.findByRole('menu');
    const [wide, follow] = within(menu).getAllByRole('menuitemcheckbox');
    expect(wide!.textContent).toBe('WideAlready the whole edit');
    expect(wide!.getAttribute('aria-disabled')).toBe('true');
    expect(follow!.textContent).toBe('Follow35 mm');
    fireEvent.click(follow!);
    expect(vi.mocked(props.edit).mock.calls[0]![0].cameras[1]).toMatchObject({ key: 'follow', fullLength: true });
  });

  it('turns every control off while recording and leaves only Cancel', () => {
    const { props } = renderDialog(withFullLength(fictionalStaging(), 'follow'), { status: { state: 'recording', frame: 1240, frameCount: 2118 } });
    expect(screen.getByText('Recording 2 videos · frame 1,240 of 2,118')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Full-length video' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Remove full-length video' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onCancel).toHaveBeenCalledOnce();
  });

  it('keeps the list as the record of a saved revision', () => {
    const report = { revision: { number: 4 } } as StudioStagingRecording;
    const { props } = renderDialog({ ...fictionalStaging(), coverage: [followTail] }, { status: { state: 'done', report } });
    expect(screen.getByText('Revision 4 saved')).toBeTruthy();
    expect(rows()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Full-length video' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show in Previs' }));
    expect(props.onShowPrevis).toHaveBeenCalledOnce();
  });

  it('shows the error and lets the director record again', () => {
    renderDialog(fictionalStaging(), { status: { state: 'failed', code: 'STUDIO_STAGING_UNSAVED', message: 'The latest changes could not be saved.' } });
    expect(screen.getByRole('alert').textContent).toBe('The latest changes could not be saved.');
    expect(screen.getByRole('button', { name: 'Record 1 video' })).toBeTruthy();
  });

  it('pictures each cut and camera once the stage renders, and keeps placeholders when it cannot', async () => {
    const { unmount } = renderDialog(fictionalStaging());
    await waitFor(() => expect(stage.create).toHaveBeenCalledOnce());
    expect(document.querySelectorAll('[data-still="ready"]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-still="pending"]').length).toBeGreaterThan(0);
    unmount();

    const renderer = { canvas: { toDataURL: () => 'data:image/jpeg;base64,AA' }, render: vi.fn(), dispose: vi.fn() };
    stage.create.mockResolvedValue(renderer);
    renderDialog(fictionalStaging());
    await waitFor(() => expect(document.querySelectorAll('[data-still="pending"]')).toHaveLength(0));
    expect(renderer.render.mock.calls).toEqual([[12, 'wide'], [72, 'follow'], [180, 'wide'], [12, 'wide'], [72, 'follow']]);
    expect(renderer.dispose).toHaveBeenCalledOnce();
  });
});
