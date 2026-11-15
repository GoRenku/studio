import { channel } from 'node:diagnostics_channel';
import type { MediaGenerationPreviewResource } from '../../client/media-generation-review.js';
import { currentRenkuEdition, type RenkuEdition } from '../edition.js';
import type { StudioEventSource, StudioGenerationPreviewDelivery, StudioProjectRef } from './events.js';
import {
  isStudioRuntimeDescriptorUsable,
  readStudioRuntimeDescriptor,
} from './runtime-descriptor.js';
import { createStudioCoordinationService, createStudioOperationId } from './service.js';

const performanceChannel = channel('renku.performance');

const DEFAULT_STUDIO_NOTIFICATION_REQUEST_TIMEOUT_MS = 2_000;

export type StudioNotificationDeliveryResult =
  | { status: 'notRunning' }
  | { status: 'notConfigured' }
  | { status: 'delivered' }
  | {
      status: 'deliveryFailed';
      serverUrl: string;
      detail: string;
    };

type StudioNotificationFailure = Exclude<StudioNotificationDeliveryResult, { status: 'delivered' }>;

/**
 * Studio took the preview request: `delivered` when a tab on its project
 * shows it now, `waiting` when it shows once a tab opens that project.
 */
export type StudioGenerationPreviewsDeliveryResult =
  | { status: StudioGenerationPreviewDelivery }
  | StudioNotificationFailure;

export interface StudioProjectResourcesChangedNotification {
  projectRef: StudioProjectRef;
  resourceKeys: string[];
  source: StudioEventSource;
  operationId?: string;
}

export interface StudioGenerationPreviewsNotification {
  projectRef: StudioProjectRef;
  previews: MediaGenerationPreviewResource[];
  source: StudioEventSource;
  operationId?: string;
}

interface StudioNotificationInput<TNotification> {
  homeDir?: string;
  notification: TNotification;
  requestTimeoutMs?: number;
  now?: Date;
}

type StudioNotifier<TNotification, TResult> = (input: StudioNotificationInput<TNotification>) => Promise<TResult>;

/**
 * Where Studio's routes run decides how a notification reaches them. On a
 * person's computer Studio is another program, reached over HTTP while it
 * runs. In Renku Cloud they run beside every command and panel, so the
 * notification goes straight to the account's Studio events through Studio
 * coordination, as Studio's own route records it.
 */
const RESOURCE_CHANGE_NOTIFIERS: Readonly<Record<RenkuEdition, StudioNotifier<StudioProjectResourcesChangedNotification, StudioNotificationDeliveryResult>>> = {
  local: async (input) => await notifyRunningStudioOfResourceChanges(input),
  cloud: async (input) => {
    await createStudioCoordinationService({ homeDir: input.homeDir }).appendStudioEvent({
      type: 'studio.projectResourcesChanged',
      ...input.notification,
      operationId: input.notification.operationId ?? createStudioOperationId(),
    });
    return { status: 'delivered' };
  },
};

const GENERATION_PREVIEW_NOTIFIERS: Readonly<Record<RenkuEdition, StudioNotifier<StudioGenerationPreviewsNotification, StudioGenerationPreviewsDeliveryResult>>> = {
  local: async (input) => await notifyRunningStudioOfGenerationPreviews(input),
  cloud: async (input) => {
    const { delivery } = await createStudioCoordinationService({ homeDir: input.homeDir }).requestGenerationPreviews({
      ...input.notification,
      operationId: input.notification.operationId ?? createStudioOperationId(),
    });
    return { status: delivery };
  },
};

/** Tells Studio which of a project's resources changed, so its open tabs read them again. */
export async function notifyStudioProjectResourcesChanged(
  input: StudioNotificationInput<StudioProjectResourcesChangedNotification>
): Promise<StudioNotificationDeliveryResult> {
  return await RESOURCE_CHANGE_NOTIFIERS[currentRenkuEdition()](input);
}

/** Hands generation previews to Studio, which shows them in a tab on their project now or once one opens it. */
export async function notifyStudioGenerationPreviews(
  input: StudioNotificationInput<StudioGenerationPreviewsNotification>
): Promise<StudioGenerationPreviewsDeliveryResult> {
  return await GENERATION_PREVIEW_NOTIFIERS[currentRenkuEdition()](input);
}

