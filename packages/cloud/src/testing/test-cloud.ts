// Node test stand-in for Renku Cloud in one process: the front door Worker's fetch with its
// bindings, and the AccountObject and ProjectObjects as in-process objects behind stand-in
// Durable Object namespaces (SQLite storage, alarms, blockConcurrencyWhile), so tool calls,
// object RPC and stored-object delivery run as they do on Cloudflare, without the network
// beyond 127.0.0.1, where a stand-in WorkOS API answers the membership check.
// Point-in-time restore, which local workerd lacks too, is stood in for by storage snapshots:
// `captureBookmarks` keeps one of every object's storage, a bookmark names one, and an object
// reset with `ctx.abort()` starts again on its next call, from the bookmark it was pointed at.
// Every call to an object and to the bucket is recorded with who made it (`calls`), so tests
// can hold a request to its budget of calls.
import { AsyncLocalStorage } from 'node:async_hooks';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { AccountObject } from '../account-object/account-object.js';
import { resolveAccount } from '../accounts/accounts.js';
import { createOperatorAgentToken } from '../accounts/agent-tokens.js';
import worker from '../index.js';
import { ProjectObject } from '../project-object/project-object.js';
import type { PreviewBindings } from '../agent-tools/media-previews.js';
import { startFakeWorkosApi, type FakeWorkosApi } from '../../tests/fake-workos-api.mjs';
import { MemoryBucket } from './memory-bucket.js';
import { sqliteDurableStorage, type StorageSnapshot, type TestDurableStorage } from './sqlite-durable-storage.js';
import { staticAssetsFetcher } from './static-assets.js';
import { TestWebSocket } from './websocket-stand-ins.js';

export const TEST_ORIGIN = 'https://renku-cloud.test';
const PERSON_EMAIL = 'director@example.test';
const WORKOS_API_KEY = 'test-workos-api-key';
const WORKOS_ORGANIZATION_ID = 'org_test_renku_cloud';

/** One stand-in WorkOS API per test process; each cloud's person becomes a member of it. */
let fakeWorkos: Promise<FakeWorkosApi> | undefined;
function sharedFakeWorkos(): Promise<FakeWorkosApi> {
  fakeWorkos ??= startFakeWorkosApi({ apiKey: WORKOS_API_KEY, organizationId: WORKOS_ORGANIZATION_ID, keepProcessAlive: false });
  return fakeWorkos;
}

type ObjectClass<T> = new (ctx: DurableObjectState, env: Env) => T;

/** Who makes a call: the front door Worker, or the class of the object whose code makes it. */
export type CallMaker = 'Worker' | 'AccountObject' | 'ProjectObject';

/** One call to an object's method or to the bucket, and who made it. */
export interface RecordedCall {
  from: CallMaker;
  to: 'AccountObject' | 'ProjectObject' | 'R2';
  method: string;
}

/** The object whose code runs now; outside every object, the Worker's. */
const callMakers = new AsyncLocalStorage<CallMaker>();

function callMaker(): CallMaker {
  return callMakers.getStore() ?? 'Worker';
}

/** The bucket's methods the cloud calls; each one is a request to R2. */
const BUCKET_METHODS = new Set(['head', 'get', 'put', 'delete', 'list', 'createMultipartUpload', 'resumeMultipartUpload']);

