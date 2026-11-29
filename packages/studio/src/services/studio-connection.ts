import {
  STUDIO_CONNECTION_CLOSE_CODES,
  STUDIO_CONNECTION_PATH,
  STUDIO_CONNECTION_PING,
  STUDIO_CONNECTION_PING_INTERVAL_MS,
  STUDIO_CONNECTION_PONG,
  STUDIO_CONNECTION_QUERY,
} from '@gorenku/studio-core/client';
import { readStudioApiToken } from './studio-api-fetch';
import type { StudioBrowserPresence, StudioConnectionEventsMessage } from './studio-current-contracts';

/** The first reconnect after a drop waits up to this long, so tabs dropped together do not return together. */
const FIRST_RECONNECT_SPREAD_MS = 10_000;
const RECONNECT_CAP_MS = 30_000;
/** After this many failed attempts in a row, the tab says it gets no live updates. */
const ATTEMPTS_BEFORE_UNAVAILABLE = 5;
const TOO_MANY_CONNECTIONS_WAIT_MS = { min: 4 * 60_000, max: 6 * 60_000 };
/** An early attempt on `online` or becoming visible happens at most this often. */
const EARLY_ATTEMPT_SPACING_MS = 10_000;
/** Presence reports from one tab are sent at most this often; the latest one wins. */
const PRESENCE_REPORT_SPACING_MS = 500;

export interface StudioConnectionOptions {
  browserSessionId: string;
  /** What the tab shows now, read whenever the connection opens or reports. */
  readPresence(): StudioBrowserPresence;
  onEvents(message: StudioConnectionEventsMessage): void;
  /** True after repeated failures, false again once a connection opens. */
  onUnavailableChange(unavailable: boolean): void;
  /** The server says the tab is signed out or not a member: a reload takes it to sign-in. */
  onReloadRequired(): void;
  random?: () => number;
  createSocket?: (url: string) => WebSocket;
}

export interface StudioPresenceReport {
  /** True when the person used the tab: focus, becoming visible in a focused window, a selection change. */
  engaged: boolean;
  appliedRequestId?: string;
}

export interface StudioConnection {
  reportPresence(report: StudioPresenceReport): void;
  /** Says goodbye and stops reconnecting, as on page hide or unmount. */
  close(): void;
}

/**
 * The tab's one connection to its Studio server. It opens with the tab's
 * cursor, pings every 30 s, reconnects on the spread-out schedule, and acts on
 * the server's close codes. The first open after the page loaded in a focused
 * window counts as the person using the tab; a reconnect never does.
 */
