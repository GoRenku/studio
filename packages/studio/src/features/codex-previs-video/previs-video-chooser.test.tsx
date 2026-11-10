// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrevisVideoChooser as PrevisVideoChooserSession, PrevisVideoRespondInput } from '@gorenku/studio-codex/previs-video';
import { previsVideoChooserFixture } from './testing/previs-video-chooser-fixture';
import { PrevisVideoChooser } from './previs-video-chooser';

const integration = vi.hoisted(() => ({
  bridge: { app: { ontoolresult: undefined as ((result: object) => void) | undefined, onteardown: undefined as unknown, close: vi.fn() }, extensions: {} },
  chooser: undefined as unknown,
  connect: vi.fn(), readMedia: vi.fn(), respond: vi.fn(), notify: vi.fn(),
}));

vi.mock('@/services/codex-previs-video', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/codex-previs-video')>()),
  createPrevisVideoChooserApp: () => integration.bridge,
  connectPrevisVideoChooserApp: integration.connect,
  respondToPrevisVideoChooser: integration.respond,
  notifyPrevisVideoChoice: integration.notify,
}));
vi.mock('@/services/codex-app', () => ({ readCodexAppMedia: async (...args: unknown[]) => ({ kind: 'bytes', blob: await integration.readMedia(...args) }) }));
vi.mock('@/ui/slider', () => ({ Slider: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn((blob: Blob) => `blob:${(blob as Blob & { uri: string }).uri}`);
  URL.revokeObjectURL = vi.fn();
  integration.readMedia.mockImplementation(async (_bridge, uri: string) => Object.assign(new Blob(['video'], { type: 'video/mp4' }), { uri }));
  integration.connect.mockImplementation(async () => {
    integration.bridge.app.ontoolresult!({ content: [], structuredContent: { chooser: integration.chooser } });
  });
  integration.respond.mockImplementation(async (_bridge, input: PrevisVideoRespondInput) => ({ ...(integration.chooser as PrevisVideoChooserSession), revision: 2, answer: input.choice }));
  integration.notify.mockResolvedValue(undefined);
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openChooser() {
  integration.chooser = previsVideoChooserFixture();
  render(<PrevisVideoChooser />);
  await screen.findByRole('heading', { name: 'Choose a previs video' });
}

function card(name: string): HTMLElement {
  return screen.getByText(name).closest('li')!;
}

describe('Previs video chooser', () => {
  it('shows one playable card per video with its name and no ids', async () => {
    await openChooser();
    const cards = within(screen.getByRole('list', { name: 'Previs videos' })).getAllByRole('listitem');
    expect(cards.map((entry) => entry.querySelector('b')?.textContent)).toEqual(['Revision 2 · Edit', 'Revision 2 · Loukas close 24.0–30.0 s', 'Revision 1 · Edit']);
    expect(screen.getAllByRole('button', { name: 'Use this video' })).toHaveLength(3);
    const video = await within(card('Revision 2 · Loukas close 24.0–30.0 s')).findByTitle('Revision 2 · Loukas close 24.0–30.0 s');
    expect(video.getAttribute('src')).toBe('blob:renku-previs-video://chooser/media/coverage-loukas');
    expect(within(card('Revision 2 · Edit')).getByRole('button', { name: 'Play shot' })).toBeTruthy();
    expect(screen.queryByText(/coverage-loukas|revision-2|chooser/)).toBeNull();
  });

  it('records the chosen video once, notifies the conversation and collapses to the chosen video', async () => {
    await openChooser();
    await act(async () => { fireEvent.click(within(card('Revision 2 · Loukas close 24.0–30.0 s')).getByRole('button', { name: 'Use this video' })); });
    expect(integration.respond).toHaveBeenCalledWith(integration.bridge, { chooserId: 'chooser', choice: { status: 'chosen', previsRevisionId: 'revision-2', coverageVideoId: 'coverage-loukas' } });
    expect(integration.notify).toHaveBeenCalledTimes(1);
    expect(integration.notify.mock.calls[0]![1]).toMatchObject({ answer: { status: 'chosen', coverageVideoId: 'coverage-loukas' } });
    const chosen = screen.getByRole('region', { name: 'Previs video choice' });
    expect(within(chosen).getByText('Revision 2 · Loukas close 24.0–30.0 s')).toBeTruthy();
    expect(within(chosen).getByText('Chosen')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use this video' })).toBeNull();
  });

  it('records a cancel and keeps a failed notification retryable', async () => {
    await openChooser();
    integration.notify.mockRejectedValueOnce(new Error('The host could not notify its conversation.'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
    expect(integration.respond).toHaveBeenCalledWith(integration.bridge, { chooserId: 'chooser', choice: { status: 'canceled' } });
    expect(screen.getByText('Previs video choice canceled.')).toBeTruthy();
    expect(screen.getByText('The host could not notify its conversation.')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry notification' })); });
    expect(integration.notify).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Retry notification' })).toBeNull();
  });
});
