import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { StructuredError } from '@gorenku/studio-diagnostics';
import type { GenerationReviewReference } from '@gorenku/studio-codex/client';
import { readCodexAppMedia, type CodexApp } from '@/services/codex-app';
import { PanelMediaCache, watchFailedPanelMediaLinks } from '@/features/codex-panels/panel-media-cache';

export function useGenerationReferenceMedia(bridge: CodexApp, reference: GenerationReviewReference, container: RefObject<HTMLDivElement | null>) {
  const [cache] = useState(() => new PanelMediaCache());
  const scope = useMemo(() => ({ bridge, container, available: reference.available, kind: reference.kind, resourceUri: reference.resourceUri, thumbnailUri: reference.thumbnailUri }), [bridge, container, reference.available, reference.kind, reference.resourceUri, reference.thumbnailUri]);
  const [media, setMedia] = useState<{ scope: object; browserUrl?: string; loading: boolean; error?: string }>({ scope, loading: false });

  const load = useCallback((uri: string) => cache.load(uri, () => readCodexAppMedia(bridge, uri)), [bridge, cache]);

  useEffect(() => {
    cache.open();
    let active = true;
    const displayResourceUri = reference.kind === 'audio' ? reference.resourceUri : reference.thumbnailUri;
    const failureMessage = reference.kind === 'audio' ? 'Reference audio could not be loaded.' : 'Reference thumbnail could not be loaded.';
    const show = (uri: string) => referenceMediaQueue.run(() => load(uri)).then((browserUrl) => { if (active) setMedia({ scope, browserUrl, loading: false }); }).catch((failure) => { if (active) setMedia({ scope, loading: false, error: failure instanceof StructuredError ? failure.message : failureMessage }); });
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting) || !displayResourceUri || !reference.available) return;
      observer.disconnect();
      setMedia({ scope, loading: true });
      void show(displayResourceUri);
    });
    if (container.current) observer.observe(container.current);
    const stopListening = cache.onLinkDropped((uri) => { if (uri === displayResourceUri) void show(uri); });
    const stopWatching = watchFailedPanelMediaLinks(cache);
    return () => {
      active = false;
      observer.disconnect();
      stopListening();
      stopWatching();
      cache.close();
    };
  }, [cache, container, load, reference.available, reference.kind, reference.resourceUri, reference.thumbnailUri, scope]);

  const visibleMedia = media.scope === scope ? media : { loading: false, browserUrl: undefined, error: undefined };
  return { error: visibleMedia.error, loading: visibleMedia.loading, source: { browserUrl: visibleMedia.browserUrl, loadPreview: () => { setMedia((current) => current.scope === scope ? { ...current, error: undefined } : { scope, loading: false }); return load(reference.resourceUri); } } };
}

class ReferenceMediaQueue {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active >= 3) await new Promise<void>((resolve) => this.waiting.push(resolve));
    else this.active += 1;
    try { return await operation(); }
    finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active -= 1;
    }
  }
}

const referenceMediaQueue = new ReferenceMediaQueue();
