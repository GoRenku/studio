import type { StudioConnectionEventsMessage } from '@gorenku/studio-core/server';

/** One open connection of a tab, as account state sees it. */
export interface StudioConnectionSocket {
  /** When the tab last pinged, or when it connected if it has not pinged yet, in milliseconds. */
  lastSeenMs: number;
  close(code: number, reason: string): void;
}

/** The AccountObject's WebSockets, as account state reaches them. */
export interface StudioConnectionSockets {
  /** Sends events to every tab whose connection is open. */
  broadcast(message: StudioConnectionEventsMessage): void;
  /** The open connections of one tab; more than one when the tab was duplicated. */
  socketsOf(browserSessionId: string): StudioConnectionSocket[];
}
