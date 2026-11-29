import type { DurableSqlStorage } from '../database/durable-database-session.js';
import type { AccountProject } from './account-projects.js';

/** A saved session can be rebuilt for a week after its client first connected. */
export const SAVED_MCP_SESSION_LIFETIME_MS = 7 * 24 * 60 * 60_000;

/** What a session's client said when it opened the session, kept so every later request knows the client. */
export interface McpSessionInitialize {
  protocolVersion: string;
  capabilities: Record<string, unknown>;
  clientInfo: { name: string; version: string } & Record<string, unknown>;
}

const MCP_SESSION_TABLE = `CREATE TABLE IF NOT EXISTS mcp_session (
  session_id TEXT PRIMARY KEY,
  initialize_json TEXT NOT NULL,
  saved_ms INTEGER NOT NULL
)`;

/** The Project a session's panel messages last went to by name, so the panel's later messages, which name none, reach the same object. */
const MCP_SESSION_PANEL_PROJECT_TABLE = `CREATE TABLE IF NOT EXISTS mcp_session_panel_project (
  session_id TEXT PRIMARY KEY,
  project_name TEXT NOT NULL,
  project_id TEXT NOT NULL
)`;

type SessionRow = { initialize_json: string; saved_ms: number };
type PanelProjectRow = { project_name: string; project_id: string };

/**
 * The account's MCP sessions in its AccountObject's SQLite: each session's
 * initialize, kept for seven days. The front door's `/mcp` answers each
 * request on a new transport, rebuilt from this record, so the client's
 * identity (and so the AI app each command runs for) outlives the request
 * and the Worker isolate that served it. Each session also remembers the
 * Project its panels were last opened in. A session its client ended is
 * forgotten; saving a session removes the expired ones.
 */
export class McpSessions {
  readonly #storage: DurableSqlStorage;
  readonly #now: () => number;

  constructor(input: { storage: DurableSqlStorage; now?: () => number }) {
    this.#storage = input.storage;
    this.#now = input.now ?? Date.now;
    input.storage.sql.exec(MCP_SESSION_TABLE);
    input.storage.sql.exec(MCP_SESSION_PANEL_PROJECT_TABLE);
  }

  save(sessionId: string, initialize: McpSessionInitialize): void {
    const now = this.#now();
    this.#storage.transactionSync(() => {
      this.#storage.sql.exec('DELETE FROM mcp_session WHERE saved_ms < ?', now - SAVED_MCP_SESSION_LIFETIME_MS);
      this.#storage.sql.exec('DELETE FROM mcp_session_panel_project WHERE session_id NOT IN (SELECT session_id FROM mcp_session)');
      this.#storage.sql.exec(
        'INSERT INTO mcp_session (session_id, initialize_json, saved_ms) VALUES (?, ?, ?) ON CONFLICT (session_id) DO NOTHING',
        sessionId, JSON.stringify(initialize), now,
      );
    });
  }

  /** The session's initialize, or null when it was never saved, has ended or has expired (an expired record is removed). */
  read(sessionId: string): McpSessionInitialize | null {
    const row = this.#storage.sql.exec<SessionRow>('SELECT initialize_json, saved_ms FROM mcp_session WHERE session_id = ?', sessionId).toArray()[0];
    if (!row) return null;
    if (this.#now() - row.saved_ms > SAVED_MCP_SESSION_LIFETIME_MS) {
      this.forget(sessionId);
      return null;
    }
    return JSON.parse(row.initialize_json) as McpSessionInitialize;
  }

  forget(sessionId: string): void {
    this.#storage.transactionSync(() => {
      this.#storage.sql.exec('DELETE FROM mcp_session WHERE session_id = ?', sessionId);
      this.#storage.sql.exec('DELETE FROM mcp_session_panel_project WHERE session_id = ?', sessionId);
    });
  }

  /** Records the Project a panel message of the session named. */
  rememberPanelProject(sessionId: string, project: AccountProject): void {
    this.#storage.sql.exec(
      'INSERT INTO mcp_session_panel_project (session_id, project_name, project_id) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET project_name = excluded.project_name, project_id = excluded.project_id',
      sessionId, project.projectName, project.projectId,
    );
  }

  /** The Project the session's panel messages last named, or null. */
  panelProject(sessionId: string): AccountProject | null {
    const row = this.#storage.sql.exec<PanelProjectRow>('SELECT project_name, project_id FROM mcp_session_panel_project WHERE session_id = ?', sessionId).toArray()[0];
    return row ? { projectName: row.project_name, projectId: row.project_id } : null;
  }
}
