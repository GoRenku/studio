import {
  STUDIO_CONNECTION_CLOSE_CODES,
  STUDIO_CONNECTION_MAX_MESSAGE_BYTES,
  STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE,
  type StudioConnectionCloseCode,
} from '../../client/index.js';
import type { StudioBrowserSession } from './browser-sessions.js';
import {
  parseStudioConnectionClientMessage,
  studioConnectionEventsMessage,
  type StudioConnectionClientMessage,
  type StudioConnectionServerMessage,
} from './connection-protocol.js';
import { StudioCoordinationError } from './errors.js';
import type { StudioCoordinationService } from './service.js';

const RATE_WINDOW_MS = 60_000;

/** What a server remembers about one connection between its messages. */
export interface StudioConnectionState {
  opened: boolean;
  rateWindowStartedAt: number;
  rateWindowMessages: number;
}

export function initialStudioConnectionState(now: Date): StudioConnectionState {
  return { opened: false, rateWindowStartedAt: now.getTime(), rateWindowMessages: 0 };
}

/**
 * One connection, as the edition that holds it exposes it to Core: its
 * transport, its state and its tab's presence record. Core decides what the
 * messages mean; the edition only moves bytes and stores what it is given.
 */
export interface StudioConnectionHost {
  readonly browserSessionId: string;
  readState(): StudioConnectionState;
  writeState(state: StudioConnectionState): void;
  send(message: StudioConnectionServerMessage): void;
  close(code: StudioConnectionCloseCode, reason: string): void;
  readPresence(): Promise<StudioBrowserSession | null>;
  savePresence(session: StudioBrowserSession): Promise<void>;
  /** Whether another open connection carries the same browser session, as a duplicated tab's does. */
  hasOtherOpenConnection(): boolean;
}

export interface StudioConnectionMessageInput {
  host: StudioConnectionHost;
  coordination: StudioCoordinationService;
  message: string | ArrayBuffer;
  now: Date;
}

type ClientMessageOf<Type extends StudioConnectionClientMessage['type']> = Extract<StudioConnectionClientMessage, { type: Type }>;

type ClientMessageHandlers = {
  [Type in StudioConnectionClientMessage['type']]: (input: StudioConnectionMessageInput, message: ClientMessageOf<Type>) => Promise<void>;
};

const CLIENT_MESSAGE_HANDLERS: ClientMessageHandlers = {
  'studio.connection.open': openConnection,
  'studio.connection.presence': reportPresence,
  'studio.connection.close': sayGoodbye,
};

/** Handles one message from a tab; a message that breaks the limits or the protocol closes the connection. */
export async function handleStudioConnectionMessage(input: StudioConnectionMessageInput): Promise<void> {
  const { host, message } = input;
  if (typeof message !== 'string') {
    host.close(STUDIO_CONNECTION_CLOSE_CODES.policyViolation, 'Studio connection messages are text.');
    return;
  }
  if (new TextEncoder().encode(message).length > STUDIO_CONNECTION_MAX_MESSAGE_BYTES) {
    host.close(STUDIO_CONNECTION_CLOSE_CODES.policyViolation, 'The message is larger than the Studio connection allows.');
    return;
  }
  if (!countMessage(host, input.now)) {
    host.close(STUDIO_CONNECTION_CLOSE_CODES.policyViolation, 'The tab sent more messages than the Studio connection allows.');
    return;
  }
  let parsed: StudioConnectionClientMessage;
  try {
    parsed = parseStudioConnectionClientMessage(message);
  } catch (error) {
    host.close(STUDIO_CONNECTION_CLOSE_CODES.policyViolation, closeReason(error));
    return;
  }
  const handle = CLIENT_MESSAGE_HANDLERS[parsed.type] as (input: StudioConnectionMessageInput, message: StudioConnectionClientMessage) => Promise<void>;
  await handle(input, parsed);
}

/** The connection went away without a goodbye: its tab stays live for the grace window, unless a duplicate of it is still connected. */
export async function handleStudioConnectionClose(input: { host: StudioConnectionHost; now: Date }): Promise<void> {
  const { host, now } = input;
  const session = await host.readPresence();
  if (!session || session.connection !== 'open' || host.hasOtherOpenConnection()) {
    return;
  }
  await host.savePresence({ ...session, connection: 'lost', closedAt: now.toISOString() });
}

