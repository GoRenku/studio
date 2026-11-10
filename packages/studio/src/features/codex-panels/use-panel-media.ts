import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readCodexAppMedia, type CodexApp } from '@/services/codex-app';

export interface PanelMediaLibrary {
  load: (uri: string) => Promise<string>;
}

/** Reads panel media once per URI: bytes become object URLs (revoked on unmount); links are used as they are. */
export function usePanelMediaLibrary(bridge: CodexApp | undefined): PanelMediaLibrary {
  const urls = useRef(new Map<string, Promise<string>>());
  const created = useRef<string[]>([]);
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;
    const objectUrls = created.current;
    const requests = urls.current;
    return () => {
      disposed.current = true;
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.length = 0;
      requests.clear();
    };
  }, []);

  const load = useCallback((uri: string) => {
    if (!bridge) return Promise.reject(new Error('The host connection is not ready.'));
    const existing = urls.current.get(uri);
    if (existing) return existing;
    const request = readCodexAppMedia(bridge, uri).then((media) => {
      if (media.kind === 'link') return media.url;
      const url = URL.createObjectURL(media.blob);
      if (disposed.current) {
        URL.revokeObjectURL(url);
        throw new Error('The panel closed.');
      }
      created.current.push(url);
      return url;
    });
    request.catch(() => { urls.current.delete(uri); });
    urls.current.set(uri, request);
    return request;
  }, [bridge]);

  return useMemo(() => ({ load }), [load]);
}

/** Projects one media URI to its object URL, loading it when the URI is present. */
export function usePanelMediaUrl(media: PanelMediaLibrary, uri: string | null): { url?: string; failed: boolean } {
  const [loaded, setLoaded] = useState<{ uri: string; url?: string; failed: boolean }>();
  useEffect(() => {
    if (!uri) return;
    let active = true;
    media.load(uri).then(
      (url) => { if (active) setLoaded({ uri, url, failed: false }); },
      () => { if (active) setLoaded({ uri, failed: true }); },
    );
    return () => { active = false; };
  }, [media, uri]);
  return loaded && loaded.uri === uri ? { url: loaded.url, failed: loaded.failed } : { failed: false };
}

/** Projects several media URIs to their object URLs; a URI is missing from the result until it has loaded. */
export function usePanelMediaUrls(media: PanelMediaLibrary, uris: string[]): ReadonlyMap<string, string> {
  const [loaded, setLoaded] = useState<ReadonlyMap<string, string>>(new Map());
  const key = uris.join('\n');
  useEffect(() => {
    let active = true;
    for (const uri of key ? key.split('\n') : []) {
      media.load(uri).then(
        (url) => {
          if (active) setLoaded((current) => (current.get(uri) === url ? current : new Map(current).set(uri, url)));
        },
        () => {},
      );
    }
    return () => { active = false; };
  }, [media, key]);
  return loaded;
}
