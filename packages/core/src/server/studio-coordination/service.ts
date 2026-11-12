import crypto from 'node:crypto';
import type { RenkuConfigPathOptions } from '../config/index.js';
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
  type StudioWaitingGenerationPreviews,
} from './events.js';
import { appendStudioEventToStore, readStudioEventsFromStore } from './event-store.js';
import { validateStudioEvent } from './event-validation.js';
import { projectStudioCurrent } from './current-projection.js';
import { decideGenerationPreviewDelivery, projectWaitingGenerationPreviews } from './generation-preview-requests.js';

export interface StudioCoordinationService {
  appendStudioEvent(input: AppendStudioEventInput): Promise<StudioEvent>;
  readStudioEvents(input?: ReadStudioEventsInput): Promise<StudioEventReadResult>;
  readStudioCurrent(): Promise<StudioCurrent>;
  /** Records a preview request and says whether a live tab on its project shows it now or it waits for one. */
  requestGenerationPreviews(input: RequestStudioGenerationPreviewsInput): Promise<StudioGenerationPreviewsRequestResult>;
  /** The project's preview requests no tab has shown yet; a tab acknowledges them with `studio.generationPreviewsShown`. */
  readWaitingGenerationPreviews(projectId: string): Promise<StudioWaitingGenerationPreviews>;
}

export function createStudioCoordinationService(
  options: RenkuConfigPathOptions = {}
): StudioCoordinationService {
  const appendStudioEvent = async (input: AppendStudioEventInput): Promise<StudioEvent> => {
    const event = validateStudioEvent({
      ...input,
      id: `studio_event_${crypto.randomUUID()}`,
      version: STUDIO_COORDINATION_EVENT_VERSION,
      createdAt: input.createdAt ?? new Date().toISOString(),
    });
    await appendStudioEventToStore(event, options);
    return event;
  };
  return {
    appendStudioEvent,
    async requestGenerationPreviews(input) {
      const { events } = await readStudioEventsFromStore(options);
      const delivery = decideGenerationPreviewDelivery(events, input.projectRef.id, new Date());
      const event = await appendStudioEvent({ ...input, type: 'studio.generationPreviewsRequested' });
      return { event: event as StudioGenerationPreviewsRequestedEvent, delivery };
    },
    async readWaitingGenerationPreviews(projectId) {
      const { events } = await readStudioEventsFromStore(options);
      return projectWaitingGenerationPreviews(events, projectId);
    },
    async readStudioEvents(input = {}) {
      return await readStudioEventsFromStore({ ...options, ...input });
    },
    async readStudioCurrent() {
      const result = await readStudioEventsFromStore(options);
      return await projectStudioCurrent({
        ...options,
        events: result.events,
        warnings: result.warnings,
      });
    },
  };
}

export function createStudioOperationId(): string {
  return `studio_operation_${crypto.randomUUID()}`;
}
