// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStudioCoordination } from './use-studio-coordination';
import type { ProjectSession } from './use-project-session';

const api = vi.hoisted(() => ({
  readStudioEvents: vi.fn(), readStudioCurrent: vi.fn(), reportBrowserSessionActive: vi.fn(),
  reportStudioFocusChanged: vi.fn(), reportStudioFocusRequestFailed: vi.fn(), validateStudioFocusRequest: vi.fn(),
  readWaitingGenerationPreviews: vi.fn(),
}));
vi.mock('@/services/studio-events-api', () => api);

function Harness({ loading = false }: { loading?: boolean }) {
  const selection = React.useMemo(() => ({ type: 'projectInformation' as const }), []);
  const projectSession = React.useMemo(() => ({
    isLoadingProjectRoute: loading,
    project: loading ? null : { project: { id: 'project_one', projectName: 'movie' }, storageRoot: '/movies' },
  }) as ProjectSession, [loading]);
  useStudioCoordination({ projectSession, studioSelection: { selection } });
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  api.readStudioEvents.mockResolvedValue({ events: [], nextCursor: '0' });
  api.readStudioCurrent.mockResolvedValue({ pendingRequest: null });
  api.reportBrowserSessionActive.mockResolvedValue(undefined);
  api.reportStudioFocusChanged.mockResolvedValue(undefined);
  api.readWaitingGenerationPreviews.mockResolvedValue({ requestEventIds: [], previews: [] });
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('keeps the selected hidden tab live while the user works in another application', async () => {
  render(<Harness />);
  await act(async () => { await vi.advanceTimersByTimeAsync(180_000); });
  expect(api.reportBrowserSessionActive).toHaveBeenCalledTimes(4);
  for (const [report] of api.reportBrowserSessionActive.mock.calls) {
    expect(report).toMatchObject({ activityKind: 'heartbeat',
      projectRef: { id: 'project_one' }, focus: { screen: 'movieStudio', selection: { type: 'projectInformation' } } });
  }
  expect(api.reportStudioFocusChanged).toHaveBeenCalledTimes(1);
});

it('does not report project library during route loading and reports the resolved view immediately', async () => {
  const view = render(<Harness loading />);
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(api.reportBrowserSessionActive).not.toHaveBeenCalled();
  expect(api.reportStudioFocusChanged).not.toHaveBeenCalled();
  view.rerender(<Harness />);
  await act(async () => {});
  expect(api.reportStudioFocusChanged).toHaveBeenCalledWith(expect.objectContaining({
    projectRef: { id: 'project_one', name: 'movie', storageRoot: '/movies' },
    focus: { screen: 'movieStudio', selection: { type: 'projectInformation' } },
  }));
});

it('G5: continues from the end the server gives after a restart and reports the unchanged focus again', async () => {
  api.readStudioEvents
    .mockResolvedValueOnce({ events: [], nextCursor: '400', warnings: [], resetCursor: false })
    .mockResolvedValueOnce({ events: [], nextCursor: '120', warnings: [], resetCursor: true })
    .mockResolvedValue({ events: [], nextCursor: '120', warnings: [], resetCursor: false });
  render(<Harness />);
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(api.reportStudioFocusChanged).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  expect(api.reportStudioFocusChanged).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
  expect(api.readStudioEvents.mock.calls.slice(0, 3)).toEqual([[undefined], ['400'], ['120']]);
  expect(api.reportStudioFocusChanged).toHaveBeenCalledTimes(2);
  for (const [report] of api.reportStudioFocusChanged.mock.calls) {
    expect(report).toMatchObject({ projectRef: { id: 'project_one' }, focus: { screen: 'movieStudio', selection: { type: 'projectInformation' } } });
  }
});

it('G5: reports focus once it reaches the server, even when the first polls fail', async () => {
  api.readStudioEvents
    .mockRejectedValueOnce(new Error('Studio is unreachable'))
    .mockRejectedValueOnce(new Error('Studio is unreachable'))
    .mockResolvedValue({ events: [], nextCursor: '0', warnings: [], resetCursor: false });
  render(<Harness />);
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  expect(api.reportStudioFocusChanged).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
  expect(api.reportStudioFocusChanged).toHaveBeenCalledTimes(1);
});

function capturePreviewRequests() {
  const requests: unknown[] = [];
  const listener = (event: Event) => requests.push((event as CustomEvent).detail);
  window.addEventListener('renku:generation-preview-requested', listener);
  return { requests, stop: () => window.removeEventListener('renku:generation-preview-requested', listener) };
}

it('G4: shows the previews that waited for a tab once it connects, and asks again after the event store is replaced', async () => {
  const waitingPreview = { kind: 'mediaGenerationPreview', documentPath: 'tmp/a.json', prompt: 'Dawn' };
  api.readWaitingGenerationPreviews
    .mockResolvedValueOnce({ requestEventIds: ['studio_event_a', 'studio_event_b'], previews: [waitingPreview] })
    .mockResolvedValue({ requestEventIds: [], previews: [] });
  api.readStudioEvents
    .mockResolvedValueOnce({ events: [], nextCursor: '400', warnings: [], resetCursor: false })
    .mockResolvedValueOnce({ events: [], nextCursor: '120', warnings: [], resetCursor: true })
    .mockResolvedValue({ events: [], nextCursor: '120', warnings: [], resetCursor: false });
  const captured = capturePreviewRequests();
  render(<Harness />);
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });

  expect(api.readWaitingGenerationPreviews).toHaveBeenCalledWith('project_one');
  expect(captured.requests).toEqual([expect.objectContaining({
    projectName: 'movie',
    projectRef: { id: 'project_one', name: 'movie', storageRoot: '/movies' },
    previews: [waitingPreview],
    requestEventIds: ['studio_event_a', 'studio_event_b'],
    eventId: 'studio_event_b',
    browserSessionId: expect.stringMatching(/^studio_browser_/),
  })]);
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
  expect(api.readWaitingGenerationPreviews).toHaveBeenCalledTimes(2);
  expect(captured.requests).toHaveLength(1);
  captured.stop();
});

it('G4: shows a live preview request for the open project, naming its request', async () => {
  const livePreview = { kind: 'mediaGenerationPreview', documentPath: 'tmp/b.json', prompt: 'Dusk' };
  const projectRef = { id: 'project_one', name: 'movie', storageRoot: '/movies' };
  api.readStudioEvents
    .mockResolvedValueOnce({ events: [], nextCursor: '0', warnings: [], resetCursor: false })
    .mockResolvedValueOnce({ events: [
      { id: 'studio_event_other', type: 'studio.generationPreviewsRequested', createdAt: '2026-11-12T00:00:00.000Z', projectRef: { ...projectRef, id: 'project_two' }, previews: [livePreview] },
      { id: 'studio_event_live', type: 'studio.generationPreviewsRequested', createdAt: '2026-11-12T00:00:00.000Z', projectRef, previews: [livePreview] },
    ], nextCursor: '300', warnings: [], resetCursor: false })
    .mockResolvedValue({ events: [], nextCursor: '300', warnings: [], resetCursor: false });
  const captured = capturePreviewRequests();
  render(<Harness />);
  await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });

  expect(captured.requests).toEqual([expect.objectContaining({ projectRef, previews: [livePreview], requestEventIds: ['studio_event_live'], eventId: 'studio_event_live' })]);
  captured.stop();
});
