import { resolveRenkuStorageRoot, type RenkuConfigPathOptions } from '../config/index.js';
import { createProjectDataService } from '../project-data-service.js';
import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type {
  ScenePanelTab,
  StudioSelection,
} from '../../client/index.js';
import { studioCoordinationWarning } from './errors.js';
import { isStudioRuntimeDescriptorUsable, readStudioRuntimeDescriptor } from './runtime-descriptor.js';
import { resolveStudioSelectionForProject } from './focus-validation.js';
import { isLiveBrowserSessionActivity, recordBrowserSessionActivity } from './browser-session-activity.js';
import { readStudioUrl } from './studio-url.js';
import type {
  StudioBrowserSessionActiveEvent,
  StudioCurrent,
  StudioCurrentContext,
  StudioEvent,
  StudioFocus,
  StudioFocusRequestedEvent,
  StudioProjectRef,
} from './events.js';

const FOCUS_REQUEST_STALE_AFTER_MS = 5 * 60_000;

export interface ProjectStudioCurrentInput extends RenkuConfigPathOptions {
  events: StudioEvent[];
  warnings: StudioCurrent['warnings'];
  now?: Date;
}

export async function projectStudioCurrent(
  input: ProjectStudioCurrentInput
): Promise<StudioCurrent> {
  const now = input.now ?? new Date();
  const runtime = await readStudioRuntimeDescriptor(input);
  const runtimeActive = Boolean(
    runtime && isStudioRuntimeDescriptorUsable(runtime, now)
  );
  const sessions = collectStudioSessions(input.events);
  const appliedRequests = new Set<string>();
  const failedRequests = new Set<string>();
  let latestFocusRequest: StudioFocusRequestedEvent | null = null;

  for (const event of input.events) {
    if (event.type === 'studio.focusChanged' && event.appliedRequestId) {
      appliedRequests.add(event.appliedRequestId);
    }
    if (event.type === 'studio.focusRequestFailed') {
      failedRequests.add(event.requestEventId);
    }
    if (event.type === 'studio.focusRequested') {
      latestFocusRequest = event;
    }
  }

  const latestFocusRequestIsResolved = latestFocusRequest
    ? appliedRequests.has(latestFocusRequest.id) ||
      failedRequests.has(latestFocusRequest.id)
    : false;
  const latestFocusRequestIsFresh = latestFocusRequest
    ? now.getTime() - Date.parse(latestFocusRequest.createdAt) <=
      FOCUS_REQUEST_STALE_AFTER_MS
    : false;
  const latestPendingRequest =
    latestFocusRequest &&
    !latestFocusRequestIsResolved &&
    latestFocusRequestIsFresh
      ? latestFocusRequest
      : null;
  const latestStaleRequest =
    latestFocusRequest &&
    !latestFocusRequestIsResolved &&
    !latestFocusRequestIsFresh
      ? latestFocusRequest
      : null;

  const warnings = [...input.warnings];
  if (!latestPendingRequest && latestStaleRequest) {
    warnings.push(
      studioCoordinationWarning(
        'STUDIO_COORDINATION020',
        'A previous Studio focus request was ignored because it is stale.',
        ['pendingRequest'],
        'Ask the user which project or selection they want to target.'
      )
    );
  }

  const currentSessionId = findMostRecentLiveSessionId(sessions.activity, now);
  const running = runtimeActive || currentSessionId !== null;

  const base: StudioCurrent = {
    studio: {
      running,
      url: readStudioUrl(runtimeActive ? runtime : null),
    },
    project: null,
    selection: null,
    context: null,
    pendingRequest: latestPendingRequest
      ? {
          eventId: latestPendingRequest.id,
          projectRef: latestPendingRequest.projectRef,
          focus: latestPendingRequest.focus,
          refresh: latestPendingRequest.refresh,
          createdAt: latestPendingRequest.createdAt,
        }
      : null,
    warnings,
  };

  if (!running) {
    return base;
  }

  const movieStudioFocus = findMovieStudioFocus(sessions, now);
  if (!movieStudioFocus) {
    return base;
  }

  const enriched = await enrichMovieStudioFocus(
    movieStudioFocus.projectRef,
    movieStudioFocus.selection,
    input
  );
  return {
    ...base,
    project: enriched.project,
    selection: movieStudioFocus.selection,
    context: enriched.context,
    warnings: [...base.warnings, ...enriched.warnings],
  };
}

