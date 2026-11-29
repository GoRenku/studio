// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FdxUpdateDialog } from './fdx-update-dialog';
import type { useFdxUpdate } from './use-fdx-update';

afterEach(() => { cleanup(); delete window.__RENKU_STUDIO_BOOTSTRAP__; });

function exportController(state: 'pending' | 'missing'): ReturnType<typeof useFdxUpdate> {
  const status = state === 'pending'
    ? { state, exportPath: '/movie/screenplay/edit/script.fdx', acceptedSourceSha256: '0'.repeat(64), sourceSha256: 'a'.repeat(64) } as const
    : { state, exportPath: '/movie/screenplay/edit/script.fdx', acceptedSourceSha256: '0'.repeat(64) } as const;
  return {
    status, folderActionLabel: 'Open in Finder', open: true, review: null, stale: false, busy: false, error: null,
    show: vi.fn(), dismiss: vi.fn(), apply: vi.fn(), check: vi.fn(), reviewLatest: vi.fn(), openFolder: vi.fn(),
    upload: vi.fn(async () => undefined), download: vi.fn(),
  };
}

it('J2: offers the export folder and its path on a person\'s own computer', () => {
  render(<FdxUpdateDialog controller={exportController('pending')} />);
  expect(screen.getByRole('button', { name: 'Open in Finder' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Copy path' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Download FDX' })).toBeNull();
  expect(screen.queryByLabelText('Upload updated FDX')).toBeNull();
});

it('J2: offers Download and an upload step in place of the folder in Renku Cloud', async () => {
  window.__RENKU_STUDIO_BOOTSTRAP__ = { edition: 'cloud' };
  const controller = exportController('pending');
  render(<FdxUpdateDialog controller={controller} />);
  expect(screen.queryByRole('button', { name: 'Open in Finder' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Copy path' })).toBeNull();
  expect(screen.queryByLabelText('External screenplay export path')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Download FDX' }));
  expect(controller.download).toHaveBeenCalledOnce();
  const file = new File(['<FinalDraft/>'], 'script.fdx');
  fireEvent.change(screen.getByLabelText('Upload updated FDX'), { target: { files: [file] } });
  await waitFor(() => expect(controller.upload).toHaveBeenCalledWith([file]));
});

it('I5: asks for an upload when Renku Cloud has no export to download yet', () => {
  window.__RENKU_STUDIO_BOOTSTRAP__ = { edition: 'cloud' };
  render(<FdxUpdateDialog controller={exportController('missing')} />);
  expect(screen.queryByRole('button', { name: 'Download FDX' })).toBeNull();
  expect(screen.getByText('No FDX export yet. Upload the updated screenplay to review it.')).toBeTruthy();
});

it('replaces the review action with a distinct confirmation control without carrying focus', async () => {
  const controller: ReturnType<typeof useFdxUpdate> = {
    status: { state: 'pending', exportPath: '/movie/screenplay/edit/script.fdx', acceptedSourceSha256: '0'.repeat(64), sourceSha256: 'a'.repeat(64) },
    folderActionLabel: 'Open in Finder', open: true, review: null, stale: false, busy: true, error: null,
    show: vi.fn(), dismiss: vi.fn(), apply: vi.fn(), check: vi.fn(), reviewLatest: vi.fn(), openFolder: vi.fn(),
    upload: vi.fn(async () => undefined), download: vi.fn(),
  };
  const { rerender } = render(<FdxUpdateDialog controller={controller} />);
  const reviewButton = screen.getByRole('button', { name: 'Review latest export' });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Later' })));
  rerender(<FdxUpdateDialog controller={{ ...controller, busy: false, review: {
    sourceSha256: 'a'.repeat(64), reviewFingerprint: 'b'.repeat(64), change: 'sourceOnly',
    beforeSceneCount: 1, afterSceneCount: 1, retainedSceneCount: 1, survivingSceneOrderChanged: false,
    openingChanged: false, removedOrReplacedScenes: [], newScenes: [], analysisNeedsRefresh: false, diagnostics: [],
  } }} />);
  const applyButton = screen.getByRole('button', { name: 'Update screenplay' });
  expect(applyButton).not.toBe(reviewButton);
  expect(reviewButton.isConnected).toBe(false);
  expect(document.activeElement).not.toBe(applyButton);
  expect(controller.apply).not.toHaveBeenCalled();
});