async function notifyRunningStudioOfResourceChanges(
  input: StudioNotificationInput<StudioProjectResourcesChangedNotification>
): Promise<StudioNotificationDeliveryResult> {
  const descriptor = await readStudioRuntimeDescriptor({
    homeDir: input.homeDir,
  });
  if (!descriptor || !isStudioRuntimeDescriptorUsable(descriptor, input.now)) {
    return { status: 'notRunning' };
  }
  if (!descriptor.cliNotificationToken) {
    return { status: 'notConfigured' };
  }

  return postStudioNotification({
    serverUrl: descriptor.serverUrl,
    token: descriptor.cliNotificationToken,
    path: '/studio-api/studio/events/project-resources-changed',
    body: input.notification,
    requestTimeoutMs:
      input.requestTimeoutMs ?? DEFAULT_STUDIO_NOTIFICATION_REQUEST_TIMEOUT_MS,
    readAccepted: async () => ({ status: 'delivered' }),
  });
}

async function notifyRunningStudioOfGenerationPreviews(
  input: StudioNotificationInput<StudioGenerationPreviewsNotification>
): Promise<StudioGenerationPreviewsDeliveryResult> {
  const descriptor = await readStudioRuntimeDescriptor({
    homeDir: input.homeDir,
  });
  if (!descriptor || !isStudioRuntimeDescriptorUsable(descriptor, input.now)) {
    return { status: 'notRunning' };
  }
  if (!descriptor.cliNotificationToken) {
    return { status: 'notConfigured' };
  }

  return postStudioNotification({
    serverUrl: descriptor.serverUrl,
    token: descriptor.cliNotificationToken,
    path: '/studio-api/studio/events/generation-previews',
    body: input.notification,
    requestTimeoutMs:
      input.requestTimeoutMs ?? DEFAULT_STUDIO_NOTIFICATION_REQUEST_TIMEOUT_MS,
    readAccepted: readGenerationPreviewDelivery,
  });
}

/** Studio answers a preview request with `{ delivery }`; any other answer is a failed delivery. */
async function readGenerationPreviewDelivery(
  response: Response,
  serverUrl: string
): Promise<StudioGenerationPreviewsDeliveryResult> {
  const body = await response.json().catch(() => null) as { delivery?: unknown } | null;
  if (body?.delivery === 'delivered' || body?.delivery === 'waiting') {
    return { status: body.delivery };
  }
  return {
    status: 'deliveryFailed',
    serverUrl,
    detail: 'Studio accepted the preview request but did not say whether a tab shows it.',
  };
}

async function postStudioNotification<T>(input: {
  serverUrl: string;
  token: string;
  path: string;
  body: unknown;
  requestTimeoutMs: number;
  readAccepted: (response: Response, serverUrl: string) => Promise<T | StudioNotificationFailure>;
}): Promise<T | StudioNotificationFailure> {
  const started = performanceChannel.hasSubscribers ? performance.now() : undefined;
  let outcome = 'failure';
  try {
    let endpoint: URL;
    try {
      endpoint = new URL(input.path, input.serverUrl);
    } catch {
      return {
        status: 'deliveryFailed',
        serverUrl: input.serverUrl,
        detail: 'Studio runtime descriptor has an invalid server URL.',
      };
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(input.requestTimeoutMs),
        headers: {
          'Content-Type': 'application/json',
          'X-Renku-Studio-Notification-Token': input.token,
        },
        body: JSON.stringify(input.body),
      });
      if (response.ok) {
        outcome = 'success';
        return await input.readAccepted(response, input.serverUrl);
      }
      return {
        status: 'deliveryFailed',
        serverUrl: input.serverUrl,
        detail: await responseFailureDetail(response),
      };
    } catch (error) {
      return {
        status: 'deliveryFailed',
        serverUrl: input.serverUrl,
        detail: notificationRequestFailureDetail(error, input.requestTimeoutMs),
      };
    }
  } finally {
    if (started !== undefined) {
      performanceChannel.publish({ package: 'core', phase: 'studio-notification', durationMs: performance.now() - started, outcome });
    }
  }
}

function notificationRequestFailureDetail(
  error: unknown,
  requestTimeoutMs: number
): string {
  if (isAbortError(error)) {
    return `Studio notification request timed out after ${requestTimeoutMs}ms.`;
  }
  return error instanceof Error
    ? error.message
    : 'Studio notification request failed.';
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  );
}

async function responseFailureDetail(response: Response): Promise<string> {
  const text = await response.text();
  if (!text.trim()) {
    return `Studio server returned HTTP ${response.status}.`;
  }
  return `Studio server returned HTTP ${response.status}: ${text}`;
}
