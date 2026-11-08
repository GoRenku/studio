// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShotPlanStaging } from '@gorenku/studio-core/client';
import { readStudioShotPlanStaging, writeStudioShotPlanStaging } from '@/services/shot-plan-staging/api';
import type { StudioShotPlanStaging } from '@/services/shot-plan-staging/contracts';
import { fictionalResolved, fictionalStaging } from './staging-fixtures';
import { useStaging } from './use-staging';

vi.mock('@/services/shot-plan-staging/api', () => ({
  readStudioShotPlanStaging: vi.fn(),
  writeStudioShotPlanStaging: vi.fn(),
  writeStudioCastStandIn: vi.fn(),
  writeStudioLocationSetLayout: vi.fn(),
}));

function report(staging = fictionalStaging(), version = 1): StudioShotPlanStaging {
  const resolved = fictionalResolved(staging);
  return {
    project: { id: 'project', projectName: 'Ferry' },
    shotPlanId: 'plan', sceneId: 'scene', title: 'Crossing',
    staging: { ...resolved, version, assetFiles: [] },
    resolvedHash: String(version), nextRevisionNumber: 1, resourceKeys: ['staging'],
  };
}

describe('staging saves and history', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(readStudioShotPlanStaging).mockResolvedValue(report());
    vi.mocked(writeStudioShotPlanStaging).mockImplementation(async ({ staging, expectedVersion }) => report(staging, expectedVersion! + 1));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  async function load() {
    const hook = renderHook(() => useStaging('Ferry', 'plan'));
    await act(async () => { await Promise.resolve(); });
    return hook;
  }

  it('saves an edit when leaving before the debounce expires', async () => {
    const { result, unmount } = await load();
    const edited = { ...result.current.live!.staging, description: 'He points across the river.' };
    act(() => result.current.edit(edited));
    expect(writeStudioShotPlanStaging).not.toHaveBeenCalled();
    unmount();
    await act(async () => { await Promise.resolve(); });
    expect(writeStudioShotPlanStaging).toHaveBeenCalledExactlyOnceWith({ projectName: 'Ferry', shotPlanId: 'plan', expectedVersion: 1, staging: edited });
  });

  it.each([false, true])('uses each successful version for edits queued behind a slow save (leave Staging: %s)', async (leave) => {
    const pending: Array<{ staging: ShotPlanStaging; resolve(saved: StudioShotPlanStaging): void }> = [];
    vi.mocked(writeStudioShotPlanStaging).mockImplementation(({ staging }) => new Promise((resolve) => { pending.push({ staging, resolve }); }));
    const { result, unmount } = await load();
    act(() => result.current.edit({ ...result.current.live!.staging, description: 'First edit' }));
    await act(async () => { vi.advanceTimersByTime(600); });
    act(() => result.current.edit({ ...result.current.live!.staging, description: 'Newer edit' }));
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(pending).toHaveLength(1);
    if (leave) unmount();
    await act(async () => { pending[0]!.resolve(report(pending[0]!.staging, 2)); });
    expect(writeStudioShotPlanStaging).toHaveBeenNthCalledWith(2, expect.objectContaining({ expectedVersion: 2, staging: expect.objectContaining({ description: 'Newer edit' }) }));
    await act(async () => { pending[1]!.resolve(report(pending[1]!.staging, 3)); });
    if (!leave) {
      expect(result.current.live).toMatchObject({ version: 3, staging: { description: 'Newer edit' } });
      expect(result.current.saveState).toBe('saved');
    }
  });

  it('clears both history stacks when an external staging is adopted', async () => {
    const { result } = await load();
    act(() => result.current.edit({ ...result.current.live!.staging, description: 'First edit' }));
    act(() => result.current.edit({ ...result.current.live!.staging, description: 'Second edit' }));
    act(() => result.current.undo());
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(true);
    const external = report({ ...fictionalStaging(), frameCount: 300 }, 2);
    vi.mocked(readStudioShotPlanStaging).mockResolvedValue(external);
    await act(async () => { result.current.reload(); });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    act(() => { result.current.undo(); result.current.redo(); });
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(result.current.live!.staging.frameCount).toBe(300);
    expect(writeStudioShotPlanStaging).not.toHaveBeenCalled();
  });

  it('retains undo history when refreshing its own saved version', async () => {
    const { result } = await load();
    const edited = { ...result.current.live!.staging, description: 'Saved edit' };
    act(() => result.current.edit(edited));
    await act(async () => { vi.advanceTimersByTime(600); });
    vi.mocked(readStudioShotPlanStaging).mockResolvedValue(report(edited, 2));
    await act(async () => { result.current.reload(); });
    expect(result.current.canUndo).toBe(true);
    act(() => result.current.undo());
    await act(async () => { vi.advanceTimersByTime(600); });
    expect(writeStudioShotPlanStaging).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 2, staging: expect.objectContaining({ description: '' }) }));
  });
});