/** The Project and selection a live Studio tab shows in Movie Studio. */
export interface LiveMovieStudioFocus {
  projectRef: StudioProjectRef;
  selection: StudioSelection;
}

/**
 * The Movie Studio focus of the live Studio tab the person engaged last,
 * which projectStudioCurrent describes by opening its Project; null when no
 * live tab shows a Project in Movie Studio.
 */
export function findLiveMovieStudioFocus(
  events: StudioEvent[],
  now: Date
): LiveMovieStudioFocus | null {
  return findMovieStudioFocus(collectStudioSessions(events), now);
}

interface StudioSessionFocusCandidate {
  browserSessionId: string;
  createdAt: string;
  focus: StudioFocus;
  projectRef?: StudioProjectRef;
  activityKind?: StudioBrowserSessionActiveEvent['activityKind'];
}

/** Each Studio tab's latest activity, and the focus each one reported last. */
interface StudioSessions {
  activity: Map<string, StudioBrowserSessionActiveEvent>;
  focus: Map<string, StudioSessionFocusCandidate>;
}

function collectStudioSessions(events: StudioEvent[]): StudioSessions {
  const activity = new Map<string, StudioBrowserSessionActiveEvent>();
  const focus = new Map<string, StudioSessionFocusCandidate>();
  for (const event of events) {
    recordBrowserSessionActivity(activity, event);
    if (event.type === 'studio.browserSessionActive') {
      const existingFocus = focus.get(event.browserSessionId);
      // Passive activity proves liveness without changing which session the user engaged last.
      if (
        event.focus &&
        (!existingFocus || event.activityKind === 'focused')
      ) {
        focus.set(event.browserSessionId, {
          browserSessionId: event.browserSessionId,
          createdAt: event.createdAt,
          focus: event.focus,
          projectRef: event.projectRef,
          activityKind: event.activityKind,
        });
      }
    }
    if (event.type === 'studio.focusChanged') {
      const browserSessionId = event.source.kind === 'studio'
        ? event.source.browserSessionId
        : undefined;
      if (browserSessionId) {
        focus.set(browserSessionId, {
          browserSessionId,
          createdAt: event.createdAt,
          focus: event.focus,
          projectRef: event.projectRef,
          activityKind: 'focused',
        });
      }
    }
  }
  return { activity, focus };
}

function findMovieStudioFocus(
  sessions: StudioSessions,
  now: Date
): LiveMovieStudioFocus | null {
  if (!findMostRecentLiveSessionId(sessions.activity, now)) {
    return null;
  }
  const currentFocus = findCurrentLiveSessionFocus({
    activity: sessions.activity,
    focus: sessions.focus,
    now,
  });
  if (
    !currentFocus ||
    currentFocus.focus.screen !== 'movieStudio' ||
    !currentFocus.projectRef
  ) {
    return null;
  }
  return { projectRef: currentFocus.projectRef, selection: currentFocus.focus.selection };
}

function findMostRecentLiveSessionId(
  activity: Map<string, StudioBrowserSessionActiveEvent>,
  now: Date
): string | null {
  let result: StudioBrowserSessionActiveEvent | null = null;
  for (const event of activity.values()) {
    if (!isLiveBrowserSessionActivity(event, now)) {
      continue;
    }
    if (!result || Date.parse(event.createdAt) >= Date.parse(result.createdAt)) {
      result = event;
    }
  }
  return result?.browserSessionId ?? null;
}

function findCurrentLiveSessionFocus(input: {
  activity: Map<string, StudioBrowserSessionActiveEvent>;
  focus: Map<string, StudioSessionFocusCandidate>;
  now: Date;
}): StudioSessionFocusCandidate | null {
  let result: StudioSessionFocusCandidate | null = null;
  for (const candidate of input.focus.values()) {
    const activity = input.activity.get(candidate.browserSessionId);
    if (!activity || !isLiveBrowserSessionActivity(activity, input.now)) {
      continue;
    }
    if (
      !result ||
      compareSessionFocusCandidates({
        left: candidate,
        right: result,
        activity: input.activity,
      }) >= 0
    ) {
      result = candidate;
    }
  }
  return result;
}

