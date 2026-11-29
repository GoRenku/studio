import { resolveRenkuStorageRoot, type RenkuConfigPathOptions } from '../config/index.js';
import { createProjectDataService } from '../project-data-service.js';
import type { DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type {
  ScenePanelTab,
  StudioSelection,
} from '../../client/index.js';
import {
  findCurrentStudioBrowserSession,
  findLiveMovieStudioFocus,
  type StudioBrowserSession,
} from './browser-sessions.js';
import { studioCoordinationWarning } from './errors.js';
import { isStudioRuntimeDescriptorUsable, readStudioRuntimeDescriptor } from './runtime-descriptor.js';
import { resolveStudioSelectionForProject } from './focus-validation.js';
import { readStudioUrl } from './studio-url.js';
import type {
  StudioCurrent,
  StudioCurrentContext,
  StudioEvent,
  StudioFocusRequestedEvent,
  StudioProjectRef,
} from './events.js';

const FOCUS_REQUEST_STALE_AFTER_MS = 5 * 60_000;

export interface ProjectStudioCurrentInput extends RenkuConfigPathOptions {
  events: StudioEvent[];
  sessions: StudioBrowserSession[];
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
  const appliedRequests = new Set<string>();
  const failedRequests = new Set<string>();
  let latestFocusRequest: StudioFocusRequestedEvent | null = null;

  for (const event of input.events) {
    if (event.type === 'studio.focusRequestApplied') {
      appliedRequests.add(event.requestEventId);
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

  const running = runtimeActive || findCurrentStudioBrowserSession(input.sessions, now) !== null;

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

  const movieStudioFocus = findLiveMovieStudioFocus(input.sessions, now);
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
