import {
  createProjectDataService,
  createStudioCoordinationService,
  createStudioOperationId,
  parseStudioSelection,
  validateStudioFocusRequestForProject,
  type MediaGenerationPreviewResource,
  type StudioBrowserSessionActivityKind,
  type ProjectDataService,
  type StudioCoordinationService,
  type StudioFocusRequest,
  type StudioProjectRef,
} from '@gorenku/studio-core/server';
import {
  createDiagnosticError,
  createStructuredError,
  type DiagnosticIssue,
} from '@gorenku/studio-diagnostics';
import { Hono } from 'hono';
import { projectErrorResponse } from '../errors.js';
import { markBackgroundActivity } from '../http/studio-activity.js';
import { toStudioCurrentResponse, toStudioEventReadResponse } from '../http/studio-event-responses.js';
import {
  createStudioApiTokenMiddleware,
  createStudioNotificationTokenMiddleware,
} from '../http/studio-api-token.js';
import type { StudioRuntimeToken } from '../studio-runtime-token.js';

const PROJECT_RESOURCES_CHANGED_NOTIFICATION_CONTEXT =
  'studio.projectResourcesChanged notification';
const GENERATION_PREVIEW_NOTIFICATION_CONTEXT =
  'studio.generationPreviewsRequested notification';

export interface CreateStudioEventsRouteOptions {
  coordination?: StudioCoordinationService;
  projectData?: StudioEventsRouteProjectData;
  token: StudioRuntimeToken;
  cliNotificationToken?: string;
  serverInstanceId?: string;
  homeDir?: string;
}

type StudioEventsRouteProjectData = Pick<
  ProjectDataService,
  | 'readProjectShell'
  | 'readStudioSelectionContext'
>;

