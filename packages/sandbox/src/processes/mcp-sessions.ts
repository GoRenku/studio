import fs from 'node:fs/promises';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import path from 'node:path';
import type { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest, type InitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { resolveRenkuStateDir } from '@gorenku/studio-core/server';
import { isStructuredError, StructuredError } from '@gorenku/studio-diagnostics';
import { z } from 'zod';

/** A saved session can be rebuilt for a week after its client first connected. */
export const SAVED_MCP_SESSION_LIFETIME_MS = 7 * 24 * 60 * 60_000;

/** Session ids are the UUIDs this sandbox hands out; anything else is never a file name. */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RECORD_EXTENSION = '.json';
const RECORD_INVALID = 'SANDBOX_MCP_SESSION_RECORD_INVALID';

const SavedMcpSessionSchema = z.object({
  sessionId: z.string(),
  savedAt: z.string(),
  initialize: z.object({
    protocolVersion: z.string(),
    capabilities: z.object({}).loose(),
    clientInfo: z.object({ name: z.string(), version: z.string() }).loose(),
  }),
});

/** What a session's client said at initialize, kept with the account so the session outlives a sleep. */
export type SavedMcpSession = z.infer<typeof SavedMcpSessionSchema>;

/** Where saved sessions live: `<stateDir>/mcp-sessions/`, kept in the account archive. */
export function resolveSavedMcpSessionsFolder(): string {
  return path.join(resolveRenkuStateDir(), 'mcp-sessions');
}

/** The initialize request in a POST body, when the body opens a session. */
export function findInitializeRequest(body: unknown): InitializeRequest | undefined {
  const messages: unknown[] = Array.isArray(body) ? body : [body];
  return messages.find(isInitializeRequest);
}

/**
 * Each MCP session's initialize request, saved under
 * `<stateDir>/mcp-sessions/<sessionId>.json`. After the sandbox sleeps, a call
 * with a saved session id rebuilds the session on a new transport by replaying
 * that initialize through the transport's own request handling, so the server
 * knows the client (and Codex its panels) again and nothing reconnects.
 */
export class SavedMcpSessions {
  private readonly rebuilding = new Map<string, Promise<StreamableHTTPServerTransport | null>>();

  constructor(private readonly folder: string, private readonly now: () => number = Date.now) {}

  /** Keeps a new session's initialize request. */
  async save(sessionId: string, initialize: InitializeRequest): Promise<void> {
    const file = this.recordFile(sessionId);
    if (!file) {
      throw sessionError('SANDBOX_MCP_SESSION_ID_INVALID', `The sandbox cannot save an MCP session with the id ${sessionId}.`);
    }
    const { protocolVersion, capabilities, clientInfo } = initialize.params;
    const record: SavedMcpSession = { sessionId, savedAt: new Date(this.now()).toISOString(), initialize: { protocolVersion, capabilities, clientInfo } };
    await fs.mkdir(this.folder, { recursive: true });
    const staging = `${file}.${process.pid}.writing`;
    await fs.writeFile(staging, JSON.stringify(record));
    await fs.rename(staging, file);
  }

  /** Forgets a session its client ended. */
  async forget(sessionId: string): Promise<void> {
    const file = this.recordFile(sessionId);
    if (file) {
      await fs.rm(file, { force: true });
    }
  }

  /**
   * Removes every record past its lifetime; the sandbox runs this when it
   * starts. An unreadable record is left in place, so the next call with its
   * session id reports it instead of the sandbox failing to start.
   */
  async removeExpired(): Promise<void> {
    for (const name of await this.recordNames()) {
      const sessionId = name.slice(0, -RECORD_EXTENSION.length);
      const saved = await this.readRecord(sessionId).catch((error: unknown) => {
        if (isStructuredError(error) && error.code === RECORD_INVALID) {
          return null;
        }
        throw error;
      });
      if (saved && this.isExpired(saved)) {
        await this.forget(sessionId);
      }
    }
  }

  /**
   * Rebuilds a saved session on the transport `openTransport` makes for its
   * id. Null when the id was never saved here or its record has expired.
   * Calls that arrive together for one session share a single rebuild.
   */
  rebuild(sessionId: string, openTransport: (sessionId: string) => StreamableHTTPServerTransport): Promise<StreamableHTTPServerTransport | null> {
    const pending = this.rebuilding.get(sessionId);
    if (pending) {
      return pending;
    }
    const rebuilt = this.rebuildNow(sessionId, openTransport).finally(() => {
      this.rebuilding.delete(sessionId);
    });
    this.rebuilding.set(sessionId, rebuilt);
    return rebuilt;
  }

  private async rebuildNow(sessionId: string, openTransport: (sessionId: string) => StreamableHTTPServerTransport): Promise<StreamableHTTPServerTransport | null> {
    const saved = await this.read(sessionId);
    if (!saved) {
      return null;
    }
    const transport = openTransport(sessionId);
    try {
      await replay(transport, { jsonrpc: '2.0', id: `renku-session-rebuild-${sessionId}`, method: 'initialize', params: saved.initialize }, 200);
      await replay(transport, { jsonrpc: '2.0', method: 'notifications/initialized' }, 202, sessionId);
    } catch (error) {
      await transport.close();
      throw error;
    }
    return transport;
  }

  /** The saved session, or null when there is none; an expired record is removed. */
  private async read(sessionId: string): Promise<SavedMcpSession | null> {
    const saved = await this.readRecord(sessionId);
    if (saved && this.isExpired(saved)) {
      await this.forget(sessionId);
      return null;
    }
    return saved;
  }

  private async readRecord(sessionId: string): Promise<SavedMcpSession | null> {
    const file = this.recordFile(sessionId);
    if (!file) {
      return null;
    }
    const text = await fs.readFile(file, 'utf8').catch((error: unknown) => {
      if ((error as { code?: string }).code === 'ENOENT') {
        return null;
      }
      throw error;
    });
    return text === null ? null : parseRecord(sessionId, text);
  }

  private isExpired(saved: SavedMcpSession): boolean {
    return this.now() - Date.parse(saved.savedAt) > SAVED_MCP_SESSION_LIFETIME_MS;
  }

  private async recordNames(): Promise<string[]> {
    try {
      return (await fs.readdir(this.folder)).filter((name) => name.endsWith(RECORD_EXTENSION));
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  private recordFile(sessionId: string): string | null {
    return SESSION_ID.test(sessionId) ? path.join(this.folder, `${sessionId}${RECORD_EXTENSION}`) : null;
  }
}

function parseRecord(sessionId: string, text: string): SavedMcpSession {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  const parsed = SavedMcpSessionSchema.safeParse(value);
  if (!parsed.success || parsed.data.sessionId !== sessionId || Number.isNaN(Date.parse(parsed.data.savedAt))) {
    throw sessionError(RECORD_INVALID, `The saved MCP session ${sessionId} is not readable.`, 'Start a new MCP session from the AI app.');
  }
  return parsed.data;
}

/**
 * Sends one saved message through the transport's public `handleRequest`,
 * as an in-process HTTP exchange whose response nobody reads.
 */
async function replay(transport: StreamableHTTPServerTransport, message: Record<string, unknown>, expectedStatus: number, sessionId?: string): Promise<void> {
  const headers: Record<string, string> = {
    host: 'sandbox.local',
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
    ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
  };
  const request = new IncomingMessage(new Socket());
  request.method = 'POST';
  request.url = '/mcp';
  request.headers = headers;
  request.rawHeaders = Object.entries(headers).flat();
  request.push(null);
  const response = new ReplayResponse(request);
  await transport.handleRequest(request, response, message);
  if (response.statusCode !== expectedStatus) {
    throw sessionError('SANDBOX_MCP_SESSION_REBUILD_FAILED', `The saved MCP session could not be rebuilt: ${String(message.method)} answered ${response.statusCode}.`, 'Start a new MCP session from the AI app.');
  }
}

/** The replay's response: the status is checked and the body discarded. */
class ReplayResponse extends ServerResponse {
  override write(): boolean {
    return true;
  }

  override end(): this {
    return this;
  }
}

function sessionError(code: string, message: string, suggestion?: string): StructuredError {
  return new StructuredError({ code, message, suggestion });
}
