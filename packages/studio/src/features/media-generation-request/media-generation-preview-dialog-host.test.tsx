// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reportGenerationPreviewsShown } from '@/services/studio-events-api';
import { MediaGenerationPreviewDialogHost, type GenerationPreviewsRequest } from './media-generation-preview-dialog-host';

vi.mock('@/services/studio-events-api', () => ({ reportGenerationPreviewsShown: vi.fn() }));
vi.mock('./media-generation-preview-dialog', () => ({
  MediaGenerationPreviewDialog: ({ session }: { session: { previews: { prompt: string }[] } }) => (
    <div role='dialog'>{session.previews.map((preview) => preview.prompt).join(', ')}</div>
  ),
}));

const request: GenerationPreviewsRequest = {
  projectName: 'movie',
  projectRef: { id: 'project_one', name: 'movie', storageRoot: '/movies' },
  previews: [{ prompt: 'Dawn' }] as never,
  eventId: 'studio_event_b',
  requestEventIds: ['studio_event_a', 'studio_event_b'],
  browserSessionId: 'studio_browser_one',
};

beforeEach(() => {
  vi.mocked(reportGenerationPreviewsShown).mockResolvedValue(undefined);
});

afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('G4: shows the requested previews, then tells Studio they were shown', async () => {
  render(<MediaGenerationPreviewDialogHost />);

  await act(async () => {
    window.dispatchEvent(new CustomEvent('renku:generation-preview-requested', { detail: request }));
  });

  expect(screen.getByRole('dialog').textContent).toBe('Dawn');
  expect(reportGenerationPreviewsShown).toHaveBeenCalledWith({
    browserSessionId: 'studio_browser_one',
    projectRef: request.projectRef,
    requestEventIds: ['studio_event_a', 'studio_event_b'],
  });
});

it('keeps showing the previews when the acknowledgement fails', async () => {
  vi.mocked(reportGenerationPreviewsShown).mockRejectedValue(new Error('Studio is unreachable'));
  render(<MediaGenerationPreviewDialogHost />);

  await act(async () => {
    window.dispatchEvent(new CustomEvent('renku:generation-preview-requested', { detail: request }));
  });

  expect(screen.getByRole('dialog').textContent).toBe('Dawn');
});
