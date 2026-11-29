import { STUDIO_CONNECTION_CLOSE_CODES } from '@gorenku/studio-core/client';
import {
  STUDIO_CONNECTION_SILENT_AFTER_MS,
  type StudioBrowserSession,
  type StudioBrowserSessions,
} from '@gorenku/studio-core/server';
import type { DurableSqlStorage } from '../database/durable-database-session.js';
import type { StudioConnectionSockets } from './studio-connection-sockets.js';

/** A tab that closed this long ago is forgotten. */
const CLOSED_SESSION_KEPT_MS = 24 * 60 * 60_000;

/**
 * The Studio tabs' presence as rows of the AccountObject's
 * `studio_browser_session` table, one per tab, written only when the tab
 * reports a change or its connection opens or closes. Listing checks each
 * open row against the AccountObject's sockets: a row whose socket is gone,
 * or went silent, is lost from the moment that is first seen.
 */
export class AccountObjectBrowserSessions implements StudioBrowserSessions {
  readonly #storage: DurableSqlStorage;
  readonly #sockets: StudioConnectionSockets;

  constructor(storage: DurableSqlStorage, sockets: StudioConnectionSockets) {
    this.#storage = storage;
    this.#sockets = sockets;
  }

  read(browserSessionId: string): StudioBrowserSession | null {
    const row = this.#storage.sql
      .exec<{ session_json: string }>('SELECT session_json FROM studio_browser_session WHERE browser_session_id = ?', browserSessionId)
      .toArray()[0];
    return row ? (JSON.parse(row.session_json) as StudioBrowserSession) : null;
  }

  save(session: StudioBrowserSession): void {
    this.#storage.sql.exec(
      'INSERT INTO studio_browser_session (browser_session_id, session_json, updated_ms) VALUES (?, ?, ?) ON CONFLICT (browser_session_id) DO UPDATE SET session_json = excluded.session_json, updated_ms = excluded.updated_ms',
      session.browserSessionId, JSON.stringify(session), Date.now(),
    );
  }

  async list(): Promise<StudioBrowserSession[]> {
    const now = Date.now();
    const rows = this.#storage.sql.exec<{ session_json: string }>('SELECT session_json FROM studio_browser_session').toArray();
    return rows.map((row) => this.#withConnectionChecked(JSON.parse(row.session_json) as StudioBrowserSession, now));
  }

  /** Forgets tabs that closed more than a day ago. */
  forgetClosed(now: number): void {
    for (const session of this.#storage.sql.exec<{ session_json: string }>('SELECT session_json FROM studio_browser_session').toArray().map((row) => JSON.parse(row.session_json) as StudioBrowserSession)) {
      if (session.closedAt !== null && now - Date.parse(session.closedAt) > CLOSED_SESSION_KEPT_MS) {
        this.#storage.sql.exec('DELETE FROM studio_browser_session WHERE browser_session_id = ?', session.browserSessionId);
      }
    }
  }

  #withConnectionChecked(session: StudioBrowserSession, now: number): StudioBrowserSession {
    if (session.connection !== 'open') {
      return session;
    }
    const sockets = this.#sockets.socketsOf(session.browserSessionId);
    const lastSeenMs = Math.max(...sockets.map((socket) => socket.lastSeenMs), Number.NEGATIVE_INFINITY);
    if (now - lastSeenMs <= STUDIO_CONNECTION_SILENT_AFTER_MS) {
      return session;
    }
    for (const socket of sockets) {
      socket.close(STUDIO_CONNECTION_CLOSE_CODES.goingAway, 'The tab stopped pinging.');
    }
    const lost: StudioBrowserSession = { ...session, connection: 'lost', closedAt: new Date(now).toISOString() };
    this.save(lost);
    return lost;
  }
}
