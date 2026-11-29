import {
  STUDIO_CONNECTION_CLOSE_CODES,
  STUDIO_CONNECTION_MAX_CONNECTIONS,
  STUDIO_CONNECTION_PING,
  STUDIO_CONNECTION_PONG,
  STUDIO_CONNECTION_QUERY,
  type StudioConnectionCloseCode,
} from '@gorenku/studio-core/client';
import { StructuredError } from '@gorenku/studio-diagnostics';
import {
  createStudioCoordinationService,
  handleStudioConnectionClose,
  handleStudioConnectionMessage,
  initialStudioConnectionState,
  runWithCoreHost,
  type CoreHost,
  type StudioConnectionEventsMessage,
  type StudioConnectionHost,
  type StudioConnectionState,
} from '@gorenku/studio-core/server';
import type { AccountObjectBrowserSessions } from '../account-state/account-object-browser-sessions.js';
import type { StudioConnectionSocket, StudioConnectionSockets } from '../account-state/studio-connection-sockets.js';

/** A connection renews this long after it opened, chosen at random per connection so tabs that connected together do not renew together. */
const RENEW_AFTER_MS = { min: 50 * 60_000, max: 70 * 60_000 };
/** While tabs are connected, the alarm renews connections and checks for silent ones this often. */
const ALARM_INTERVAL_MS = 10 * 60_000;
const SOCKET_OPEN = 1;

/** What a connection keeps across hibernation, in its attachment. */
interface StudioSocketAttachment {
  browserSessionId: string;
  connectedAt: number;
  renewAt: number;
  state: StudioConnectionState;
}

/** The Durable Object calls the connections make; the AccountObject's state has them all. */
export type StudioConnectionObjectState = Pick<
  DurableObjectState,
  'acceptWebSocket' | 'getWebSockets' | 'getWebSocketAutoResponseTimestamp' | 'setWebSocketAutoResponse'
> & { storage: Pick<DurableObjectStorage, 'getAlarm' | 'setAlarm'> };

/** What the connections reach once the account's runtime is composed. */
export interface StudioConnectionRuntime {
  presence: AccountObjectBrowserSessions;
  coreHost: CoreHost;
}

/**
 * The account's Studio connections, held with Cloudflare's WebSocket
 * hibernation API so the AccountObject sleeps while tabs stay connected:
 * pings are answered by the runtime, attachments keep each connection's
 * state, and the object wakes only for a message, a close or the renewal
 * alarm. Core handles every message.
 */
export class AccountObjectStudioConnections implements StudioConnectionSockets {
  readonly #ctx: StudioConnectionObjectState;
  readonly #studioApiToken: () => Promise<string>;
  readonly #runtime: () => StudioConnectionRuntime;
  readonly #random: () => number;

  constructor(input: {
    ctx: StudioConnectionObjectState;
    studioApiToken: () => Promise<string>;
    runtime: () => StudioConnectionRuntime;
    random?: () => number;
  }) {
    this.#ctx = input.ctx;
    this.#studioApiToken = input.studioApiToken;
    this.#runtime = input.runtime;
    this.#random = input.random ?? Math.random;
  }

  /** The runtime answers a tab's ping without waking the object. */
  answerPingsWhileAsleep(): void {
    this.#ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(STUDIO_CONNECTION_PING, STUDIO_CONNECTION_PONG));
  }

