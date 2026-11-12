import { useEffect, useState } from 'react';
import { reportGenerationPreviewsShown } from '@/services/studio-events-api';
import type { StudioProjectRef } from '@/services/studio-current-contracts';
import { MediaGenerationPreviewDialog, type MediaGenerationPreviewSession } from './media-generation-preview-dialog';

/** Previews Studio coordination asks this tab to show: a live request, or the requests that waited for a tab. */
export interface GenerationPreviewsRequest extends MediaGenerationPreviewSession {
  projectRef: StudioProjectRef;
  requestEventIds: string[];
  browserSessionId: string;
}

export function MediaGenerationPreviewDialogHost() {
  const [session, setSession] = useState<MediaGenerationPreviewSession | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handlePreview = (event: Event) => {
      const detail = (event as CustomEvent<GenerationPreviewsRequest>).detail;
      if (!detail?.previews?.length) return;
      setSession(detail);
      setOpen(true);
      void reportGenerationPreviewsShown({
        browserSessionId: detail.browserSessionId,
        projectRef: detail.projectRef,
        requestEventIds: detail.requestEventIds,
      }).catch(() => {
        // Unacknowledged requests stay waiting and show again when a tab next opens the project.
      });
    };
    window.addEventListener('renku:generation-preview-requested', handlePreview);
    return () => window.removeEventListener('renku:generation-preview-requested', handlePreview);
  }, []);

  return session ? (
    <MediaGenerationPreviewDialog key={session.eventId} open={open} session={session} onOpenChange={setOpen} />
  ) : null;
}
