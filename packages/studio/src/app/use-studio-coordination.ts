import { useEffect, useRef, useState } from 'react';
import { STUDIO_FDX_EXPORT_RESOURCE_KEY, type StudioBrowserEngagement, type StudioSelection } from '@gorenku/studio-core/client';
import type { ProjectSession } from '@/app/use-project-session';
import type { ProjectShellWithHttp } from '@/services/studio-project-contracts';
import {
  readStudioCurrent,
  readWaitingGenerationPreviews,
  reportStudioFocusRequestFailed,
  validateStudioFocusRequest,
} from '@/services/studio-events-api';
import { openStudioConnection, type StudioConnection } from '@/services/studio-connection';
import type {
  StudioBrowserPresence,
  StudioConnectionEventsMessage,
  StudioEvent,
  StudioFocusRequestedEvent,
  GenerationPreviewsResourceRequestedEvent,
  StudioPendingRequest,
  StudioProjectRef,
} from '@/services/studio-current-contracts';
import {
  matchesProjectLibraryResource,
  matchesProjectShellResource,
} from '@/hooks/use-studio-resource-refresh';
import type { GenerationPreviewsRequest } from '@/features/media-generation-request/media-generation-preview-dialog-host';

const BROWSER_SESSION_KEY = 'renku.studio.browserSessionId';

export interface StudioCoordinationSelection {
  selection: StudioSelection;
}

export interface StudioCoordination {
  /** True after repeated failures to reach the Studio server over the tab's connection. */
  liveUpdatesUnavailable: boolean;
}

/**
 * Keeps this tab's Studio connection: applies the events it receives,
 * reports what the tab shows when that changes, and checks for a pending
 * focus request and waiting previews once the tab is connected.
 */
