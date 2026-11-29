// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStudioCoordination } from './use-studio-coordination';
import type { ProjectSession } from './use-project-session';
import type { StudioConnectionOptions, StudioPresenceReport } from '@/services/studio-connection';
import type { StudioConnectionEventsMessage } from '@/services/studio-current-contracts';

const api = vi.hoisted(() => ({
  readStudioCurrent: vi.fn(), reportStudioFocusRequestFailed: vi.fn(), validateStudioFocusRequest: vi.fn(),
  readWaitingGenerationPreviews: vi.fn(),
}));
vi.mock('@/services/studio-events-api', () => api);

const connection = vi.hoisted(() => ({
  options: [] as StudioConnectionOptions[],
  reports: [] as StudioPresenceReport[],
  closed: 0,
}));
vi.mock('@/services/studio-connection', () => ({
  openStudioConnection: (options: StudioConnectionOptions) => {
    connection.options.push(options);
    return {
      reportPresence: (report: StudioPresenceReport) => connection.reports.push(report),
      close: () => { connection.closed += 1; },
    };
  },
}));

const projectRef = { id: 'project_one', name: 'movie', storageRoot: '/movies' };

function Harness({ loading = false, selectionType = 'projectInformation' }: { loading?: boolean; selectionType?: 'projectInformation' | 'storyArc' }) {
  const selection = React.useMemo(() => ({ type: selectionType }), [selectionType]);
  const projectSession = React.useMemo(() => ({
    isLoadingProjectRoute: loading,
    project: loading ? null : { project: { id: 'project_one', projectName: 'movie' }, storageRoot: '/movies' },
  }) as ProjectSession, [loading]);
  const { liveUpdatesUnavailable } = useStudioCoordination({ projectSession, studioSelection: { selection } });
  return <output data-testid='live-updates' data-unavailable={String(liveUpdatesUnavailable)} />;
}

