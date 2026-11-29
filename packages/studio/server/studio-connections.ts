import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import {
  STUDIO_CONNECTION_CLOSE_CODES,
  STUDIO_CONNECTION_MAX_CONNECTIONS,
  STUDIO_CONNECTION_PATH,
  STUDIO_CONNECTION_PING,
  STUDIO_CONNECTION_PONG,
  STUDIO_CONNECTION_QUERY,
  type StudioConnectionCloseCode,
} from '@gorenku/studio-core/client';
import {
  STUDIO_CONNECTION_SILENT_AFTER_MS,
  createStudioCoordinationService,
  handleStudioConnectionClose,
  handleStudioConnectionMessage,
  initialStudioConnectionState,
  studioConnectionEventsMessage,
  type RenkuConfigPathOptions,
  type StudioBrowserSession,
  type StudioConnectionHost,
  type StudioConnectionServerMessage,
  type StudioConnectionState,
  type StudioCoordinationService,
} from '@gorenku/studio-core/server';
import { isTrustedOrigin } from './http/studio-api-token.js';
import type { LocalStudioBrowserSessionStore } from './local-browser-session-store.js';
import type { StudioRuntimeToken } from './studio-runtime-token.js';

/** How often the server sends each tab the events written since its cursor, by Studio or by renku on this computer. */
const LOG_FOLLOW_INTERVAL_MS = 1_000;
const SILENT_CHECK_INTERVAL_MS = 60_000;
/** Bounds what `ws` buffers for one frame; Core refuses messages above its own, smaller limit. */
const MAX_FRAME_BYTES = 64 * 1024;

export interface StudioConnectionsOptions extends RenkuConfigPathOptions {
  server: Server;
  token: StudioRuntimeToken;
  store: LocalStudioBrowserSessionStore;
  log?: (message: string) => void;
}

export interface StudioConnections {
  close(): void;
}

/**
 * The local Studio server's WebSocket endpoint at STUDIO_CONNECTION_PATH, on
 * the server's own port. It checks the Studio API token, holds the
 * connections, answers pings and sends each tab the events after its cursor;
 * Core handles every message.
 */