  /**
   * Accepts the upgrade the front door forwarded. A refusal is a close code on
   * the accepted connection, since a browser cannot read a refused upgrade.
   */
  async accept(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const browserSessionId = url.searchParams.get(STUDIO_CONNECTION_QUERY.browserSessionId) ?? '';
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.#ctx.acceptWebSocket(server, browserSessionId ? [browserSessionId] : []);
    const refusal = await this.#refusal(url, browserSessionId);
    if (refusal) {
      server.close(refusal.code, refusal.reason);
      return new Response(null, { status: 101, webSocket: client });
    }
    const now = Date.now();
    const attachment: StudioSocketAttachment = {
      browserSessionId,
      connectedAt: now,
      renewAt: now + RENEW_AFTER_MS.min + this.#random() * (RENEW_AFTER_MS.max - RENEW_AFTER_MS.min),
      state: initialStudioConnectionState(new Date(now)),
    };
    server.serializeAttachment(attachment);
    if ((await this.#ctx.storage.getAlarm()) === null) {
      await this.#ctx.storage.setAlarm(now + ALARM_INTERVAL_MS);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async message(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const { coreHost } = this.#runtime();
    await runWithCoreHost(coreHost, () => handleStudioConnectionMessage({
      host: this.#host(socket),
      coordination: createStudioCoordinationService(),
      message,
      now: new Date(),
    }));
  }

  async closed(socket: WebSocket): Promise<void> {
    if (!readAttachment(socket)) {
      return;
    }
    await handleStudioConnectionClose({ host: this.#host(socket), now: new Date() });
  }

  /** The alarm: renews connections past their time, closes silent ones, forgets old tabs, and comes back while tabs remain. */
  async renew(): Promise<void> {
    const now = Date.now();
    for (const socket of this.#openSockets()) {
      const attachment = readAttachment(socket);
      if (attachment && now >= attachment.renewAt) {
        socket.close(STUDIO_CONNECTION_CLOSE_CODES.connectionAged, 'The connection renews.');
        await this.closed(socket);
      }
    }
    const { presence } = this.#runtime();
    await presence.list();
    presence.forgetClosed(now);
    if (this.#openSockets().length > 0) {
      await this.#ctx.storage.setAlarm(now + ALARM_INTERVAL_MS);
    }
  }

  broadcast(message: StudioConnectionEventsMessage): void {
    const text = JSON.stringify(message);
    for (const socket of this.#openSockets()) {
      if (readAttachment(socket)?.state.opened) {
        socket.send(text);
      }
    }
  }

  socketsOf(browserSessionId: string): StudioConnectionSocket[] {
    return this.#ctx.getWebSockets(browserSessionId).filter(isOpen).map((socket) => ({
      lastSeenMs: Math.max(this.#ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0, readAttachment(socket)?.connectedAt ?? 0),
      close: (code, reason) => socket.close(code, reason),
    }));
  }

  async #refusal(url: URL, browserSessionId: string): Promise<{ code: StudioConnectionCloseCode; reason: string } | null> {
    if (url.searchParams.get(STUDIO_CONNECTION_QUERY.token) !== (await this.#studioApiToken())) {
      return { code: STUDIO_CONNECTION_CLOSE_CODES.signedOut, reason: 'Missing or invalid Studio API token.' };
    }
    if (!browserSessionId) {
      return { code: STUDIO_CONNECTION_CLOSE_CODES.policyViolation, reason: 'The connection must name its browser session.' };
    }
    // The new connection is already among them.
    if (this.#openSockets().length > STUDIO_CONNECTION_MAX_CONNECTIONS) {
      return { code: STUDIO_CONNECTION_CLOSE_CODES.tooManyConnections, reason: 'This account already has the most Studio tabs connected.' };
    }
    return null;
  }

  #openSockets(): WebSocket[] {
    return this.#ctx.getWebSockets().filter(isOpen);
  }

  #host(socket: WebSocket): StudioConnectionHost {
    const attachment = () => {
      const current = readAttachment(socket);
      if (!current) {
        throw new StructuredError({
          code: 'CLOUD_STUDIO_CONNECTION_UNTRACKED',
          message: 'A Studio connection reached the account without the record it was accepted with.',
          suggestion: 'Reload Studio.',
        });
      }
      return current;
    };
    const browserSessionId = attachment().browserSessionId;
    const { presence } = this.#runtime();
    return {
      browserSessionId,
      readState: () => attachment().state,
      writeState: (state) => socket.serializeAttachment({ ...attachment(), state }),
      send: (message) => socket.send(JSON.stringify(message)),
      close: (code, reason) => socket.close(code, reason),
      readPresence: async () => presence.read(browserSessionId),
      savePresence: async (session) => presence.save(session),
      hasOtherOpenConnection: () => this.#ctx.getWebSockets(browserSessionId).some((other) => other !== socket && isOpen(other)),
    };
  }
}

function readAttachment(socket: WebSocket): StudioSocketAttachment | null {
  return socket.deserializeAttachment() as StudioSocketAttachment | null;
}

function isOpen(socket: WebSocket): boolean {
  return socket.readyState === SOCKET_OPEN;
}