/** The bucket as the cloud's code sees it, recording each call. */
function recordingBucket(bucket: MemoryBucket, calls: RecordedCall[]): MemoryBucket {
  return new Proxy(bucket, {
    get: (target, property) => {
      const value = Reflect.get(target, property, target) as unknown;
      if (typeof value !== 'function' || !BUCKET_METHODS.has(String(property))) return value;
      return (...args: unknown[]) => {
        calls.push({ from: callMaker(), to: 'R2', method: String(property) });
        return (value as (...callArgs: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

/** A storage snapshot a bookmark names, with the time it was taken. */
interface Bookmark {
  atMs: number;
  snapshot: StorageSnapshot;
}

/**
 * A Durable Object namespace whose objects live in this process; a stub waits
 * for its object's start before each call, and reaches the object's current
 * instance, so a call after a reset starts the object again.
 */
function objectNamespace<T extends object>(objectClass: ObjectClass<T>, kind: 'AccountObject' | 'ProjectObject', env: () => Env, calls: RecordedCall[]) {
  const storages = new Map<string, TestDurableStorage & { bookmarks: Bookmark[]; restoreOnStart: StorageSnapshot | null }>();
  const objects = new Map<string, { instance: T; ready: Promise<unknown> }>();
  // An object's accepted WebSockets outlive its instance, as they outlive hibernation.
  const sockets = new Map<string, { socket: TestWebSocket; tags: string[] }[]>();
  const autoResponses = new Map<string, { request: string; response: string }>();
  const autoResponseTimes = new WeakMap<TestWebSocket, Date>();
  const deliveries: Promise<unknown>[] = [];
  const deliver = (name: string, method: 'webSocketMessage' | 'webSocketClose', args: unknown[]) => {
    const delivery = (async () => {
      const entry = current(name);
      await entry.ready;
      const handler = (entry.instance as Record<string, (...handlerArgs: unknown[]) => Promise<void>>)[method]!;
      await callMakers.run(kind, async () => await handler.apply(entry.instance, args));
    })();
    deliveries.push(delivery);
    return delivery;
  };
  const storageOf = (name: string) => {
    let storage = storages.get(name);
    if (!storage) {
      const bookmarks: Bookmark[] = [];
      const created = Object.assign(sqliteDurableStorage(), { bookmarks, restoreOnStart: null as StorageSnapshot | null });
      const bookmarkOf = (bookmark: string) => {
        const found = bookmarks[Number(bookmark.slice('bookmark-'.length))];
        if (!found) throw new Error(`Unknown bookmark ${bookmark}.`);
        return found;
      };
      storage = Object.assign(created, {
        getCurrentBookmark: async () => `bookmark-${bookmarks.push({ atMs: Date.now(), snapshot: created.snapshot() }) - 1}`,
        getBookmarkForTime: async (time: number | Date) => {
          const at = Number(time);
          const index = bookmarks.reduce((latest, bookmark, position) => (bookmark.atMs <= at ? position : latest), -1);
          if (index < 0) throw new Error(`No bookmark at or before ${new Date(at).toISOString()}.`);
          return `bookmark-${index}`;
        },
        onNextSessionRestoreBookmark: async (bookmark: string) => {
          created.restoreOnStart = bookmarkOf(bookmark).snapshot;
          return `bookmark-${bookmarks.push({ atMs: Date.now(), snapshot: created.snapshot() }) - 1}`;
        },
      });
      storages.set(name, storage);
    }
    return storage;
  };
  const open = (name: string) => {
    const storage = storageOf(name);
    if (storage.restoreOnStart) {
      storage.restore(storage.restoreOnStart);
      storage.restoreOnStart = null;
    }
    let ready: Promise<unknown> = Promise.resolve();
    const ctx = {
      id: { name, toString: () => name },
      storage,
      blockConcurrencyWhile: <R>(work: () => Promise<R>) => {
        const done = work();
        ready = ready.then(() => done);
        return done;
      },
      acceptWebSocket: (socket: TestWebSocket, tags: string[] = []) => {
        sockets.set(name, [...(sockets.get(name) ?? []), { socket, tags }]);
        socket.hibernation = {
          message: (from, data) => {
            const autoResponse = autoResponses.get(name);
            if (autoResponse && data === autoResponse.request) {
              autoResponseTimes.set(from, new Date());
              from.send(autoResponse.response);
              return;
            }
            void deliver(name, 'webSocketMessage', [from, data]);
          },
          close: (from, code, reason) => void deliver(name, 'webSocketClose', [from, code, reason, true]),
        };
      },
      getWebSockets: (tag?: string) => (sockets.get(name) ?? [])
        .filter((entry) => entry.socket.readyState !== TestWebSocket.CLOSED && (tag === undefined || entry.tags.includes(tag)))
        .map((entry) => entry.socket),
      setWebSocketAutoResponse: (pair: { request: string; response: string }) => {
        autoResponses.set(name, { request: pair.request, response: pair.response });
      },
      getWebSocketAutoResponseTimestamp: (socket: TestWebSocket) => autoResponseTimes.get(socket) ?? null,
      abort: (reason?: string) => {
        objects.delete(name);
        throw new Error(`The object was reset: ${reason ?? 'no reason'}`);
      },
    } as unknown as DurableObjectState;
    const instance = callMakers.run(kind, () => new objectClass(ctx, env()));
    return { instance, get ready() { return ready; } };
  };
  const current = (name: string) => {
    const entry = objects.get(name) ?? open(name);
    objects.set(name, entry);
    return entry;
  };
  return {
    getByName(name: string): T {
      current(name);
      return new Proxy({} as T, {
        // A stub is not a promise.
        get: (_target, method) => method === 'then' ? undefined : async (...args: unknown[]) => {
          calls.push({ from: callMaker(), to: kind, method: String(method) });
          const entry = current(name);
          await entry.ready;
          const member = (entry.instance as Record<PropertyKey, unknown>)[method] as (...callArgs: unknown[]) => unknown;
          return await callMakers.run(kind, async () => await member.apply(entry.instance, args));
        },
      });
    },
    /** The object itself, for a test that looks inside it. */
    instance(name: string): T | undefined {
      return objects.get(name)?.instance;
    },
    /** The object's storage, for a test that looks inside it. */
    storage(name: string): TestDurableStorage {
      return storageOf(name);
    },
    /** The object's alarm going off, as the platform runs it: the alarm is cleared, then `alarm()` runs. */
    async fireAlarm(name: string): Promise<void> {
      const entry = current(name);
      await entry.ready;
      await storageOf(name).deleteAlarm();
      await callMakers.run(kind, async () => await (entry.instance as { alarm(): Promise<void> }).alarm());
    },
    /** The object leaves memory, as a hibernating object does; its WebSockets stay connected. */
    hibernate(name: string): void {
      objects.delete(name);
    },
    /** Waits for the WebSocket messages and closes delivered so far to be handled. */
    async settleWebSockets(): Promise<void> {
      while (deliveries.length > 0) await deliveries.shift();
    },
    /** Every object's storage as it is now, for restores to times from now on. */
    captureBookmarks(): void {
      for (const storage of storages.values()) void storage.getCurrentBookmark();
    },
  };
}

/** The test stand-in of a Durable Object namespace. */
export type TestObjectNamespace<T extends object> = ReturnType<typeof objectNamespace<T>>;

export interface TestCloud {
  env: Env;
  bucket: MemoryBucket;
  /** Every call to an object or the bucket so far, in order. */
  calls: RecordedCall[];
  accountId: string;
  accountObjects: TestObjectNamespace<AccountObject>;
  projectObjects: TestObjectNamespace<ProjectObject>;
  /** A bearer token for the account, as `renku cloud sign-in` keeps one. */
  agentToken(): Promise<string>;
  /** The front door's answer to a request, by path or full URL. */
  fetch(input: string, init?: RequestInit): Promise<Response>;
  /**
   * An AI app connected to /mcp with an agent token, as `clientName` with the
   * client capabilities given; with `pluginVersion`, every request carries it
   * as a Renku Cloud plugin's connection file sends it.
   */
  connect(clientName?: string, capabilities?: Record<string, unknown>, options?: { pluginVersion?: string }): Promise<TestAgent>;
  /** A signed-in browser tab: the session cookie, and for Studio's changes its API token, sent from this origin. */
  browser(): Promise<TestBrowser>;
}

export interface TestBrowser {
  fetch(path: string, init?: RequestInit): Promise<Response>;
  /** Opens a Studio connection through the front door, as a tab does; the client end of the WebSocket, or the HTTP refusal. */
  openStudioConnection(input: { browserSessionId: string; token?: string; origin?: string }): Promise<{ response: Response; socket: TestWebSocket | null }>;
  /** A form the person posts from one of the front door's pages. */
  postForm(path: string, fields: Record<string, string>): Promise<Response>;
}

export interface TestAgent {
  client: Client;
  transport: StreamableHTTPClientTransport;
  /** A tool's structured answer; a tool error is answered as `{ error }`. */
  call(name: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** The whole tool result, for answers with images. */
  callRaw(name: string, input: Record<string, unknown>): Promise<CallToolResult>;
}

export async function openTestCloud(options: { previews?: PreviewBindings } = {}): Promise<TestCloud> {
  // A person of their own per cloud, so what the front door's isolate keeps by account starts empty.
  const PERSON = { workosUserId: `user_test_director_${crypto.randomUUID()}`, email: PERSON_EMAIL };
  const workos = await sharedFakeWorkos();
  workos.setMembership(PERSON.workosUserId, 'active');
  const bucket = new MemoryBucket();
  const calls: RecordedCall[] = [];
  const env = {
    RENKU_BUCKET: recordingBucket(bucket, calls),
    ASSETS: staticAssetsFetcher(),
    SESSION_SIGNING_KEY: 'test-session-signing-key',
    OPERATOR_TOKEN: 'test-operator-token',
    WORKOS_API_ORIGIN: workos.origin,
    WORKOS_API_KEY,
    WORKOS_ORGANIZATION_ID,
    PUBLIC_ORIGIN: TEST_ORIGIN,
    AUTHKIT_DOMAIN: 'https://authkit.invalid',
    R2_ACCOUNT_ID: 'test-account',
    R2_BUCKET_NAME: 'renku-cloud',
    R2_ACCESS_KEY_ID: 'test-access-key',
    R2_SECRET_ACCESS_KEY: 'test-secret-key',
    ...options.previews,
  } as unknown as Env;
  const accountObjects = objectNamespace(AccountObject, 'AccountObject', () => env, calls);
  const projectObjects = objectNamespace(ProjectObject, 'ProjectObject', () => env, calls);
  Object.assign(env, { ACCOUNT_OBJECT: accountObjects, PROJECT_OBJECT: projectObjects });
  const account = await resolveAccount(env, { workosUserId: PERSON.workosUserId, user: { id: PERSON.workosUserId, email: PERSON.email } });
  const frontDoorFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), TEST_ORIGIN), init);
    // The front door reads none of Cloudflare's per-request properties.
    return await worker.fetch(request as Parameters<typeof worker.fetch>[0], env);
  };
  return {
    env,
    bucket,
    calls,
    accountId: account.accountId,
    accountObjects,
    projectObjects,
    agentToken: async () => (await createOperatorAgentToken(env, account, `${TEST_ORIGIN}/mcp`)).token,
    fetch: async (input, init) => await frontDoorFetch(input, init),
    async browser() {
      const session = await frontDoorFetch('/operator/browser-sessions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(PERSON),
      });
      const cookie = session.headers.get('Set-Cookie')!.split(';')[0]!;
      const bootstrap = await frontDoorFetch('/studio-api/bootstrap', { headers: { Cookie: cookie, 'X-Renku-Studio-Bootstrap': '1' } });
      const { studioApiToken } = await bootstrap.json() as { studioApiToken: string };
      const signedIn = (init: RequestInit = {}) => ({ ...init, headers: { Cookie: cookie, Origin: TEST_ORIGIN, 'X-Renku-Studio-Token': studioApiToken, ...init.headers } });
      return {
        fetch: async (path, init) => await frontDoorFetch(path, signedIn(init)),
        postForm: async (path, fields) => await frontDoorFetch(path, signedIn({ method: 'POST', body: new URLSearchParams(fields) })),
        async openStudioConnection(input) {
          const query = new URLSearchParams({ token: input.token ?? studioApiToken, browserSessionId: input.browserSessionId });
          const response = await frontDoorFetch(`/studio-api/studio/connection?${query}`, {
            headers: { Cookie: cookie, Origin: input.origin ?? TEST_ORIGIN, Upgrade: 'websocket' },
          });
          return { response, socket: (response as Response & { webSocket?: TestWebSocket | null }).webSocket ?? null };
        },
      };
    },
    async connect(clientName = 'claude-code', capabilities = {}, options = {}) {
      const { token } = await createOperatorAgentToken(env, account, `${TEST_ORIGIN}/mcp`);
      const client = new Client({ name: clientName, version: '1.0.0' }, { capabilities });
      const pluginHeader: Record<string, string> = options.pluginVersion === undefined ? {} : { 'Renku-Plugin-Version': options.pluginVersion };
      const transport = new StreamableHTTPClientTransport(new URL(`${TEST_ORIGIN}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}`, ...pluginHeader } },
        fetch: frontDoorFetch,
      });
      await client.connect(transport);
      const callRaw = async (name: string, input: Record<string, unknown>) => (await client.callTool({ name, arguments: input })) as CallToolResult;
      return {
        client,
        transport,
        callRaw,
        call: async (name, input) => (await callRaw(name, input)).structuredContent as Record<string, unknown>,
      };
    },
  };
}
