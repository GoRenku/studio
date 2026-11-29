// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodexApp } from '@/services/codex-app';
import { usePanelMediaLibrary, usePanelMediaUrl, usePanelMediaUrls } from './use-panel-media';

const NOW = Date.parse('2026-11-12T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const STILL = 'renku-panel://session/media/still';
const TAKE = 'renku-panel://session/media/take';
const readServerResource = vi.fn();
const bridge = { app: { readServerResource } } as unknown as CodexApp;

/** The cloud runtime: each read answers with the next fictional link, valid for one hour from the current time. */
function answerWithLinks() {
  let issued = 0;
  readServerResource.mockImplementation(async ({ uri }: { uri: string }) => ({ contents: [{
    uri, mimeType: 'text/uri-list', text: `https://links.renku.test/cloud/links/media/token-${++issued}`,
    _meta: { 'renku/mediaMimeType': 'image/png', 'renku/mediaExpiresAt': new Date(Date.now() + HOUR).toISOString() },
  }] }));
}

async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  answerWithLinks();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function ShownStill() {
  const { url } = usePanelMediaUrl(usePanelMediaLibrary(bridge), STILL);
  return url ? <img alt='' src={url} /> : null;
}

describe('panel media links', () => {
  it('G1: swaps a shown link for a fresh one five minutes before it expires', async () => {
    const { result } = renderHook(() => usePanelMediaUrl(usePanelMediaLibrary(bridge), STILL));
    await settle();
    expect(result.current).toEqual({ url: 'https://links.renku.test/cloud/links/media/token-1', failed: false });
    await act(async () => { await vi.advanceTimersByTimeAsync(HOUR - 5 * 60 * 1000 - 1); });
    expect(result.current.url).toBe('https://links.renku.test/cloud/links/media/token-1');
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current).toEqual({ url: 'https://links.renku.test/cloud/links/media/token-2', failed: false });
    expect(readServerResource).toHaveBeenCalledTimes(2);
  });

  it('G1: reads a link again when the browser fails to load it', async () => {
    const { container } = render(<ShownStill />);
    await settle();
    const image = container.querySelector('img')!;
    expect(image.getAttribute('src')).toBe('https://links.renku.test/cloud/links/media/token-1');
    act(() => { image.dispatchEvent(new Event('error')); });
    await settle();
    expect(container.querySelector('img')!.getAttribute('src')).toBe('https://links.renku.test/cloud/links/media/token-2');
  });

  it('G1: drops a link from a list of shown media when it cannot be read again', async () => {
    const { result } = renderHook(() => usePanelMediaUrls(usePanelMediaLibrary(bridge), [STILL, TAKE]));
    await settle();
    expect([...result.current.values()]).toEqual(['https://links.renku.test/cloud/links/media/token-1', 'https://links.renku.test/cloud/links/media/token-2']);
    readServerResource.mockRejectedValue({ code: -32603 });
    await act(async () => { await vi.advanceTimersByTimeAsync(HOUR - 5 * 60 * 1000); });
    expect(result.current.size).toBe(0);
  });
});