export function useStudioCoordination(input: {
  projectSession: ProjectSession;
  studioSelection: StudioCoordinationSelection | null;
}): StudioCoordination {
  const { projectSession, studioSelection } = input;
  const [browserSessionId] = useState(readBrowserSessionId);
  const [liveUpdatesUnavailable, setLiveUpdatesUnavailable] = useState(false);
  const [isEventCursorReady, setIsEventCursorReady] = useState(false);
  // Counts first connections and reconnections that start from the end of the event log.
  const [eventConnectionVersion, setEventConnectionVersion] = useState(0);
  const connectionRef = useRef<StudioConnection | null>(null);
  const hasCheckedStartupPendingRequestRef = useRef(false);
  const eventBatchesRef = useRef<Promise<void>>(Promise.resolve());
  const focusRequestInProgressRef = useRef<string | null>(null);
  const appliedRequestIdRef = useRef<string | null>(null);
  const appliedFocusRequestIdsRef = useRef<Set<string>>(new Set());
  const lastReportedFocusKeyRef = useRef<string | null>(null);
  const [focusReportVersion, setFocusReportVersion] = useState(0);
  const projectSessionRef = useRef(projectSession);
  const currentProjectRef = useRef<ProjectShellWithHttp | null>(projectSession.project);
  const selection = studioSelection?.selection ?? null;
  const currentSelectionRef = useRef<StudioSelection | null>(selection);
  const requestFocusReportRef = useRef(() => {
    setFocusReportVersion((version) => version + 1);
  });

  useEffect(() => {
    projectSessionRef.current = projectSession;
    currentProjectRef.current = projectSession.project;
  }, [projectSession]);

  useEffect(() => {
    currentSelectionRef.current = selection;
  }, [selection]);

  const isLoadingProjectRoute = projectSession.isLoadingProjectRoute;
  useEffect(() => {
    // The tab connects once it knows what it shows.
    if (isLoadingProjectRoute || connectionRef.current) {
      return;
    }
    const onEvents = (message: StudioConnectionEventsMessage) => {
      if (message.resetCursor) {
        setIsEventCursorReady(true);
        setEventConnectionVersion((version) => version + 1);
        // Changes made while the tab was away are not replayed; the FDX update check asks again.
        const project = currentProjectRef.current;
        if (project) {
          publishChangedResources({ projectRef: toProjectRef(project), resourceKeys: [STUDIO_FDX_EXPORT_RESOURCE_KEY] });
        }
        return;
      }
      // Batches apply one after another, in the order they arrived.
      eventBatchesRef.current = eventBatchesRef.current.then(() => applyStudioEventBatch({
        events: message.events,
        browserSessionId,
        projectSessionRef,
        currentProjectRef,
        focusRequestInProgressRef,
        appliedRequestIdRef,
        appliedFocusRequestIdsRef,
        requestFocusReportRef,
      })).catch(() => {
        // A failed refresh or focus request leaves the tab as it was; later events still apply.
      });
    };
    const connection = openStudioConnection({
      browserSessionId,
      readPresence: () => readPresence(currentProjectRef.current, currentSelectionRef.current),
      onEvents,
      onUnavailableChange: setLiveUpdatesUnavailable,
      onReloadRequired: () => window.location.reload(),
    });
    connectionRef.current = connection;
    lastReportedFocusKeyRef.current = focusKeyOf(currentProjectRef.current, currentSelectionRef.current);
  }, [browserSessionId, isLoadingProjectRoute]);

  // The connection lives as long as the app: route loads within it keep it open.
  useEffect(() => () => {
    connectionRef.current?.close();
    connectionRef.current = null;
  }, []);

  useEffect(() => {
    const reportEngagement = () => {
      connectionRef.current?.reportPresence({
        engaged: document.hasFocus() && document.visibilityState === 'visible',
      });
    };
    window.addEventListener('focus', reportEngagement);
    window.addEventListener('blur', reportEngagement);
    document.addEventListener('visibilitychange', reportEngagement);
    return () => {
      window.removeEventListener('focus', reportEngagement);
      window.removeEventListener('blur', reportEngagement);
      document.removeEventListener('visibilitychange', reportEngagement);
    };
  }, []);

  // Previews requested while no tab was on this project show once this tab
  // connects or opens the project.
  const currentProjectId = projectSession.project?.project.id ?? null;
  useEffect(() => {
    const project = currentProjectRef.current;
    if (!isEventCursorReady || !project || project.project.id !== currentProjectId) {
      return;
    }
    void showWaitingGenerationPreviews({
      projectRef: toProjectRef(project),
      browserSessionId,
    }).catch(() => {
      // Waiting previews stay waiting and are asked for again on the next connection.
    });
  }, [browserSessionId, currentProjectId, eventConnectionVersion, isEventCursorReady]);

  useEffect(() => {
    if (
      !isEventCursorReady ||
      projectSession.isLoadingProjectRoute ||
      hasCheckedStartupPendingRequestRef.current
    ) {
      return;
    }

    hasCheckedStartupPendingRequestRef.current = true;
    void applyStartupPendingFocusRequest({
      browserSessionId,
      projectSessionRef,
      currentProjectRef,
      focusRequestInProgressRef,
      appliedRequestIdRef,
      appliedFocusRequestIdsRef,
      requestFocusReportRef,
    }).catch(() => {
      // A pending request that cannot be applied stays for the agent to see as unresolved.
    });
  }, [browserSessionId, isEventCursorReady, projectSession.isLoadingProjectRoute]);

  useEffect(() => {
    if (projectSession.isLoadingProjectRoute || focusRequestInProgressRef.current) {
      return;
    }
    const focusKey = focusKeyOf(projectSession.project, selection);
    const appliedRequestId = appliedRequestIdRef.current ?? undefined;
    if (!appliedRequestId && lastReportedFocusKeyRef.current === focusKey) {
      return;
    }
    appliedRequestIdRef.current = null;
    lastReportedFocusKeyRef.current = focusKey;
    // A selection the person changed in a focused tab, or one an agent's focus request applied.
    connectionRef.current?.reportPresence({
      engaged: appliedRequestId !== undefined || document.hasFocus(),
      appliedRequestId,
    });
  }, [
    projectSession.isLoadingProjectRoute,
    selection,
    projectSession.project,
    focusReportVersion,
  ]);

  return { liveUpdatesUnavailable };
}

function readPresence(project: ProjectShellWithHttp | null, selection: StudioSelection | null): StudioBrowserPresence {
  return project && selection
    ? { projectRef: toProjectRef(project), focus: { screen: 'movieStudio', selection }, engagement: readEngagement() }
    : { focus: { screen: 'projectLibrary' }, engagement: readEngagement() };
}

function focusKeyOf(project: ProjectShellWithHttp | null, selection: StudioSelection | null): string {
  return project && selection ? `movieStudio:${project.project.id}:${JSON.stringify(selection)}` : 'projectLibrary';
}

interface StudioCoordinationRefs {
  projectSessionRef: { current: ProjectSession };
  currentProjectRef: { current: ProjectShellWithHttp | null };
  focusRequestInProgressRef: { current: string | null };
  appliedRequestIdRef: { current: string | null };
  appliedFocusRequestIdsRef: { current: Set<string> };
  requestFocusReportRef: { current: () => void };
}

