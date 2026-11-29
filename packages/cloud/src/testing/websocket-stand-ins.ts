// Node test stand-ins for the Workers WebSocket APIs the cloud code uses: WebSocketPair, the
// attachment calls of a server end, WebSocketRequestResponsePair, and a Response with status 101
// that carries the client end. A Durable Object stand-in hands a server end to `hibernation` when
// it accepts it with ctx.acceptWebSocket, which then receives what the client end sends.

type CloseEvent = { code: number; reason: string };
type MessageEvent = { data: string | ArrayBuffer };

/** Where a server end accepted with ctx.acceptWebSocket delivers what reaches it. */
export interface HibernationDelivery {
  message(socket: TestWebSocket, data: string | ArrayBuffer): void;
  close(socket: TestWebSocket, code: number, reason: string): void;
}

export class TestWebSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  readyState = TestWebSocket.OPEN;
  peer: TestWebSocket | null = null;
  hibernation: HibernationDelivery | null = null;
  /** What reached this end when it is not accepted by a Durable Object, as a test client reads it. */
  readonly received: (string | ArrayBuffer)[] = [];
  closeEvent: CloseEvent | null = null;
  #attachment: unknown = null;
  readonly #listeners = new Map<string, ((event: MessageEvent | CloseEvent) => void)[]>();

  accept(): void {}

  send(data: string | ArrayBuffer): void {
    if (this.readyState !== TestWebSocket.OPEN) throw new Error('The WebSocket is not open.');
    if (this.peer) this.peer.#receive(data);
  }

  close(code = 1000, reason = ''): void {
    if (this.readyState === TestWebSocket.CLOSED) return;
    this.readyState = TestWebSocket.CLOSED;
    if (this.peer) this.peer.#closedByPeer(code, reason);
  }

  serializeAttachment(value: unknown): void {
    this.#attachment = structuredClone(value);
  }

  deserializeAttachment(): unknown {
    return this.#attachment === null ? null : structuredClone(this.#attachment);
  }

  addEventListener(type: 'message' | 'close', listener: (event: MessageEvent | CloseEvent) => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }

  #receive(data: string | ArrayBuffer): void {
    if (this.hibernation) {
      this.hibernation.message(this, data);
      return;
    }
    this.received.push(data);
    for (const listener of this.#listeners.get('message') ?? []) listener({ data });
  }

  #closedByPeer(code: number, reason: string): void {
    if (this.readyState === TestWebSocket.CLOSED && this.closeEvent) return;
    this.readyState = TestWebSocket.CLOSED;
    this.closeEvent = { code, reason };
    if (this.hibernation) {
      this.hibernation.close(this, code, reason);
      return;
    }
    for (const listener of this.#listeners.get('close') ?? []) listener({ code, reason });
  }
}

class TestWebSocketPair {
  0: TestWebSocket;
  1: TestWebSocket;

  constructor() {
    this[0] = new TestWebSocket();
    this[1] = new TestWebSocket();
    this[0].peer = this[1];
    this[1].peer = this[0];
  }
}

class TestWebSocketRequestResponsePair {
  constructor(readonly request: string, readonly response: string) {}
}

const NodeResponse = globalThis.Response;

/** Response as the Workers runtime has it: status 101 is allowed, with the client end as `webSocket`. */
class WorkersResponse extends NodeResponse {
  constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: TestWebSocket | null }) {
    super(body, init?.status === 101 ? { ...init, status: 200 } : init);
    Object.defineProperty(this, 'webSocket', { value: init?.webSocket ?? null });
    if (init?.status === 101) Object.defineProperty(this, 'status', { value: 101 });
  }

  // Responses fetch makes are Node's own, and are Responses too.
  static [Symbol.hasInstance](value: unknown): boolean {
    return value instanceof NodeResponse;
  }
}

Object.assign(globalThis, {
  WebSocketPair: TestWebSocketPair,
  WebSocketRequestResponsePair: TestWebSocketRequestResponsePair,
  Response: WorkersResponse,
});
