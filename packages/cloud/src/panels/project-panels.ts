import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { isJSONRPCErrorResponse, isJSONRPCResultResponse, type JSONRPCMessage, type JSONRPCRequest, type JSONRPCResponse } from '@modelcontextprotocol/sdk/types.js';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { runWithCoreHost, type CoreHost } from '@gorenku/studio-core/server';
import type { McpSessionInitialize } from '../account-object/mcp-sessions.js';
import type { createCloudPanelServer } from './cloud-panel-server.js';
import type { DurablePanelState } from './durable-panel-state.js';

/** At most this many client initializes keep a connected panel server; an AI app has one per version. */
const CONNECTED_CLIENTS = 8;

type PanelServer = ReturnType<typeof createCloudPanelServer>;

function panelServerRefused(method: string, response: JSONRPCResponse): StructuredError {
  return new StructuredError({
    code: 'CLOUD_PANEL_SERVER_FAILED',
    message: `The Project's panel server refused ${method}: ${isJSONRPCErrorResponse(response) ? response.error.message : 'no answer'}.`,
    suggestion: 'Start a new MCP session from the AI app.',
  });
}

/**
 * One panel server connected through the SDK's in-memory transport and
 * initialized with a client's own initialize, so the panels see the client
 * (Codex behaviors follow its name and capabilities). Forwarded requests get
 * ids of their own here, since several sessions share the connection, and
 * their answers get the session's ids back.
 */
class PanelConnection {
  readonly #transport: InMemoryTransport;
  readonly #waiting = new Map<string, (response: JSONRPCResponse) => void>();
  #nextId = 0;

  private constructor(transport: InMemoryTransport) {
    this.#transport = transport;
    // The panels send nothing on their own; any other message is not an answer and is dropped.
    transport.onmessage = (message: JSONRPCMessage) => {
      if (!isJSONRPCResultResponse(message) && !isJSONRPCErrorResponse(message)) return;
      const answer = this.#waiting.get(String(message.id));
      this.#waiting.delete(String(message.id));
      answer?.(message);
    };
  }

  static async open(server: PanelServer, initialize: McpSessionInitialize): Promise<PanelConnection> {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const connection = new PanelConnection(clientSide);
    await server.connect(serverSide);
    await clientSide.start();
    const initialized = await connection.request({ jsonrpc: '2.0', id: 'initialize', method: 'initialize', params: { ...initialize } });
    if (!isJSONRPCResultResponse(initialized)) throw panelServerRefused('initialize', initialized);
    await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return connection;
  }

  /** Sends one request and waits for its answer, which carries the request's own id. */
  async request(message: JSONRPCRequest): Promise<JSONRPCResponse> {
    const id = `panel-${(this.#nextId += 1)}`;
    const answered = new Promise<JSONRPCResponse>((resolve) => this.#waiting.set(id, resolve));
    await this.#transport.send({ ...message, id });
    return { ...(await answered), id: message.id };
  }
}

/**
 * The Codex panels of one Project, hosted in its ProjectObject: the panel
 * server answers each MCP request the front door forwards, under the
 * object's Core host, so the panel tools run Core beside the Project's
 * database. Records live in the object's key-value storage; after each
 * answer the alarm is set for the first record that expires.
 */
export class ProjectPanels {
  readonly #coreHost: CoreHost;
  readonly #createServer: () => PanelServer;
  readonly #state: DurablePanelState;
  readonly #scheduleExpiry: (atMs: number) => Promise<void>;
  readonly #connections = new Map<string, Promise<PanelConnection>>();

  constructor(input: { coreHost: CoreHost; createServer(): PanelServer; state: DurablePanelState; scheduleExpiry(atMs: number): Promise<void> }) {
    this.#coreHost = input.coreHost;
    this.#createServer = input.createServer;
    this.#state = input.state;
    this.#scheduleExpiry = input.scheduleExpiry;
  }

  /** The panel server's answer to one forwarded request of a session whose client said `initialize`. */
  async answer(initialize: McpSessionInitialize, message: JSONRPCRequest): Promise<JSONRPCResponse> {
    const connection = await this.#connection(initialize);
    try {
      return await runWithCoreHost(this.#coreHost, () => connection.request(message));
    } finally {
      const due = this.#state.takeExpiryDue();
      if (due !== null) await this.#scheduleExpiry(due);
    }
  }

  /** Removes the expired panel records and sets the alarm for the next one to expire. */
  async sweepExpired(): Promise<void> {
    const next = this.#state.sweepExpired();
    if (next !== null) await this.#scheduleExpiry(next);
  }

  #connection(initialize: McpSessionInitialize): Promise<PanelConnection> {
    const key = JSON.stringify(initialize);
    let connection = this.#connections.get(key);
    if (!connection) {
      connection = PanelConnection.open(this.#createServer(), initialize);
      // A connection that could not open is not kept, so the next request tries again.
      connection.catch(() => this.#connections.delete(key));
      this.#connections.set(key, connection);
      if (this.#connections.size > CONNECTED_CLIENTS) this.#connections.delete(this.#connections.keys().next().value!);
    }
    return connection;
  }
}