export function openStudioConnection(options: StudioConnectionOptions): StudioConnection {
  const random = options.random ?? Math.random;
  const createSocket = options.createSocket ?? ((url: string) => new WebSocket(url));
  let socket: WebSocket | null = null;
  let opened = false;
  let cursor: string | undefined;
  let pageLoadOpenSent = false;
  let failedAttempts = 0;
  let lastAttemptAt = 0;
  let stopped = false;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let reportTimer: ReturnType<typeof setTimeout> | undefined;
  let lastReportAt = 0;
  let pendingReport: StudioPresenceReport | null = null;

  const send = (message: unknown) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  const connect = () => {
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
    lastAttemptAt = Date.now();
    const current = createSocket(connectionUrl(options.browserSessionId));
    socket = current;
    current.onopen = () => {
      opened = true;
      failedAttempts = 0;
      options.onUnavailableChange(false);
      // A report made while disconnected travels with the open, so its engagement is not lost.
      const carried = pendingReport;
      pendingReport = null;
      send({
        type: 'studio.connection.open',
        ...(cursor === undefined ? {} : { after: cursor }),
        engaged: (!pageLoadOpenSent && document.hasFocus()) || carried?.engaged === true,
        presence: options.readPresence(),
      });
      pageLoadOpenSent = true;
      if (carried?.appliedRequestId !== undefined) {
        send({ type: 'studio.connection.presence', ...carried, presence: options.readPresence() });
      }
      pingTimer = setInterval(() => {
        if (current.readyState === WebSocket.OPEN) current.send(STUDIO_CONNECTION_PING);
      }, STUDIO_CONNECTION_PING_INTERVAL_MS);
    };
    current.onmessage = (event) => {
      if (event.data === STUDIO_CONNECTION_PONG) return;
      const message = JSON.parse(String(event.data)) as StudioConnectionEventsMessage;
      if (message.type !== 'studio.connection.events') return;
      cursor = message.nextCursor;
      options.onEvents(message);
    };
    current.onclose = (event) => {
      if (socket !== current) return;
      clearInterval(pingTimer);
      const wasOpen = opened;
      opened = false;
      socket = null;
      if (!stopped) afterClose(event.code, wasOpen);
    };
  };

  const afterClose = (code: number, wasOpen: boolean) => {
    if (code === STUDIO_CONNECTION_CLOSE_CODES.signedOut || code === STUDIO_CONNECTION_CLOSE_CODES.notMember) {
      stopped = true;
      options.onReloadRequired();
      return;
    }
    if (code === STUDIO_CONNECTION_CLOSE_CODES.connectionAged) {
      connect();
      return;
    }
    if (code === STUDIO_CONNECTION_CLOSE_CODES.tooManyConnections) {
      schedule(TOO_MANY_CONNECTIONS_WAIT_MS.min + random() * (TOO_MANY_CONNECTIONS_WAIT_MS.max - TOO_MANY_CONNECTIONS_WAIT_MS.min));
      return;
    }
    failedAttempts = wasOpen ? 1 : failedAttempts + 1;
    if (failedAttempts >= ATTEMPTS_BEFORE_UNAVAILABLE) options.onUnavailableChange(true);
    schedule(reconnectDelay(failedAttempts, random));
  };

  const schedule = (delayMs: number) => {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, delayMs);
  };

  const attemptEarly = () => {
    if (stopped || reconnectTimer === undefined || Date.now() - lastAttemptAt <= EARLY_ATTEMPT_SPACING_MS) return;
    connect();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') attemptEarly();
  };

  const flushReport = () => {
    reportTimer = undefined;
    if (!pendingReport || !opened) return;
    lastReportAt = Date.now();
    send({ type: 'studio.connection.presence', ...pendingReport, presence: options.readPresence() });
    pendingReport = null;
  };

  const goodbye = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(reconnectTimer);
    clearTimeout(reportTimer);
    clearInterval(pingTimer);
    send({ type: 'studio.connection.close' });
    socket?.close(STUDIO_CONNECTION_CLOSE_CODES.normal);
    window.removeEventListener('online', attemptEarly);
    window.removeEventListener('pagehide', goodbye);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };

  window.addEventListener('online', attemptEarly);
  window.addEventListener('pagehide', goodbye);
  document.addEventListener('visibilitychange', onVisibilityChange);
  connect();

  return {
    reportPresence(report) {
      pendingReport = {
        engaged: report.engaged || pendingReport?.engaged === true,
        ...(report.appliedRequestId ?? pendingReport?.appliedRequestId
          ? { appliedRequestId: report.appliedRequestId ?? pendingReport?.appliedRequestId }
          : {}),
      };
      if (pendingReport.appliedRequestId !== undefined || Date.now() - lastReportAt >= PRESENCE_REPORT_SPACING_MS) {
        clearTimeout(reportTimer);
        flushReport();
        return;
      }
      reportTimer ??= setTimeout(flushReport, PRESENCE_REPORT_SPACING_MS - (Date.now() - lastReportAt));
    },
    close: goodbye,
  };
}

/** Attempt 1 waits 0 to 10 s; attempt n after it waits 0 to min(30 s, 2^n s). */
export function reconnectDelay(attempt: number, random: () => number): number {
  const ceiling = attempt <= 1 ? FIRST_RECONNECT_SPREAD_MS : Math.min(RECONNECT_CAP_MS, 2 ** attempt * 1_000);
  return random() * ceiling;
}

function connectionUrl(browserSessionId: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const query = new URLSearchParams({
    [STUDIO_CONNECTION_QUERY.token]: readStudioApiToken(),
    [STUDIO_CONNECTION_QUERY.browserSessionId]: browserSessionId,
  });
  return `${protocol}//${window.location.host}${STUDIO_CONNECTION_PATH}?${query}`;
}