function compareSessionFocusCandidates(input: {
  left: StudioSessionFocusCandidate;
  right: StudioSessionFocusCandidate;
  activity: Map<string, StudioBrowserSessionActiveEvent>;
}): number {
  const leftActivity = input.activity.get(input.left.browserSessionId);
  const rightActivity = input.activity.get(input.right.browserSessionId);
  const activityRankDiff =
    activityKindRank(input.left.activityKind) -
    activityKindRank(input.right.activityKind);
  if (activityRankDiff !== 0) {
    return activityRankDiff;
  }
  const focusTimeDiff =
    Date.parse(input.left.createdAt) - Date.parse(input.right.createdAt);
  if (focusTimeDiff !== 0) {
    return focusTimeDiff;
  }
  return (
    Date.parse(leftActivity?.createdAt ?? input.left.createdAt) -
    Date.parse(rightActivity?.createdAt ?? input.right.createdAt)
  );
}

function activityKindRank(
  activityKind: StudioBrowserSessionActiveEvent['activityKind']
): number {
  if (activityKind === 'focused') {
    return 3;
  }
  if (activityKind === 'visible') {
    return 2;
  }
  if (activityKind === 'heartbeat') {
    return 1;
  }
  return 0;
}

async function enrichMovieStudioFocus(
  projectRef: StudioProjectRef,
  selection: StudioSelection,
  options: RenkuConfigPathOptions
) {
  const warnings: DiagnosticIssue[] = [];
  const storageRoot = await resolveRenkuStorageRoot(options);
  if (storageRoot !== projectRef.storageRoot) {
    warnings.push(
      studioCoordinationWarning(
        'STUDIO_COORDINATION011',
        'Current project reference no longer matches the configured storage root.',
        ['project'],
        'Select the project again before acting on this Studio context.'
      )
    );
    return { project: null, context: null, warnings };
  }
  const projectData = createProjectDataService();
  const project = await projectData.readProjectShell({
    projectName: projectRef.name,
    homeDir: options.homeDir,
  });
  if (project.project.id !== projectRef.id) {
    warnings.push(
      studioCoordinationWarning(
        'STUDIO_COORDINATION012',
        'Current project reference no longer matches the project database.',
        ['project'],
        'Select the project again before acting on this Studio context.'
      )
    );
    return { project: null, context: null, warnings };
  }

  const resolution = resolveStudioSelectionForProject(project, selection);
  let context: StudioCurrentContext | null = resolution.ok ? resolution.context : null;
  if (resolution.ok && context?.kind === 'scene') {
    const enriched = await enrichSceneBeatFocusContext({
      projectData,
      projectName: project.project.projectName,
      selection,
      context,
      options,
    });
    context = enriched.context;
    warnings.push(...enriched.warnings);
  }
  return {
    project: {
      name: project.project.projectName,
      id: project.project.id,
      title: project.project.title,
    },
    context,
    warnings: resolution.ok ? warnings : [...warnings, ...resolution.diagnostics],
  };
}

async function enrichSceneBeatFocusContext(input: {
  projectData: ReturnType<typeof createProjectDataService>;
  projectName: string;
  selection: StudioSelection;
  context: Extract<StudioCurrentContext, { kind: 'scene' }>;
  options: RenkuConfigPathOptions;
}): Promise<{
  context: Extract<StudioCurrentContext, { kind: 'scene' }>;
  warnings: DiagnosticIssue[];
}> {
  if (input.selection.type !== 'scene') {
    return { context: input.context, warnings: [] };
  }
  const context = { ...input.context, sceneTab: sceneTabLabel(input.selection.sceneTab ?? 'narrative') };
  if (!input.selection.previsRevisionId) {
    return { context, warnings: [] };
  }
  const previs = await input.projectData.readStudioSelectionContext({
    projectName: input.projectName,
    selection: input.selection,
    homeDir: input.options.homeDir,
  });
  const previsVideo = previs.valid && previs.context.surface === 'scene' ? previs.context.previsVideo : undefined;
  return previsVideo
    ? { context: { ...context, previsVideo }, warnings: [] }
    : {
      context,
      warnings: [studioCoordinationWarning(
        'STUDIO_COORDINATION042',
        'The Previs revision or video Studio reports is not in this project.',
        ['selection', 'previsRevisionId'],
        'Reload the Previs tab in Studio, or choose the video again.',
      )],
    };
}

function sceneTabLabel(tab: ScenePanelTab) {
  return {
    id: tab,
    label:
      tab === 'beats'
        ? 'Beats'
        : tab === 'shotPlans'
          ? 'Shot Plans'
          : tab === 'generations'
            ? 'Generations'
          : 'Narrative',
  };
}
