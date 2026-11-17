import crypto from 'node:crypto';
import type { RenkuConfigPathOptions } from '../config/index.js';
import { currentCoreHost } from '../core-host/core-host.js';
import {
  STUDIO_COORDINATION_EVENT_VERSION,
  type AppendStudioEventInput,
  type ReadStudioEventsInput,
  type RequestStudioGenerationPreviewsInput,
  type StudioCurrent,
  type StudioEvent,
  type StudioEventReadResult,
  type StudioGenerationPreviewsRequestedEvent,
  type StudioGenerationPreviewsRequestResult,
  type StudioProjectRef,
  type StudioWaitingGenerationPreviews,
} from './events.js';
import { validateStudioEvent } from './event-validation.js';
import { findLiveMovieStudioFocus } from './browser-sessions.js';
import { projectStudioCurrent } from './current-projection.js';
import { decideGenerationPreviewDelivery, projectWaitingGenerationPreviews } from './generation-preview-requests.js';

export interface StudioCoordinationService {
  appendStudioEvent(input: AppendStudioEventInput): Promise<StudioEvent>;
  readStudioEvents(input?: ReadStudioEventsInput): Promise<StudioEventReadResult>;
  readStudioCurrent(): Promise<StudioCurrent>;
  /**
   * The Project that readStudioCurrent opens to describe: the one the live
   * Studio tab the person engaged last shows in Movie Studio; null when no
   * live tab shows one. It opens no Project itself.
   */
  readStudioFocusedProject(): Promise<StudioProjectRef | null>;
  /** Records a preview request and says whether a live tab on its project shows it now or it waits for one. */
  requestGenerationPreviews(input: RequestStudioGenerationPreviewsInput): Promise<StudioGenerationPreviewsRequestResult>;
  /** The project's preview requests no tab has shown yet; a tab acknowledges them with `studio.generationPreviewsShown`. */
  readWaitingGenerationPreviews(projectId: string): Promise<StudioWaitingGenerationPreviews>;
}

export function createStudioCoordinationService(
  options: RenkuConfigPathOptions = {}
): StudioCoordinationService {
  const studioEvents = () => currentCoreHost().account(options).studioEvents;
  const browserSessions = async () => await currentCoreHost().account(options).studioBrowserSessions.list();
  const appendStudioEvent = async (input: AppendStudioEventInput): Promise<StudioEvent> => {
    const event = validateStudioEvent({
      ...input,
      id: `studio_event_${crypto.randomUUID()}`,
      version: STUDIO_COORDINATION_EVENT_VERSION,
      createdAt: input.createdAt ?? new Date().toISOString(),
    });
    await studioEvents().append(event);
    return event;
  };
  return {
    appendStudioEvent,
    async requestGenerationPreviews(input) {
      const delivery = decideGenerationPreviewDelivery(await browserSessions(), input.projectRef.id, new Date());
      const event = await appendStudioEvent({ ...input, type: 'studio.generationPreviewsRequested' });
      return { event: event as StudioGenerationPreviewsRequestedEvent, delivery };
    },
    async readWaitingGenerationPreviews(projectId) {
      const { events } = await studioEvents().read();
      return projectWaitingGenerationPreviews(events, projectId);
    },
    async readStudioEvents(input = {}) {
      return await studioEvents().read(input);
    },
    async readStudioFocusedProject() {
      return findLiveMovieStudioFocus(await browserSessions(), new Date())?.projectRef ?? null;
    },
    async readStudioCurrent() {
      const result = await studioEvents().read();
      return await projectStudioCurrent({
        ...options,
        events: result.events,
        sessions: await browserSessions(),
        warnings: result.warnings,
      });
    },
  };
}

export function createStudioOperationId(): string {
  return `studio_operation_${crypto.randomUUID()}`;
}
