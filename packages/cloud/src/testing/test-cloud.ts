// Node test stand-in for Renku Cloud in one process: the front door Worker's fetch with its
// bindings, and the AccountObject and ProjectObjects as in-process objects behind stand-in
// Durable Object namespaces (SQLite storage, alarms, blockConcurrencyWhile), so tool calls,
// object RPC and stored-object delivery run as they do on Cloudflare, without the network.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { AccountObject } from '../account-object/account-object.js';
import { resolveAccount } from '../accounts/accounts.js';
import { createOperatorAgentToken } from '../accounts/agent-tokens.js';
import worker from '../index.js';
import { ProjectObject } from '../project-object/project-object.js';
import type { PreviewBindings } from '../agent-tools/media-previews.js';
import { MemoryBucket } from './memory-bucket.js';
import { sqliteDurableStorage } from './sqlite-durable-storage.js';
import { staticAssetsFetcher } from './static-assets.js';

export const TEST_ORIGIN = 'https://renku-cloud.test';
const PERSON = { workosUserId: 'user_test_director', email: 'director@example.test' };

type ObjectClass<T> = new (ctx: DurableObjectState, env: Env) => T;

/** A Durable Object namespace whose objects live in this process; a stub waits for its object's start before each call. */
function objectNamespace<T extends object>(objectClass: ObjectClass<T>, env: () => Env) {
  const objects = new Map<string, { instance: T; ready: Promise<unknown> }>();
  const open = (name: string) => {
    let ready: Promise<unknown> = Promise.resolve();
    let alarm: number | null = null;
    const storage = Object.assign(sqliteDurableStorage(), {
      getAlarm: async () => alarm,
      setAlarm: async (at: number | Date) => void (alarm = Number(at)),
      deleteAlarm: async () => void (alarm = null),
    });
    const ctx = {
      id: { name, toString: () => name },
      storage,
      blockConcurrencyWhile: <R>(work: () => Promise<R>) => {
        const done = work();
        ready = ready.then(() => done);
        return done;
      },
    } as unknown as DurableObjectState;
    const instance = new objectClass(ctx, env());
    return { instance, get ready() { return ready; } };
  };
  return {
    getByName(name: string): T {
      const entry = objects.get(name) ?? open(name);
      objects.set(name, entry);
      return new Proxy({} as T, {
        // A stub is not a promise.
        get: (_target, method) => method === 'then' ? undefined : async (...args: unknown[]) => {
          await entry.ready;
          const member = (entry.instance as Record<PropertyKey, unknown>)[method] as (...callArgs: unknown[]) => unknown;
          return await member.apply(entry.instance, args);
        },
      });
    },
    /** The object itself, for a test that looks inside it. */
    instance(name: string): T | undefined {
      return objects.get(name)?.instance;
    },
  };
}

export interface TestCloud {
  env: Env;
  bucket: MemoryBucket;
  accountId: string;
  /** The front door's answer to a request, by path or full URL. */
  fetch(input: string, init?: RequestInit): Promise<Response>;
  /** An AI app connected to /mcp with an agent token, as `clientName` with the client capabilities given. */
  connect(clientName?: string, capabilities?: Record<string, unknown>): Promise<TestAgent>;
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
  const bucket = new MemoryBucket();
  const env = {
    RENKU_BUCKET: bucket,
    ASSETS: staticAssetsFetcher(),
    SESSION_SIGNING_KEY: 'test-session-signing-key',
    OPERATOR_TOKEN: 'test-operator-token',
    INVITED_EMAILS: PERSON.email,
    PUBLIC_ORIGIN: TEST_ORIGIN,
    AUTHKIT_DOMAIN: 'https://authkit.invalid',
    R2_ACCOUNT_ID: 'test-account',
    R2_BUCKET_NAME: 'renku-cloud',
    R2_ACCESS_KEY_ID: 'test-access-key',
    R2_SECRET_ACCESS_KEY: 'test-secret-key',
    ...options.previews,
  } as unknown as Env;
  Object.assign(env, {
    ACCOUNT_OBJECT: objectNamespace(AccountObject, () => env),
    PROJECT_OBJECT: objectNamespace(ProjectObject, () => env),
  });
  const account = await resolveAccount(env, { workosUserId: PERSON.workosUserId, user: { id: PERSON.workosUserId, email: PERSON.email } });
  const frontDoorFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), TEST_ORIGIN), init);
    // The front door reads none of Cloudflare's per-request properties.
    return await worker.fetch(request as Parameters<typeof worker.fetch>[0], env);
  };
  return {
    env,
    bucket,
    accountId: account.accountId,
    fetch: async (input, init) => await frontDoorFetch(input, init),
    async connect(clientName = 'claude-code', capabilities = {}) {
      const { token } = await createOperatorAgentToken(env, account, `${TEST_ORIGIN}/mcp`);
      const client = new Client({ name: clientName, version: '1.0.0' }, { capabilities });
      const transport = new StreamableHTTPClientTransport(new URL(`${TEST_ORIGIN}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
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
