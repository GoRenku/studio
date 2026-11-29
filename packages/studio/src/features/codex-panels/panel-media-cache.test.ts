// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodexAppMedia } from '@/services/codex-app';
import { PANEL_MEDIA_LINK_REFRESH_MARGIN_MS, PanelMediaCache, watchFailedPanelMediaLinks } from './panel-media-cache';

const NOW = Date.parse('2026-11-12T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const URI = 'renku-panel://session/media/still';
const createObjectURL = vi.fn();
const revokeObjectURL = vi.fn();

function link(index: number, expiresInMs = HOUR): CodexAppMedia {
  return { kind: 'link', url: `https://links.renku.test/cloud/links/media/token-${index}`, expiresAt: new Date(Date.now() + expiresInMs).toISOString() };
}

/** Each read answers with the next fictional link, one hour from the current time. */
function linkReader() {
  let issued = 0;
  return vi.fn(async (): Promise<CodexAppMedia> => link(++issued));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = revokeObjectURL;
  });
  createObjectURL.mockImplementation(() => `blob:media-${createObjectURL.mock.calls.length}`);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('panel media cache', () => {
  it('G1: keeps a link until five minutes before it expires, then drops it so its view reads it again', async () => {
    const cache = new PanelMediaCache();
    const read = linkReader();
    const dropped = vi.fn();
    cache.onLinkDropped(dropped);
    await expect(cache.load(URI, read)).resolves.toBe('https://links.renku.test/cloud/links/media/token-1');
    await vi.advanceTimersByTimeAsync(HOUR - PANEL_MEDIA_LINK_REFRESH_MARGIN_MS - 1);
    await expect(cache.load(URI, read)).resolves.toBe('https://links.renku.test/cloud/links/media/token-1');
    expect(dropped).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(dropped).toHaveBeenCalledExactlyOnceWith(URI);
    await expect(cache.load(URI, read)).resolves.toBe('https://links.renku.test/cloud/links/media/token-2');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('G1: never hands out a link inside its refresh margin, even when its timer has not run', async () => {
    const cache = new PanelMediaCache();
    const read = linkReader();
    const dropped = vi.fn();
    cache.onLinkDropped(dropped);
    await cache.load(URI, read);
    vi.setSystemTime(NOW + HOUR - PANEL_MEDIA_LINK_REFRESH_MARGIN_MS);
    await expect(cache.load(URI, read)).resolves.toBe('https://links.renku.test/cloud/links/media/token-2');
    expect(dropped).toHaveBeenCalledExactlyOnceWith(URI);
  });

  it('G1: reads a link again once after the browser fails to load it, and leaves a second failure failed', async () => {
    const cache = new PanelMediaCache();
    const read = linkReader();
    const dropped = vi.fn();
    cache.onLinkDropped(dropped);
    const first = await cache.load(URI, read);
    cache.reportFailedLink(first);
    expect(dropped).toHaveBeenCalledExactlyOnceWith(URI);
    const second = await cache.load(URI, read);
    expect(second).toBe('https://links.renku.test/cloud/links/media/token-2');
    cache.reportFailedLink(second);
    expect(dropped).toHaveBeenCalledTimes(1);
    await expect(cache.load(URI, read)).resolves.toBe(second);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('hears a failed link from any media element in the panel', async () => {
    const cache = new PanelMediaCache();
    const dropped = vi.fn();
    cache.onLinkDropped(dropped);
    const stopWatching = watchFailedPanelMediaLinks(cache);
    const image = document.createElement('img');
    image.setAttribute('src', await cache.load(URI, linkReader()));
    document.body.append(image);
    image.dispatchEvent(new Event('error'));
    expect(dropped).toHaveBeenCalledExactlyOnceWith(URI);
    stopWatching();
    image.remove();
  });

  it('keeps a link that arrives already inside its refresh margin instead of reading it again in a loop', async () => {
    const cache = new PanelMediaCache();
    const read = vi.fn(async () => link(1, PANEL_MEDIA_LINK_REFRESH_MARGIN_MS));
    const dropped = vi.fn();
    cache.onLinkDropped(dropped);
    await cache.load(URI, read);
    await vi.advanceTimersByTimeAsync(PANEL_MEDIA_LINK_REFRESH_MARGIN_MS);
    await cache.load(URI, read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(dropped).not.toHaveBeenCalled();
  });

  it('turns bytes into object URLs once and revokes them on close', async () => {
    const cache = new PanelMediaCache();
    const read = vi.fn(async (): Promise<CodexAppMedia> => ({ kind: 'bytes', blob: new Blob(['png'], { type: 'image/png' }) }));
    await expect(cache.load(URI, read)).resolves.toBe('blob:media-1');
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    await expect(cache.load(URI, read)).resolves.toBe('blob:media-1');
    expect(read).toHaveBeenCalledTimes(1);
    cache.close();
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:media-1');
  });

  it('does not keep a failed read, and discards media that arrives after close', async () => {
    const cache = new PanelMediaCache();
    const read = vi.fn().mockRejectedValueOnce(new Error('The host could not read this reference.')).mockResolvedValue({ kind: 'bytes', blob: new Blob(['png']) });
    await expect(cache.load(URI, read)).rejects.toThrow('The host could not read this reference.');
    let complete!: () => void;
    const late = cache.load(URI, () => new Promise<CodexAppMedia>((resolve) => { complete = () => resolve({ kind: 'bytes', blob: new Blob(['png']) }); }));
    cache.close();
    complete();
    await expect(late).rejects.toThrow('This panel media is no longer shown.');
    expect(createObjectURL).not.toHaveBeenCalled();
    await expect(cache.load(URI, read)).rejects.toThrow('This panel media is no longer shown.');
  });
});