export function createStudioEventsRoute(options: CreateStudioEventsRouteOptions) {
  const coordination = options.coordination ?? createStudioCoordinationService();
  const projectData = options.projectData ?? createProjectDataService();
  const requireToken = createStudioApiTokenMiddleware(options.token);

  const route = new Hono()
    .get('/', async (c) => {
      markBackgroundActivity(c);
      try {
        const result = await coordination.readStudioEvents({
          after: c.req.query('after'),
        });
        return c.json(toStudioEventReadResponse(result));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .get('/current', async (c) => {
      try {
        return c.json(toStudioCurrentResponse(await coordination.readStudioCurrent()));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .get('/generation-previews/waiting', async (c) => {
      markBackgroundActivity(c);
      try {
        const projectId = c.req.query('projectId');
        if (!projectId) {
          throw createStructuredError({
            code: 'STUDIO_SERVER036',
            message: 'Waiting generation previews need a projectId.',
            suggestion: 'Pass the id of the project open in this tab.',
          });
        }
        return c.json(await coordination.readWaitingGenerationPreviews(projectId));
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .post('/generation-previews/shown', requireToken, async (c) => {
      try {
        const body = (await c.req.json()) as {
          browserSessionId?: string;
          projectRef?: unknown;
          requestEventIds?: unknown;
        };
        const event = await coordination.appendStudioEvent({
          type: 'studio.generationPreviewsShown',
          projectRef: body.projectRef as StudioProjectRef,
          requestEventIds: body.requestEventIds as string[],
          source: {
            kind: 'studio',
            serverInstanceId: options.serverInstanceId,
            browserSessionId: body.browserSessionId,
          },
        });
        return c.json({ event });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .post('/focus-changes', requireToken, async (c) => {
      try {
        const body = (await c.req.json()) as {
          browserSessionId?: string;
          projectRef?: unknown;
          focus?: unknown;
          appliedRequestId?: string;
        };
        const event = await coordination.appendStudioEvent({
          type: 'studio.focusChanged',
          projectRef: body.projectRef as never,
          focus: body.focus as never,
          appliedRequestId: body.appliedRequestId,
          source: {
            kind: 'studio',
            serverInstanceId: options.serverInstanceId,
            browserSessionId: body.browserSessionId,
          },
        });
        return c.json({ event });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .post('/focus-failures', requireToken, async (c) => {
      try {
        const body = (await c.req.json()) as {
          browserSessionId?: string;
          requestEventId?: string;
          reason?: 'projectNotFound' | 'projectRefMismatch' | 'selectionNotFound' | 'unsupportedSelection';
          diagnostics?: DiagnosticIssue[];
        };
        const event = await coordination.appendStudioEvent({
          type: 'studio.focusRequestFailed',
          requestEventId: body.requestEventId ?? '',
          reason: body.reason ?? 'unsupportedSelection',
          diagnostics: body.diagnostics ?? [],
          source: {
            kind: 'studio',
            serverInstanceId: options.serverInstanceId,
            browserSessionId: body.browserSessionId,
          },
        });
        return c.json({ event });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .post('/focus-requests/validate', requireToken, async (c) => {
      try {
        const body = (await c.req.json()) as {
          projectName?: string;
          focus?: unknown;
        };
        const focus = readStudioFocusRequest(body.focus);
        if (!focus.ok) {
          return c.json({
            valid: false,
            reason: 'unsupportedSelection',
            diagnostics: focus.diagnostics,
          });
        }
        const project = await projectData.readProjectShell({
          projectName: body.projectName ?? '',
        });
        const validation = validateStudioFocusRequestForProject(
          project,
          focus.focus
        );
        if (!validation.ok) {
          return c.json({
            valid: false,
            reason: validation.reason,
            diagnostics: validation.diagnostics,
          });
        }
        if (focus.focus.screen === 'movieStudio') {
          const context = await projectData.readStudioSelectionContext({
            projectName: body.projectName ?? '',
            selection: focus.focus.selection,
          });
          if (!context.valid) {
            return c.json(context);
          }
        }
        return c.json({ valid: true });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .post('/browser-sessions/active', requireToken, async (c) => {
      try {
        const body = (await c.req.json()) as {
          browserSessionId?: string;
          activityKind?: string;
          projectRef?: unknown;
          focus?: unknown;
        };
        if (body.activityKind === 'heartbeat') {
          markBackgroundActivity(c);
        }
        const event = await coordination.appendStudioEvent({
          type: 'studio.browserSessionActive',
          browserSessionId: body.browserSessionId ?? '',
          activityKind: body.activityKind as
            | StudioBrowserSessionActivityKind
            | undefined,
          projectRef: body.projectRef as StudioProjectRef | undefined,
          focus: body.focus as StudioFocusRequest | undefined,
          source: {
            kind: 'studio',
            serverInstanceId: options.serverInstanceId,
            browserSessionId: body.browserSessionId,
          },
        });
        return c.json({ event });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    });
  return options.cliNotificationToken
    ? withCliNotificationRoutes(route, coordination, options.cliNotificationToken)
    : route;
}

/**
 * What the renku program on this computer tells Studio, with the
 * notification token it reads from Studio's runtime descriptor. A server
 * without such a token, such as the cloud edition's, has no renku process to
 * hear from and does not serve these.
 */
function withCliNotificationRoutes(
  route: Hono,
  coordination: StudioCoordinationService,
  cliNotificationToken: string
): Hono {
  const requireNotificationToken = createStudioNotificationTokenMiddleware(
    cliNotificationToken
  );
  return route
    .post('/project-resources-changed', requireNotificationToken, async (c) => {
      try {
        const body = await c.req.json();
        const request = readProjectResourcesChangedRequest(body);
        const event = await coordination.appendStudioEvent({
          type: 'studio.projectResourcesChanged',
          projectRef: request.projectRef,
          resourceKeys: request.resourceKeys,
          source: request.source,
          operationId: request.operationId ?? createStudioOperationId(),
        });
        return c.json({ event });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    })
    .post('/generation-previews', requireNotificationToken, async (c) => {
      try {
        const body = await c.req.json();
        const request = readGenerationPreviewRequest(body);
        const { event, delivery } = await coordination.requestGenerationPreviews({
          projectRef: request.projectRef,
          previews: request.previews,
          source: request.source,
          operationId: request.operationId ?? createStudioOperationId(),
        });
        return c.json({ eventId: event.id, delivery });
      } catch (error) {
        return projectErrorResponse(c, error);
      }
    });
}

function readGenerationPreviewRequest(body: unknown) {
  const request = readRecord(body);
  const issues: DiagnosticIssue[] = [];
  if (!request) {
    throw createStructuredError({
      code: 'STUDIO_SERVER031',
      message: 'Generation preview notification body must be an object.',
    });
  }
  const previews = readMediaGenerationPreviews(request.previews, issues);
  const projectRef = readProjectRef(
    request.projectRef,
    issues,
    GENERATION_PREVIEW_NOTIFICATION_CONTEXT
  );
  const source = readCliNotificationSource(
    request.source,
    issues,
    GENERATION_PREVIEW_NOTIFICATION_CONTEXT
  );
  const operationId = request.operationId;
  if (operationId !== undefined && typeof operationId !== 'string') {
    issues.push(
      notificationIssue(
        'operationId must be a string when provided.',
        ['operationId'],
        GENERATION_PREVIEW_NOTIFICATION_CONTEXT
      )
    );
  }
  if (issues.length > 0 || !projectRef || !source || !previews) {
    throw createStructuredError({
      code: 'STUDIO_SERVER032',
      message: 'Generation preview notification failed validation.',
      issues,
      suggestion:
        'Send a validated preview, matching projectRef, and CLI source.',
    });
  }

  return {
    projectRef,
    previews,
    source,
    ...(typeof operationId === 'string' ? { operationId } : {}),
  };
}

function readMediaGenerationPreviews(
  value: unknown,
  issues: DiagnosticIssue[]
): MediaGenerationPreviewResource[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    issues.push(
      notificationIssue(
        'previews must be a non-empty array of media generation previews.',
        ['previews'],
        GENERATION_PREVIEW_NOTIFICATION_CONTEXT
      )
    );
    return null;
  }
  const previews: MediaGenerationPreviewResource[] = [];
  for (const [index, candidate] of value.entries()) {
    const preview = readRecord(candidate);
    if (
      !preview
      || preview.kind !== 'mediaGenerationPreview'
      || typeof preview.provider !== 'string'
      || typeof preview.model !== 'string'
      || (preview.mediaKind !== 'image' && preview.mediaKind !== 'video' && preview.mediaKind !== 'audio')
      || (preview.prompt !== null && typeof preview.prompt !== 'string')
      || !Array.isArray(preview.references)
      || typeof preview.editable !== 'boolean'
      || !Array.isArray(preview.diagnostics)
    ) {
      issues.push(
        notificationIssue(
          'previews entries must be projected media generation preview resources.',
          ['previews', String(index)],
          GENERATION_PREVIEW_NOTIFICATION_CONTEXT
        )
      );
      continue;
    }
    previews.push(candidate as unknown as MediaGenerationPreviewResource);
  }
  return previews.length === value.length ? previews : null;
}

type StudioFocusRequestReadResult =
  | { ok: true; focus: StudioFocusRequest }
  | { ok: false; diagnostics: DiagnosticIssue[] };

function readStudioFocusRequest(value: unknown): StudioFocusRequestReadResult {
  const focus = readRecord(value);
  if (!focus) {
    return unsupportedFocusRequest(
      ['focus'],
      'Requested Studio focus selection is not supported.',
      'Request a supported Studio focus target.'
    );
  }

  if (focus.screen === 'projectLibrary') {
    return { ok: true, focus: { screen: 'projectLibrary' } };
  }

  if (focus.screen !== 'movieStudio') {
    return unsupportedFocusRequest(
      ['focus', 'screen'],
      'Unsupported Studio focus screen.',
      'Request a supported Studio focus target.'
    );
  }

  if (focus.selection === undefined) {
    return unsupportedFocusRequest(
      ['focus', 'selection'],
      'Requested Studio focus selection is not supported.',
      'Request a supported Movie Studio selection.'
    );
  }
  const selection = parseStudioSelection(focus.selection, {
    path: ['focus', 'selection'],
    context: 'studio.focusRequested',
  });
  if (!selection.valid) {
    return {
      ok: false,
      diagnostics: selection.issues,
    };
  }

  return {
    ok: true,
    focus: { screen: 'movieStudio', selection: selection.selection },
  };
}

interface ProjectResourcesChangedRequest {
  projectRef: StudioProjectRef;
  resourceKeys: string[];
  source: { kind: 'cli'; command: string };
  operationId?: string;
}

function readProjectResourcesChangedRequest(
  value: unknown
): ProjectResourcesChangedRequest {
  const record = readRecord(value);
  const issues: DiagnosticIssue[] = [];
  if (!record) {
    issues.push(
      createDiagnosticError(
        'STUDIO_SERVER030',
        'Project resources changed notification must be an object.',
        { path: [], context: 'studio.projectResourcesChanged notification' },
        'Send a typed project resources changed notification request.'
      )
    );
  }

  const projectRef = readProjectRef(
    record?.projectRef,
    issues,
    PROJECT_RESOURCES_CHANGED_NOTIFICATION_CONTEXT
  );
  const resourceKeys = readResourceKeys(record?.resourceKeys, issues);
  const source = readCliNotificationSource(
    record?.source,
    issues,
    PROJECT_RESOURCES_CHANGED_NOTIFICATION_CONTEXT
  );
  const operationId = record?.operationId;
  if (operationId !== undefined && typeof operationId !== 'string') {
    issues.push(
      notificationIssue('operationId must be a string when provided.', [
        'operationId',
      ])
    );
  }

  if (issues.length > 0 || !projectRef || !resourceKeys || !source) {
    throw createStructuredError({
      code: 'STUDIO_SERVER030',
      message: 'Project resources changed notification failed validation.',
      issues,
      suggestion: 'Send projectRef, one or more resourceKeys, and a CLI source.',
    });
  }

  return {
    projectRef,
    resourceKeys,
    source,
    ...(typeof operationId === 'string' ? { operationId } : {}),
  };
}

function readProjectRef(
  value: unknown,
  issues: DiagnosticIssue[],
  context: string
): StudioProjectRef | null {
  const record = readRecord(value);
  if (!record) {
    issues.push(
      notificationIssue('projectRef must be an object.', ['projectRef'], context)
    );
    return null;
  }

  const ref: Partial<StudioProjectRef> = {};
  for (const key of ['name', 'id', 'storageRoot'] as const) {
    const field = record[key];
    if (typeof field !== 'string' || !field.trim()) {
      issues.push(
        notificationIssue(`projectRef.${key} must be a string.`, [
          'projectRef',
          key,
        ], context)
      );
    } else {
      ref[key] = field;
    }
  }

  return ref.name && ref.id && ref.storageRoot ? (ref as StudioProjectRef) : null;
}

function readResourceKeys(
  value: unknown,
  issues: DiagnosticIssue[]
): string[] | null {
  const issueCountBefore = issues.length;
  if (!Array.isArray(value)) {
    issues.push(notificationIssue('resourceKeys must be an array.', ['resourceKeys']));
    return null;
  }
  if (value.length === 0) {
    issues.push(
      notificationIssue('resourceKeys must include at least one key.', [
        'resourceKeys',
      ])
    );
    return null;
  }

  const resourceKeys: string[] = [];
  for (const [index, resourceKey] of value.entries()) {
    if (typeof resourceKey !== 'string' || !resourceKey.trim()) {
      issues.push(
        notificationIssue('resourceKeys entries must be non-empty strings.', [
          'resourceKeys',
          String(index),
        ])
      );
    } else {
      resourceKeys.push(resourceKey);
    }
  }

  return issues.length === issueCountBefore ? resourceKeys : null;
}

function readCliNotificationSource(
  value: unknown,
  issues: DiagnosticIssue[],
  context: string
): { kind: 'cli'; command: string } | null {
  const record = readRecord(value);
  if (!record) {
    issues.push(notificationIssue('source must be an object.', ['source'], context));
    return null;
  }
  if (record.kind !== 'cli') {
    issues.push(
      notificationIssue('source.kind must be cli for this endpoint.', [
        'source',
        'kind',
      ], context)
    );
  }
  if (typeof record.command !== 'string' || !record.command.trim()) {
    issues.push(
      notificationIssue('source.command must be a string.', [
        'source',
        'command',
      ], context)
    );
  }
  return record.kind === 'cli' &&
    typeof record.command === 'string' &&
    record.command.trim()
    ? { kind: 'cli', command: record.command }
    : null;
}

function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function notificationIssue(
  message: string,
  path: string[],
  context = PROJECT_RESOURCES_CHANGED_NOTIFICATION_CONTEXT
): DiagnosticIssue {
  return createDiagnosticError(
    'STUDIO_SERVER030',
    message,
    { path, context }
  );
}

function unsupportedFocusRequest(
  path: string[],
  message: string,
  suggestion: string
): StudioFocusRequestReadResult {
  return {
    ok: false,
    diagnostics: [
      createDiagnosticError(
        'STUDIO_COORDINATION034',
        message,
        { path, context: 'studio.focusRequested' },
        suggestion
      ),
    ],
  };
}