async function applyStudioEventBatch(input: {
  events: StudioEvent[];
  browserSessionId: string;
} & StudioCoordinationRefs): Promise<void> {
  const latestFocusRequest = latestFocusRequestIn(
    input.events,
    input.appliedFocusRequestIdsRef.current
  );
  const refreshedProjectIds = new Set<string>();

  for (const event of input.events) {
    if (event.type === 'studio.projectRefreshRequested') {
      const refreshEvent = event as {
        projectRef: StudioProjectRef;
        surface?: string;
      };
      if (refreshEvent.surface === 'projectLibrary') {
        await input.projectSessionRef.current.refreshProjectLibrary();
      }
      if (
        input.currentProjectRef.current?.project.id ===
        refreshEvent.projectRef.id
      ) {
        const project = await input.projectSessionRef.current.refreshProject(
          refreshEvent.projectRef.name
        );
        input.currentProjectRef.current = project;
        refreshedProjectIds.add(refreshEvent.projectRef.id);
      }
    }

    if (event.type === 'studio.projectResourcesChanged') {
      const resourceEvent = event as {
        projectRef: StudioProjectRef;
        resourceKeys: string[];
      };
      if (matchesProjectLibraryResource(resourceEvent.resourceKeys)) {
        await input.projectSessionRef.current.refreshProjectLibrary();
      }
      if (
        input.currentProjectRef.current?.project.id ===
        resourceEvent.projectRef.id
      ) {
        publishChangedResources(resourceEvent);
        if (matchesProjectShellResource(resourceEvent.resourceKeys)) {
          const project = await input.projectSessionRef.current.refreshProject(
            resourceEvent.projectRef.name
          );
          input.currentProjectRef.current = project;
          refreshedProjectIds.add(resourceEvent.projectRef.id);
        }
      }
    }

    if (event.type === 'studio.generationPreviewsRequested') {
      const previewEvent = event as GenerationPreviewsResourceRequestedEvent;
      if (
        input.currentProjectRef.current?.project.id ===
        previewEvent.projectRef.id
      ) {
        publishGenerationPreviews({
          projectRef: previewEvent.projectRef,
          previews: previewEvent.previews,
          requestEventIds: [previewEvent.id],
          browserSessionId: input.browserSessionId,
        });
      }
    }

    if (
      event.type === 'studio.focusRequested' &&
      event.id === latestFocusRequest?.id
    ) {
      await applyFocusRequest({
        event: event as StudioFocusRequestedEvent,
        browserSessionId: input.browserSessionId,
        projectSessionRef: input.projectSessionRef,
        currentProjectRef: input.currentProjectRef,
        focusRequestInProgressRef: input.focusRequestInProgressRef,
        appliedRequestIdRef: input.appliedRequestIdRef,
        appliedFocusRequestIdsRef: input.appliedFocusRequestIdsRef,
        requestFocusReportRef: input.requestFocusReportRef,
        refreshedProjectIds,
      });
    }
  }
}

async function showWaitingGenerationPreviews(input: {
  projectRef: StudioProjectRef;
  browserSessionId: string;
}): Promise<void> {
  const waiting = await readWaitingGenerationPreviews(input.projectRef.id);
  if (waiting.requestEventIds.length === 0) {
    return;
  }
  publishGenerationPreviews({ ...input, ...waiting });
}

function publishGenerationPreviews(input: Omit<GenerationPreviewsRequest, 'projectName' | 'eventId'>): void {
  const detail: GenerationPreviewsRequest = {
    ...input,
    projectName: input.projectRef.name,
    eventId: input.requestEventIds.at(-1)!,
  };
  window.dispatchEvent(
    new CustomEvent('renku:generation-preview-requested', { detail })
  );
}

function publishChangedResources(event: {
  projectRef: StudioProjectRef;
  resourceKeys: string[];
}): void {
  window.dispatchEvent(
    new CustomEvent('renku:studio-resource-changed', {
      detail: {
        projectName: event.projectRef.name,
        resourceKeys: event.resourceKeys,
      },
    })
  );
}

function latestFocusRequestIn(
  events: StudioEvent[],
  appliedFocusRequestIds: Set<string>
): StudioFocusRequestedEvent | null {
  let latestFocusRequest: StudioFocusRequestedEvent | null = null;
  for (const event of events) {
    if (
      event.type === 'studio.focusRequested' &&
      !appliedFocusRequestIds.has(event.id)
    ) {
      latestFocusRequest = event as StudioFocusRequestedEvent;
    }
  }
  return latestFocusRequest;
}

