import type { CodexAppMedia } from '@/services/codex-app';

/** A link is read again this long before it expires, so a panel never keeps a stale one. */
export const PANEL_MEDIA_LINK_REFRESH_MARGIN_MS = 5 * 60 * 1000;

interface CachedPanelMedia {
  request: Promise<string>;
  link?: { url: string; refresh?: ReturnType<typeof setTimeout>; refreshAt?: number };
  /** Read again because the browser failed to load the previous link. */
  afterFailedLink: boolean;
}

/**
 * Browser URLs for the media resources one panel shows. Bytes become object
 * URLs, revoked on close. A link is dropped five minutes before it expires, or
 * once after the browser fails to load it; listeners hear its URI so the view
 * showing it reads the resource again.
 */
export class PanelMediaCache {
  private readonly entries = new Map<string, CachedPanelMedia>();
  private readonly objectUrls: string[] = [];
  private readonly listeners = new Set<(uri: string) => void>();
  private readonly failedLinkUris = new Set<string>();
  private closed = false;

  load(uri: string, read: () => Promise<CodexAppMedia>): Promise<string> {
    if (this.closed) return Promise.reject(new Error('This panel media is no longer shown.'));
    const existing = this.entries.get(uri);
    if (existing?.link?.refreshAt !== undefined && Date.now() >= existing.link.refreshAt) this.drop(uri, existing);
    const current = this.entries.get(uri);
    if (current) return current.request;
    const afterFailedLink = this.failedLinkUris.delete(uri);
    const request = read().then((media) => this.accept(uri, entry, media));
    const entry: CachedPanelMedia = { request, afterFailedLink };
    request.catch(() => { if (this.entries.get(uri) === entry) this.entries.delete(uri); });
    this.entries.set(uri, entry);
    return request;
  }

  /** Calls `listener` with each URI whose link was dropped; returns the function that stops it. */
  onLinkDropped(listener: (uri: string) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** The browser could not load `url`. Its resource is read again once; a link that fails again stays failed until it is due for refresh. */
  reportFailedLink(url: string): void {
    for (const [uri, entry] of this.entries) {
      if (entry.link?.url !== url) continue;
      if (entry.afterFailedLink) return;
      this.failedLinkUris.add(uri);
      this.drop(uri, entry);
      return;
    }
  }

  open(): void {
    this.closed = false;
  }

  close(): void {
    this.closed = true;
    this.entries.forEach((entry) => clearTimeout(entry.link?.refresh));
    this.entries.clear();
    this.failedLinkUris.clear();
    this.objectUrls.forEach((url) => URL.revokeObjectURL(url));
    this.objectUrls.length = 0;
  }

  private accept(uri: string, entry: CachedPanelMedia, media: CodexAppMedia): string {
    if (this.closed || this.entries.get(uri) !== entry) throw new Error('This panel media is no longer shown.');
    if (media.kind === 'bytes') {
      const url = URL.createObjectURL(media.blob);
      this.objectUrls.push(url);
      return url;
    }
    const refreshAt = Date.parse(media.expiresAt) - PANEL_MEDIA_LINK_REFRESH_MARGIN_MS;
    const delay = refreshAt - Date.now();
    // A link that arrives already inside the margin (a skewed clock) is kept until it fails, instead of being read again in a loop.
    entry.link = delay > 0 ? { url: media.url, refreshAt, refresh: setTimeout(() => this.drop(uri, entry), delay) } : { url: media.url };
    return media.url;
  }

  private drop(uri: string, entry: CachedPanelMedia): void {
    if (this.entries.get(uri) !== entry) return;
    this.entries.delete(uri);
    clearTimeout(entry.link?.refresh);
    this.listeners.forEach((listener) => listener(uri));
  }
}

/**
 * Media elements' load errors do not bubble, so the panel listens in the
 * capture phase to hear a failed link wherever it is shown.
 */
export function watchFailedPanelMediaLinks(cache: PanelMediaCache): () => void {
  const onError = (event: Event) => {
    const source = event.target instanceof Element ? event.target.getAttribute('src') : null;
    if (source) cache.reportFailedLink(source);
  };
  document.addEventListener('error', onError, true);
  return () => document.removeEventListener('error', onError, true);
}