function deliver(message: Partial<StudioConnectionEventsMessage>) {
  act(() => {
    connection.options[0]!.onEvents({ type: 'studio.connection.events', events: [], nextCursor: '0', warnings: [], resetCursor: false, ...message });
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  connection.options = [];
  connection.reports = [];
  connection.closed = 0;
  api.readStudioCurrent.mockResolvedValue({ pendingRequest: null });
  api.readWaitingGenerationPreviews.mockResolvedValue({ requestEventIds: [], previews: [] });
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('opens one connection once the route has loaded, reporting what the tab shows', async () => {
  const view = render(<Harness loading />);
  expect(connection.options).toHaveLength(0);

  view.rerender(<Harness />);
  await act(async () => {});

  expect(connection.options).toHaveLength(1);
  expect(connection.options[0]!.browserSessionId).toMatch(/^studio_browser_/);
  expect(connection.options[0]!.readPresence()).toEqual({
    projectRef,
    focus: { screen: 'movieStudio', selection: { type: 'projectInformation' } },
    engagement: 'focused',
  });
  expect(connection.reports).toEqual([]);

  view.unmount();
  expect(connection.closed).toBe(1);
});

it('reports a selection change as engagement in a focused tab, and not in a background one', async () => {
  const view = render(<Harness />);
  await act(async () => {});
  view.rerender(<Harness selectionType='storyArc' />);
  await act(async () => {});
  expect(connection.reports).toEqual([{ engaged: true, appliedRequestId: undefined }]);

  vi.mocked(document.hasFocus).mockReturnValue(false);
  view.rerender(<Harness selectionType='projectInformation' />);
  await act(async () => {});
  expect(connection.reports.at(-1)).toEqual({ engaged: false, appliedRequestId: undefined });
});

it('reports gaining and losing window focus', async () => {
  render(<Harness />);
  await act(async () => {});
  act(() => { window.dispatchEvent(new Event('focus')); });
  vi.mocked(document.hasFocus).mockReturnValue(false);
  act(() => { window.dispatchEvent(new Event('blur')); });

  expect(connection.reports).toEqual([{ engaged: true }, { engaged: false }]);
});

it('shows the banner the connection asks for, and hides it again', async () => {
  const view = render(<Harness />);
  await act(async () => {});
  const unavailable = () => view.getByTestId('live-updates').getAttribute('data-unavailable');
  act(() => { connection.options[0]!.onUnavailableChange(true); });
  expect(unavailable()).toBe('true');
  act(() => { connection.options[0]!.onUnavailableChange(false); });
  expect(unavailable()).toBe('false');
});

function capturePreviewRequests() {
  const requests: unknown[] = [];
  const listener = (event: Event) => requests.push((event as CustomEvent).detail);
  window.addEventListener('renku:generation-preview-requested', listener);
  return { requests, stop: () => window.removeEventListener('renku:generation-preview-requested', listener) };
}

it('G4: shows the previews that waited for a tab once it connects from the end of the log, and asks again after the next reset', async () => {
  const waitingPreview = { kind: 'mediaGenerationPreview', documentPath: 'tmp/a.json', prompt: 'Dawn' };
  api.readWaitingGenerationPreviews
    .mockResolvedValueOnce({ requestEventIds: ['studio_event_a', 'studio_event_b'], previews: [waitingPreview] })
    .mockResolvedValue({ requestEventIds: [], previews: [] });
  const captured = capturePreviewRequests();
  render(<Harness />);
  await act(async () => {});

  deliver({ nextCursor: '400', resetCursor: true });
  await act(async () => {});
  expect(api.readWaitingGenerationPreviews).toHaveBeenCalledWith('project_one');
  expect(api.readStudioCurrent).toHaveBeenCalledTimes(1);
  expect(captured.requests).toEqual([expect.objectContaining({
    projectName: 'movie',
    projectRef,
    previews: [waitingPreview],
    requestEventIds: ['studio_event_a', 'studio_event_b'],
    eventId: 'studio_event_b',
    browserSessionId: expect.stringMatching(/^studio_browser_/),
  })]);

  deliver({ nextCursor: '120', resetCursor: true });
  await act(async () => {});
  expect(api.readWaitingGenerationPreviews).toHaveBeenCalledTimes(2);
  expect(captured.requests).toHaveLength(1);
  captured.stop();
});

it('G4: shows a live preview request for the open project, naming its request', async () => {
  const livePreview = { kind: 'mediaGenerationPreview', documentPath: 'tmp/b.json', prompt: 'Dusk' };
  const captured = capturePreviewRequests();
  render(<Harness />);
  await act(async () => {});
  deliver({ resetCursor: true });

  deliver({ events: [
    { id: 'studio_event_other', type: 'studio.generationPreviewsRequested', createdAt: '2026-11-12T00:00:00.000Z', projectRef: { ...projectRef, id: 'project_two' }, previews: [livePreview] },
    { id: 'studio_event_live', type: 'studio.generationPreviewsRequested', createdAt: '2026-11-12T00:00:00.000Z', projectRef, previews: [livePreview] },
  ] as StudioConnectionEventsMessage['events'], nextCursor: '300' });
  await act(async () => {});

  expect(captured.requests).toEqual([expect.objectContaining({ projectRef, previews: [livePreview], requestEventIds: ['studio_event_live'], eventId: 'studio_event_live' })]);
  captured.stop();
});

it('asks the open project to check its FDX export after a reset, whose changes are not replayed', async () => {
  const announced: unknown[] = [];
  const listen = (event: Event) => announced.push((event as CustomEvent).detail);
  window.addEventListener('renku:studio-resource-changed', listen);
  render(<Harness />);
  await act(async () => {});

  deliver({ nextCursor: '400', resetCursor: true });
  deliver({ nextCursor: '410' });

  expect(announced).toEqual([{ projectName: 'movie', resourceKeys: ['screenplay:fdx-export'] }]);
  window.removeEventListener('renku:studio-resource-changed', listen);
});