async function applyFocusRequest(input: {
  event: StudioFocusRequestedEvent;
  browserSessionId: string;
  refreshedProjectIds?: Set<string>;
} & StudioCoordinationRefs): Promise<void> {
  input.focusRequestInProgressRef.current = input.event.id;
  try {
    if (input.event.focus.screen === 'projectLibrary') {
      input.appliedRequestIdRef.current = input.event.id;
      input.appliedFocusRequestIdsRef.current.add(input.event.id);
      input.currentProjectRef.current = null;
      input.projectSessionRef.current.returnToProjectLibrary();
      return;
    }

    let project = input.currentProjectRef.current;
    if (!input.event.projectRef) {
      await reportStudioFocusRequestFailed({
        browserSessionId: input.browserSessionId,
        requestEventId: input.event.id,
        reason: 'projectRefMismatch',
        diagnostics: [],
      });
      return;
    }

    if (project?.project.id !== input.event.projectRef.id) {
      project = await input.projectSessionRef.current.navigateToProject(
        input.event.projectRef.name
      );
      input.currentProjectRef.current = project;
      if (!project) {
        await reportStudioFocusRequestFailed({
          browserSessionId: input.browserSessionId,
          requestEventId: input.event.id,
          reason: 'projectNotFound',
          diagnostics: [],
        });
        return;
      }
    }

    if (
      input.event.refresh?.project &&
      !input.refreshedProjectIds?.has(input.event.projectRef.id)
    ) {
      project = await input.projectSessionRef.current.refreshProject(
        input.event.projectRef.name
      );
      input.currentProjectRef.current = project;
    }
    if (project.project.id !== input.event.projectRef.id) {
      await reportStudioFocusRequestFailed({
        browserSessionId: input.browserSessionId,
        requestEventId: input.event.id,
        reason: 'projectRefMismatch',
        diagnostics: [],
      });
      return;
    }
    if (input.event.refresh?.library) {
      await input.projectSessionRef.current.refreshProjectLibrary();
    }
    const validation = await validateStudioFocusRequest({
      projectName: project.project.projectName,
      focus: input.event.focus,
    });
    if (!validation.valid) {
      await reportStudioFocusRequestFailed({
        browserSessionId: input.browserSessionId,
        requestEventId: input.event.id,
        reason: validation.reason,
        diagnostics: validation.diagnostics,
      });
      return;
    }
    input.appliedRequestIdRef.current = input.event.id;
    input.appliedFocusRequestIdsRef.current.add(input.event.id);
    await input.projectSessionRef.current.navigateToStudioSelectionRoute(
      input.event.focus.selection,
      { projectName: project.project.projectName }
    );
  } catch {
    await reportStudioFocusRequestFailed({
      browserSessionId: input.browserSessionId,
      requestEventId: input.event.id,
      reason: 'selectionNotFound',
      diagnostics: [],
    });
  } finally {
    if (input.focusRequestInProgressRef.current === input.event.id) {
      input.focusRequestInProgressRef.current = null;
    }
    if (input.appliedRequestIdRef.current === input.event.id) {
      input.requestFocusReportRef.current();
    }
  }
}

async function applyStartupPendingFocusRequest(input: {
  browserSessionId: string;
} & StudioCoordinationRefs): Promise<void> {
  const current = await readStudioCurrent();
  if (!current.pendingRequest) {
    return;
  }
  await applyFocusRequest({
    ...input,
    event: pendingRequestToFocusRequestedEvent(current.pendingRequest),
  });
}

function pendingRequestToFocusRequestedEvent(
  pendingRequest: StudioPendingRequest
): StudioFocusRequestedEvent {
  return {
    id: pendingRequest.eventId,
    type: 'studio.focusRequested',
    createdAt: pendingRequest.createdAt,
    projectRef: pendingRequest.projectRef,
    focus: pendingRequest.focus,
    refresh: pendingRequest.refresh,
  };
}

function readBrowserSessionId(): string {
  const existing = window.sessionStorage.getItem(BROWSER_SESSION_KEY);
  if (existing) {
    return existing;
  }
  const browserSessionId = `studio_browser_${crypto.randomUUID()}`;
  window.sessionStorage.setItem(BROWSER_SESSION_KEY, browserSessionId);
  return browserSessionId;
}

function readEngagement(): StudioBrowserEngagement {
  if (document.hasFocus()) {
    return 'focused';
  }
  return document.visibilityState === 'visible' ? 'visible' : 'hidden';
}

function toProjectRef(project: ProjectShellWithHttp): StudioProjectRef {
  return {
    name: project.project.projectName,
    id: project.project.id,
    storageRoot: project.storageRoot,
  };
}
