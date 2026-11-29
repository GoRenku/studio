/**
 * The Studio connection: the one WebSocket a Studio tab keeps open to its
 * Studio server (the local server, or the account's AccountObject in Renku
 * Cloud). Both sides read these numbers from here.
 */

/** Where a tab opens its connection, with the query parameters below. */
export const STUDIO_CONNECTION_PATH = '/studio-api/studio/connection';

export const STUDIO_CONNECTION_QUERY = {
  /** The Studio API token; browsers cannot set headers on a WebSocket. */
  token: 'token',
  /** The tab's browser session, which tags its connection. */
  browserSessionId: 'browserSessionId',
} as const;

/** The text frame a tab sends to show it is alive, and the server's answer. */
export const STUDIO_CONNECTION_PING = 'ping';
export const STUDIO_CONNECTION_PONG = 'pong';
export const STUDIO_CONNECTION_PING_INTERVAL_MS = 30_000;

/**
 * Why a connection closed. A browser cannot read the HTTP status of a refused
 * upgrade, so the server accepts it and closes it at once with one of these.
 */
export const STUDIO_CONNECTION_CLOSE_CODES = {
  /** The tab said goodbye. */
  normal: 1000,
  /** The server closed a connection that stopped pinging. */
  goingAway: 1001,
  /** The tab broke the message limits below. */
  policyViolation: 1008,
  /** The server failed while handling the connection. */
  internalError: 1011,
  /** The membership check could not get an answer. */
  tryAgainLater: 1013,
  /** No valid session or Studio API token. */
  signedOut: 4401,
  /** Signed in, but not a member of Renku Cloud. */
  notMember: 4403,
  /** The connection reached its renewal time. */
  connectionAged: 4408,
  /** The account or local server already has the most connections allowed. */
  tooManyConnections: 4429,
} as const;

export type StudioConnectionCloseCode = (typeof STUDIO_CONNECTION_CLOSE_CODES)[keyof typeof STUDIO_CONNECTION_CLOSE_CODES];

/** Limits that keep one tab from making unbounded work for its server. */
export const STUDIO_CONNECTION_MAX_MESSAGE_BYTES = 16 * 1024;
export const STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE = 120;
export const STUDIO_CONNECTION_MAX_CONNECTIONS = 50;

/** How a tab is shown: its window has focus, it is shown without focus, or it is hidden. */
export type StudioBrowserEngagement = 'focused' | 'visible' | 'hidden';
