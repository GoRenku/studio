import { useCallback, useEffect, useMemo, useState } from 'react';
import { readCodexAppMedia, type CodexApp } from '@/services/codex-app';
import { PanelMediaCache, watchFailedPanelMediaLinks } from './panel-media-cache';

export interface PanelMediaLibrary {
  load: (uri: string) => Promise<string>;
  /** Hears each URI whose link was dropped, so the view showing it loads it again. Returns the function that stops listening. */
  onLinkDropped: (listener: (uri: string) => void) => () => void;
}

/**
 * Reads panel media for one panel: bytes become object URLs (revoked on
 * unmount); links are used until five minutes before they expire, or until
 * the browser fails to load them, and are then read again.
 */
export function usePanelMediaLibrary(bridge: CodexApp | undefined): PanelMediaLibrary {
  const [cache] = useState(() => new PanelMediaCache());

  useEffect(() => {
    cache.open();
    const stopWatching = watchFailedPanelMediaLinks(cache);
    return () => {
      stopWatching();
      cache.close();
    };
  }, [cache]);

  const load = useCallback((uri: string) => {
    if (!bridge) return Promise.reject(new Error('The host connection is not ready.'));
    return cache.load(uri, () => readCodexAppMedia(bridge, uri));
  }, [bridge, cache]);
  const onLinkDropped = useCallback((listener: (uri: string) => void) => cache.onLinkDropped(listener), [cache]);

  return useMemo(() => ({ load, onLinkDropped }), [load, onLinkDropped]);
}

/** Projects one media URI to its browser URL, loading it when the URI is present and again when its link is dropped. */
export function usePanelMediaUrl(media: PanelMediaLibrary, uri: string | null): { url?: string; failed: boolean } {
  const [loaded, setLoaded] = useState<{ uri: string; url?: string; failed: boolean }>();
  useEffect(() => {
    if (!uri) return;
    let active = true;
    const load = () => media.load(uri).then(
      (url) => { if (active) setLoaded({ uri, url, failed: false }); },
      () => { if (active) setLoaded({ uri, failed: true }); },
    );
    void load();
    const stopListening = media.onLinkDropped((dropped) => { if (dropped === uri) void load(); });
    return () => {
      active = false;
      stopListening();
    };
  }, [media, uri]);
  return loaded && loaded.uri === uri ? { url: loaded.url, failed: loaded.failed } : { failed: false };
}

/** Projects several media URIs to their browser URLs; a URI is missing from the result until it has loaded. */
export function usePanelMediaUrls(media: PanelMediaLibrary, uris: string[]): ReadonlyMap<string, string> {
  const [loaded, setLoaded] = useState<ReadonlyMap<string, string>>(new Map());
  const key = uris.join('\n');
  useEffect(() => {
    let active = true;
    const wanted = key ? key.split('\n') : [];
    const load = (uri: string) => media.load(uri).then(
      (url) => {
        if (active) setLoaded((current) => (current.get(uri) === url ? current : new Map(current).set(uri, url)));
      },
      () => {
        if (active) setLoaded((current) => (current.has(uri) ? new Map([...current].filter(([shown]) => shown !== uri)) : current));
      },
    );
    wanted.forEach((uri) => { void load(uri); });
    const stopListening = media.onLinkDropped((dropped) => { if (wanted.includes(dropped)) void load(dropped); });
    return () => {
      active = false;
      stopListening();
    };
  }, [media, key]);
  return loaded;
}