export function attachStudioConnections(options: StudioConnectionsOptions): StudioConnections {
  const coordination = createStudioCoordinationService({ homeDir: options.homeDir });
  const connections = new Set<LocalStudioConnection>();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  const log = options.log ?? (() => {});

  const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'studio.local'}`);
    if (url.pathname !== STUDIO_CONNECTION_PATH) {
      // Another upgrade, such as the Vite dev server's own.
      return;
    }
    const origin = request.headers.origin;
    if (!origin || !isTrustedOrigin(origin, url.toString())) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, (socket) => accept(socket, url));
  };

  const accept = (socket: WebSocket, url: URL) => {
    const browserSessionId = url.searchParams.get(STUDIO_CONNECTION_QUERY.browserSessionId);
    if (url.searchParams.get(STUDIO_CONNECTION_QUERY.token) !== options.token.value) {
      socket.close(STUDIO_CONNECTION_CLOSE_CODES.signedOut, 'Missing or invalid local Studio API token.');
      return;
    }
    if (!browserSessionId) {
      socket.close(STUDIO_CONNECTION_CLOSE_CODES.policyViolation, 'The connection must name its browser session.');
      return;
    }
    if (connections.size >= STUDIO_CONNECTION_MAX_CONNECTIONS) {
      socket.close(STUDIO_CONNECTION_CLOSE_CODES.tooManyConnections, 'Studio already has the most tabs it connects.');
      return;
    }
    const connection = new LocalStudioConnection({ socket, browserSessionId, store: options.store, coordination, connections, log });
    connections.add(connection);
    socket.on('message', (data, isBinary) => connection.receive(data, isBinary));
    socket.on('close', () => connection.closed());
  };

  options.server.on('upgrade', onUpgrade);
  const follow = setInterval(() => {
    for (const connection of connections) connection.follow();
  }, LOG_FOLLOW_INTERVAL_MS);
  const silentCheck = setInterval(() => {
    for (const connection of connections) connection.closeIfSilent();
  }, SILENT_CHECK_INTERVAL_MS);
  follow.unref();
  silentCheck.unref();

  return {
    close() {
      clearInterval(follow);
      clearInterval(silentCheck);
      options.server.off('upgrade', onUpgrade);
      for (const connection of connections) connection.close(STUDIO_CONNECTION_CLOSE_CODES.normal, 'Studio is stopping.');
      sockets.close();
    },
  };
}

/** One tab's connection: Core's host for it, with the cursor the follower sends from. */
class LocalStudioConnection implements StudioConnectionHost {
  readonly browserSessionId: string;
  readonly #socket: WebSocket;
  readonly #store: LocalStudioBrowserSessionStore;
  readonly #coordination: StudioCoordinationService;
  readonly #connections: Set<LocalStudioConnection>;
  readonly #log: (message: string) => void;
  #state: StudioConnectionState = initialStudioConnectionState(new Date());
  #cursor: string | null = null;
  #lastSeenAt = Date.now();
  /** Handles this connection's messages, follows and close one at a time, in order. */
  #queue: Promise<void> = Promise.resolve();

  constructor(input: {
    socket: WebSocket;
    browserSessionId: string;
    store: LocalStudioBrowserSessionStore;
    coordination: StudioCoordinationService;
    connections: Set<LocalStudioConnection>;
    log: (message: string) => void;
  }) {
    this.#socket = input.socket;
    this.browserSessionId = input.browserSessionId;
    this.#store = input.store;
    this.#coordination = input.coordination;
    this.#connections = input.connections;
    this.#log = input.log;
  }

  readState(): StudioConnectionState {
    return this.#state;
  }

  writeState(state: StudioConnectionState): void {
    this.#state = state;
  }

  send(message: StudioConnectionServerMessage): void {
    this.#cursor = message.nextCursor;
    this.#socket.send(JSON.stringify(message));
  }

  close(code: StudioConnectionCloseCode, reason: string): void {
    this.#socket.close(code, reason);
  }

  async readPresence(): Promise<StudioBrowserSession | null> {
    return this.#store.read(this.browserSessionId);
  }

  async savePresence(session: StudioBrowserSession): Promise<void> {
    await this.#store.save(session);
  }

  hasOtherOpenConnection(): boolean {
    return [...this.#connections].some((other) => other !== this && other.browserSessionId === this.browserSessionId);
  }

  receive(data: RawData, isBinary: boolean): void {
    this.#lastSeenAt = Date.now();
    const text = isBinary ? null : rawText(data);
    if (text === STUDIO_CONNECTION_PING) {
      this.#socket.send(STUDIO_CONNECTION_PONG);
      return;
    }
    const message = text ?? new ArrayBuffer(0);
    this.#run(() => handleStudioConnectionMessage({ host: this, coordination: this.#coordination, message, now: new Date() }));
  }

  /** Sends the events written since this tab's cursor, if any. */
  follow(): void {
    if (!this.#state.opened) {
      return;
    }
    this.#run(async () => {
      // The cursor as it stands after the work queued before this follow.
      const after = this.#cursor;
      if (after === null) return;
      const read = await this.#coordination.readStudioEvents({ after });
      if (read.events.length > 0 || read.resetCursor) {
        this.send(studioConnectionEventsMessage(read));
      }
    });
  }

  closeIfSilent(): void {
    if (Date.now() - this.#lastSeenAt > STUDIO_CONNECTION_SILENT_AFTER_MS) {
      this.#socket.terminate();
    }
  }

  closed(): void {
    this.#connections.delete(this);
    this.#run(() => handleStudioConnectionClose({ host: this, now: new Date() }));
  }

  #run(work: () => Promise<void>): void {
    this.#queue = this.#queue.then(work).catch((error: unknown) => {
      this.#log(`Studio connection ${this.browserSessionId} failed: ${error instanceof Error ? error.message : String(error)}`);
      this.#socket.close(STUDIO_CONNECTION_CLOSE_CODES.internalError, 'Studio could not handle the connection.');
    });
  }
}

function rawText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data as ArrayBuffer).toString('utf8');
}
