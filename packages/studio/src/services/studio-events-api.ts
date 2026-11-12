import { readStudioApiToken, studioApiFetch } from './studio-api-fetch';
import { readStudioApiError } from './studio-api-errors';
import type {
  StudioBrowserSessionActivityKind,
  StudioCurrentResponse,
  StudioEventsResponse,
  StudioFocus,
  StudioFocusRequestValidationResponse,
  StudioProjectRef,
  WaitingGenerationPreviewsResponse,
} from './studio-current-contracts';

export async function readStudioEvents(after?: string): Promise<StudioEventsResponse> {
  const params = after ? `?after=${encodeURIComponent(after)}` : '';
  const response = await studioApiFetch(`/studio-api/studio/events${params}`);
  if (!response.ok) {
    throw await readStudioApiError(response);
  }
  return (await response.json()) as StudioEventsResponse;
}

export async function readStudioCurrent(): Promise<StudioCurrentResponse> {
  const response = await studioApiFetch('/studio-api/studio/events/current');
  if (!response.ok) {
    throw await readStudioApiError(response);
  }
  return (await response.json()) as StudioCurrentResponse;
}

export async function readWaitingGenerationPreviews(projectId: string): Promise<WaitingGenerationPreviewsResponse> {
  const response = await studioApiFetch(
    `/studio-api/studio/events/generation-previews/waiting?projectId=${encodeURIComponent(projectId)}`
  );
  if (!response.ok) {
    throw await readStudioApiError(response);
  }
  return (await response.json()) as WaitingGenerationPreviewsResponse;
}

export async function reportGenerationPreviewsShown(input: {
  browserSessionId: string;
  projectRef: StudioProjectRef;
  requestEventIds: string[];
}): Promise<void> {
  await postStudioEvent('/studio-api/studio/events/generation-previews/shown', input);
}

export async function reportBrowserSessionActive(input: {
  browserSessionId: string;
  activityKind: StudioBrowserSessionActivityKind;
  projectRef?: StudioProjectRef;
  focus?: StudioFocus;
}): Promise<void> {
  await postStudioEvent('/studio-api/studio/events/browser-sessions/active', {
    ...input,
  });
}

export async function reportStudioFocusChanged(input: {
  browserSessionId: string;
  projectRef?: StudioProjectRef;
  focus: StudioFocus;
  appliedRequestId?: string;
}): Promise<void> {
  await postStudioEvent('/studio-api/studio/events/focus-changes', input);
}

export async function reportStudioFocusRequestFailed(input: {
  browserSessionId: string;
  requestEventId: string;
  reason:
    | 'projectNotFound'
    | 'projectRefMismatch'
    | 'selectionNotFound'
    | 'unsupportedSelection';
  diagnostics: unknown[];
}): Promise<void> {
  await postStudioEvent('/studio-api/studio/events/focus-failures', input);
}

export async function validateStudioFocusRequest(input: {
  projectName: string;
  focus: StudioFocus;
}): Promise<StudioFocusRequestValidationResponse> {
  const response = await studioApiFetch(
    '/studio-api/studio/events/focus-requests/validate',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Renku-Studio-Token': readStudioApiToken(),
      },
      body: JSON.stringify(input),
    }
  );
  if (!response.ok) {
    throw await readStudioApiError(response);
  }
  return (await response.json()) as StudioFocusRequestValidationResponse;
}

async function postStudioEvent(path: string, body: unknown): Promise<void> {
  const response = await studioApiFetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Renku-Studio-Token': readStudioApiToken(),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw await readStudioApiError(response);
  }
}