/**
 * Restores the tab's presence without moving its engagement, unless the tab
 * says this open is the person loading it in a focused window, then sends
 * the catch-up. Marking the connection open and sending the catch-up happen
 * together, so a pushed event reaches the tab once, through one or the other.
 */
async function openConnection(input: StudioConnectionMessageInput, message: ClientMessageOf<'studio.connection.open'>): Promise<void> {
  const { host, coordination, now } = input;
  const state = host.readState();
  if (state.opened) {
    host.close(STUDIO_CONNECTION_CLOSE_CODES.policyViolation, 'STUDIO_CONNECTION003: the connection is already open.');
    return;
  }
  const existing = await host.readPresence();
  await host.savePresence(presenceSession(host.browserSessionId, existing, message, now));
  const read = await coordination.readStudioEvents(message.after === undefined ? {} : { after: message.after });
  // A tab without a cursor starts from the end of the log, without its history.
  const catchUp = message.after === undefined ? { ...read, events: [], resetCursor: true } : read;
  host.writeState({ ...host.readState(), opened: true });
  host.send(studioConnectionEventsMessage(catchUp));
}

async function reportPresence(input: StudioConnectionMessageInput, message: ClientMessageOf<'studio.connection.presence'>): Promise<void> {
  const { host, coordination, now } = input;
  if (!host.readState().opened) {
    host.close(STUDIO_CONNECTION_CLOSE_CODES.policyViolation, 'STUDIO_CONNECTION002: the tab must open the connection first.');
    return;
  }
  const existing = await host.readPresence();
  await host.savePresence(presenceSession(host.browserSessionId, existing, message, now));
  if (message.appliedRequestId !== undefined) {
    await coordination.appendStudioEvent({
      type: 'studio.focusRequestApplied',
      requestEventId: message.appliedRequestId,
      browserSessionId: host.browserSessionId,
      projectRef: message.presence.projectRef,
      focus: message.presence.focus,
      source: { kind: 'studio', browserSessionId: host.browserSessionId },
    });
  }
}

async function sayGoodbye(input: StudioConnectionMessageInput): Promise<void> {
  const { host, now } = input;
  const session = await host.readPresence();
  if (session && !host.hasOtherOpenConnection()) {
    await host.savePresence({ ...session, connection: 'ended', closedAt: now.toISOString() });
  }
  host.close(STUDIO_CONNECTION_CLOSE_CODES.normal, 'Goodbye.');
}

function presenceSession(
  browserSessionId: string,
  existing: StudioBrowserSession | null,
  message: ClientMessageOf<'studio.connection.open'> | ClientMessageOf<'studio.connection.presence'>,
  now: Date
): StudioBrowserSession {
  const at = now.toISOString();
  return {
    browserSessionId,
    projectRef: message.presence.projectRef,
    focus: message.presence.focus,
    engagement: message.presence.engagement,
    engagedAt: message.engaged ? at : existing?.engagedAt ?? null,
    lastActivityAt: at,
    connection: 'open',
    closedAt: null,
  };
}

/** Counts the message in the connection's current minute; false once it passes the limit. */
function countMessage(host: StudioConnectionHost, now: Date): boolean {
  const state = host.readState();
  const windowExpired = now.getTime() - state.rateWindowStartedAt >= RATE_WINDOW_MS;
  const next: StudioConnectionState = windowExpired
    ? { ...state, rateWindowStartedAt: now.getTime(), rateWindowMessages: 1 }
    : { ...state, rateWindowMessages: state.rateWindowMessages + 1 };
  host.writeState(next);
  return next.rateWindowMessages <= STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE;
}

/** A WebSocket close reason is at most 123 bytes. */
function closeReason(error: unknown): string {
  const text = error instanceof StudioCoordinationError ? `${error.code}: ${error.message}` : 'STUDIO_CONNECTION001: the message is not valid.';
  const bytes = new TextEncoder().encode(text);
  return bytes.length <= 123 ? text : new TextDecoder().decode(bytes.slice(0, 120)).replace(/�$/, '');
}
