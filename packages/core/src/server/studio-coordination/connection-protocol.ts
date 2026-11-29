import { createDiagnosticError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type { StudioBrowserEngagement } from '../../client/index.js';
import type { StudioBrowserPresence } from './browser-sessions.js';
import { StudioCoordinationError } from './errors.js';
import { validateFocus, validateOptionalProjectRef } from './event-validation.js';
import type { StudioEvent, StudioEventReadResult } from './events.js';

/**
 * What a Studio tab sends over its connection. `engaged` is true when the
 * person used the tab: on `open` only for the first connection after the page
 * loaded in a focused window, never for a reconnect.
 */
export type StudioConnectionClientMessage =
  | { type: 'studio.connection.open'; after?: string; engaged: boolean; presence: StudioBrowserPresence }
  | { type: 'studio.connection.presence'; engaged: boolean; presence: StudioBrowserPresence; appliedRequestId?: string }
  | { type: 'studio.connection.close' };

/** Events for the tab: the catch-up after `open`, then each event as it is appended. */
export interface StudioConnectionEventsMessage {
  type: 'studio.connection.events';
  events: StudioEvent[];
  nextCursor: string;
  resetCursor: boolean;
  warnings: DiagnosticIssue[];
}

export type StudioConnectionServerMessage = StudioConnectionEventsMessage;

export function studioConnectionEventsMessage(result: StudioEventReadResult): StudioConnectionEventsMessage {
  return {
    type: 'studio.connection.events',
    events: result.events,
    nextCursor: result.nextCursor,
    resetCursor: result.resetCursor,
    warnings: result.warnings,
  };
}

const ENGAGEMENTS: readonly StudioBrowserEngagement[] = ['focused', 'visible', 'hidden'];

/** Reads one client message, with every issue found; STUDIO_CONNECTION001 when it is not a valid one. */
export function parseStudioConnectionClientMessage(text: string): StudioConnectionClientMessage {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw malformedMessage([connectionIssue('The message is not JSON.', [])]);
  }
  const record = readRecord(value);
  if (!record) {
    throw malformedMessage([connectionIssue('The message must be an object.', [])]);
  }
  const issues: DiagnosticIssue[] = [];
  switch (record.type) {
    case 'studio.connection.open':
      validateOptionalString(record.after, ['after'], issues);
      validateBoolean(record.engaged, ['engaged'], issues);
      validatePresence(record.presence, ['presence'], issues);
      break;
    case 'studio.connection.presence':
      validateBoolean(record.engaged, ['engaged'], issues);
      validatePresence(record.presence, ['presence'], issues);
      validateOptionalString(record.appliedRequestId, ['appliedRequestId'], issues);
      break;
    case 'studio.connection.close':
      break;
    default:
      issues.push(connectionIssue('Unsupported Studio connection message type.', ['type']));
  }
  if (issues.length > 0) {
    throw malformedMessage(issues);
  }
  return record as unknown as StudioConnectionClientMessage;
}

function validatePresence(value: unknown, path: string[], issues: DiagnosticIssue[]): void {
  const presence = readRecord(value);
  if (!presence) {
    issues.push(connectionIssue('presence must be an object.', path));
    return;
  }
  if (!ENGAGEMENTS.includes(presence.engagement as StudioBrowserEngagement)) {
    issues.push(connectionIssue('engagement must be focused, visible or hidden.', [...path, 'engagement']));
  }
  validateFocus(presence.focus, [...path, 'focus'], issues);
  validateOptionalProjectRef(presence.projectRef, [...path, 'projectRef'], issues);
}

function validateBoolean(value: unknown, path: string[], issues: DiagnosticIssue[]): void {
  if (typeof value !== 'boolean') {
    issues.push(connectionIssue(`${path.join('.')} must be true or false.`, path));
  }
}

function validateOptionalString(value: unknown, path: string[], issues: DiagnosticIssue[]): void {
  if (value !== undefined && (typeof value !== 'string' || !value)) {
    issues.push(connectionIssue(`${path.join('.')} must be a non-empty string.`, path));
  }
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function connectionIssue(message: string, path: string[]): DiagnosticIssue {
  return createDiagnosticError('STUDIO_CONNECTION001', message, { path, context: 'studio connection message' });
}

function malformedMessage(issues: DiagnosticIssue[]): StudioCoordinationError {
  return new StudioCoordinationError('STUDIO_CONNECTION001', 'The Studio connection message is not valid.', {
    issues,
    suggestion: 'Reload Studio.',
  });
}
