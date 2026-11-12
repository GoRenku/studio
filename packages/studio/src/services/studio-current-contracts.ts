import type {
  MediaGenerationPreviewResource,
  StudioSelection,
} from '@gorenku/studio-core/client';

export interface StudioProjectRef {
  name: string;
  id: string;
  storageRoot: string;
}

export type StudioBrowserSessionActivityKind =
  | 'focused'
  | 'visible'
  | 'heartbeat';

export type StudioFocus =
  | { screen: 'projectLibrary' }
  | { screen: 'movieStudio'; selection: StudioSelection };

export interface StudioEventBase {
  id: string;
  createdAt: string;
  type: string;
}

export interface StudioFocusRequestedEvent extends StudioEventBase {
  type: 'studio.focusRequested';
  projectRef?: StudioProjectRef;
  focus: StudioFocus;
  refresh?: {
    project?: boolean;
    library?: boolean;
  };
}

export interface StudioPendingRequest {
  eventId: string;
  projectRef?: StudioProjectRef;
  focus: StudioFocus;
  refresh?: {
    project?: boolean;
    library?: boolean;
  };
  createdAt: string;
}

export interface StudioProjectRefreshRequestedEvent extends StudioEventBase {
  type: 'studio.projectRefreshRequested';
  projectRef: StudioProjectRef;
  surface: 'projectInformation' | 'projectLibrary';
}

export interface StudioProjectResourcesChangedEvent extends StudioEventBase {
  type: 'studio.projectResourcesChanged';
  projectRef: StudioProjectRef;
  resourceKeys: string[];
}

export interface GenerationPreviewsResourceRequestedEvent extends StudioEventBase {
  type: 'studio.generationPreviewsRequested';
  projectRef: StudioProjectRef;
  previews: MediaGenerationPreviewResource[];
}

export type StudioEvent =
  | StudioFocusRequestedEvent
  | StudioProjectRefreshRequestedEvent
  | StudioProjectResourcesChangedEvent
  | GenerationPreviewsResourceRequestedEvent
  | StudioEventBase;

export interface StudioEventsResponse {
  events: StudioEvent[];
  nextCursor: string;
  warnings: unknown[];
  /** The poll's cursor was past the end of the event store; continue from nextCursor. */
  resetCursor: boolean;
}

/** The project's preview requests no tab has shown yet, with their previews merged. */
export interface WaitingGenerationPreviewsResponse {
  requestEventIds: string[];
  previews: MediaGenerationPreviewResource[];
}

export interface StudioCurrentResponse {
  studio: {
    running: boolean;
    url: string | null;
  };
  project: {
    name: string;
    id: string;
    title: string;
  } | null;
  selection: StudioSelection | null;
  context: unknown | null;
  pendingRequest: StudioPendingRequest | null;
  warnings: unknown[];
}

export type StudioFocusRequestValidationResponse =
  | {
      valid: true;
    }
  | {
      valid: false;
      reason: 'selectionNotFound' | 'unsupportedSelection';
      diagnostics: unknown[];
    };

declare global {
  interface Window {
    __RENKU_STUDIO_BOOTSTRAP__?: {
      studioApiToken?: string;
      edition?: 'local' | 'cloud';
    };
  }
}
