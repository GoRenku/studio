import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ACME_MODELS, createAcmeMediaProvider } from '@gorenku/studio-engines/testing';
import type { JsonValue, ProviderExecutionContext } from '@gorenku/studio-engines';
import { z } from 'zod';
import { sendBytes, sendError, startLoopbackServer, type LoopbackServer } from './loopback-server.js';

/** One tool call the agent made to the provider's MCP server. */
export interface FakeProviderRequest {
  tool: 'submit' | 'status' | 'result' | 'schema' | 'price';
  input: Record<string, unknown>;
}

/** A link in a submitted request that the provider fetched, as a real provider fetches its reference inputs. */
export interface FetchedProviderInput {
  url: string;
  status: number;
  contentType: string | null;
  bytes: Buffer;
}

/**
 * The fictional acme provider behind its MCP tools: its jobs, the files they
 * make (served on loopback), every request and the most jobs it had running
 * at once. `createServer` gives one MCP server over this shared state for each
 * connection.
 */
export interface FakeProvider {
  requests: readonly FakeProviderRequest[];
  /** Every link the provider fetched from submitted requests, in order. */
  fetchedInputs: readonly FetchedProviderInput[];
  peakRunningJobs(): number;
  createServer(): McpServer;
  close(): Promise<void>;
}

/**
 * A provider's own MCP server, as the agent's AI app connects to it in the
 * cloud, for the fictional acme routes. Results are the acme provider's
 * deterministic files, served on loopback. It records every request and the
 * most jobs it had running at once.
 */
export interface FakeProviderMcp {
  client: Client;
  requests: readonly FakeProviderRequest[];
  /** Every link the provider fetched from submitted requests, in order. */
  fetchedInputs: readonly FetchedProviderInput[];
  peakRunningJobs(): number;
  call<T>(tool: FakeProviderRequest['tool'], input: Record<string, unknown>): Promise<T>;
  close(): Promise<void>;
}

interface FakeJob {
  jobId: string;
  model: string;
  status: 'running' | 'completed';
  files: { name: string; contentType: string; bytes: Buffer }[];
}

interface ProviderState {
  jobs: Map<string, FakeJob>;
  requests: FakeProviderRequest[];
  fetchedInputs: FetchedProviderInput[];
  peak: number;
  results: LoopbackServer | null;
  outputRoot: string;
  jobDurationMs: number;
  timers: Set<ReturnType<typeof setTimeout>>;
}

const acme = createAcmeMediaProvider();

/** `jobDurationMs` is how long each job stays running after it is submitted. */
export async function startFakeProviderMcp(options: { jobDurationMs?: number } = {}): Promise<FakeProviderMcp> {
  const provider = await startFakeProvider(options);
  const client = new Client({ name: 'scenario-agent', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await provider.createServer().connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    requests: provider.requests,
    fetchedInputs: provider.fetchedInputs,
    peakRunningJobs: provider.peakRunningJobs,
    async call<T>(tool: FakeProviderRequest['tool'], input: Record<string, unknown>): Promise<T> {
      const result = (await client.callTool({ name: tool, arguments: input })) as CallToolResult;
      if (result.isError) {
        throw new Error(`acme ${tool} failed: ${JSON.stringify(result.structuredContent)}`);
      }
      return result.structuredContent as T;
    },
    async close() {
      await client.close();
      await provider.close();
    },
  };
}

/** `jobDurationMs` is how long each job stays running after it is submitted. */
export async function startFakeProvider(options: { jobDurationMs?: number } = {}): Promise<FakeProvider> {
  const state: ProviderState = {
    jobs: new Map(), requests: [], fetchedInputs: [], peak: 0, results: null, timers: new Set(),
    outputRoot: await fs.mkdtemp(path.join(os.tmpdir(), 'renku-fake-provider-')),
    jobDurationMs: options.jobDurationMs ?? 25,
  };
  state.results = await startLoopbackServer(async (request, response, url) => {
    const [, jobId, name] = /^\/results\/([^/]+)\/([^/]+)$/.exec(url.pathname) ?? [];
    const file = state.jobs.get(jobId ?? '')?.files.find((candidate) => candidate.name === name);
    if (request.method !== 'GET' || !file) {
      sendError(response, 404, 'ACME_RESULT_NOT_FOUND', 'No such result file.');
      return;
    }
    sendBytes(request, response, file.bytes, { 'Content-Type': file.contentType });
  });
  return {
    requests: state.requests,
    fetchedInputs: state.fetchedInputs,
    peakRunningJobs: () => state.peak,
    createServer: () => createFakeProviderServer(state),
    async close() {
      state.timers.forEach((timer) => clearTimeout(timer));
      await state.results?.close();
      await fs.rm(state.outputRoot, { recursive: true, force: true });
    },
  };
}

function createFakeProviderServer(state: ProviderState): McpServer {
  const server = new McpServer({ name: 'acme-media', version: '1.0.0' });
  const model = z.enum(ACME_MODELS as [string, ...string[]]);
  const jobId = z.string().min(1);
  server.registerTool('submit', { description: 'Start one acme generation.', inputSchema: { model, input: z.record(z.string(), z.unknown()) } },
    (input) => recorded(state, 'submit', input, () => submit(state, input.model, input.input as JsonValue)));
  server.registerTool('status', { description: 'The status of one job.', inputSchema: { jobId } },
    (input) => recorded(state, 'status', input, async () => ({ jobId: input.jobId, status: requireJob(state, input.jobId).status })));
  server.registerTool('result', { description: 'The result files of a completed job.', inputSchema: { jobId } },
    (input) => recorded(state, 'result', input, async () => result(state, input.jobId)));
  server.registerTool('schema', { description: 'The input schema of one model.', inputSchema: { model } },
    (input) => recorded(state, 'schema', input, async () => ({ model: input.model, inputSchema: await acme.readInputSchema!(input.model, catalogContext()) })));
  server.registerTool('price', { description: 'The price of one model.', inputSchema: { model } },
    (input) => recorded(state, 'price', input, async () => ({ model: input.model, price: await acme.readPrice!(input.model, catalogContext()) })));
  return server;
}

async function recorded(state: ProviderState, tool: FakeProviderRequest['tool'], input: Record<string, unknown>, answer: () => Promise<Record<string, unknown>>): Promise<CallToolResult> {
  state.requests.push({ tool, input: structuredClone(input) });
  try {
    const structured = await answer();
    return { content: [{ type: 'text', text: JSON.stringify(structured) }], structuredContent: structured };
  } catch (error) {
    const failure = { code: (error as { code?: string }).code ?? 'ACME_REQUEST_FAILED', message: error instanceof Error ? error.message : String(error) };
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: failure }) }], structuredContent: { error: failure } };
  }
}

/** A valid request becomes a running job at once; it completes `jobDurationMs` after its files are made. */
async function submit(state: ProviderState, model: string, input: JsonValue): Promise<Record<string, unknown>> {
  await acme.validate({ model, input }, catalogContext());
  await fetchInputLinks(state, input);
  const jobId = `acme-job-${state.jobs.size + 1}`;
  const job: FakeJob = { jobId, model, status: 'running', files: [] };
  state.jobs.set(jobId, job);
  state.peak = Math.max(state.peak, [...state.jobs.values()].filter((candidate) => candidate.status === 'running').length);
  const execution = await acme.execute({ model, input }, { ...catalogContext(), outputDirectory: path.join(state.outputRoot, jobId) });
  job.files = await Promise.all(execution.artifacts.map(async (artifact) => ({
    name: path.basename(artifact.path), contentType: artifact.mimeType, bytes: await fs.readFile(artifact.path),
  })));
  const timer = setTimeout(() => {
    state.timers.delete(timer);
    state.jobs.get(jobId)!.status = 'completed';
  }, state.jobDurationMs);
  state.timers.add(timer);
  return { jobId, status: 'running' };
}

/** Fetches every link in the request, as a provider fetches its reference inputs before it starts. */
async function fetchInputLinks(state: ProviderState, value: JsonValue): Promise<void> {
  if (typeof value === 'string' && /^https?:\/\//.test(value)) {
    const response = await fetch(value);
    state.fetchedInputs.push({ url: value, status: response.status, contentType: response.headers.get('content-type'), bytes: Buffer.from(await response.arrayBuffer()) });
    return;
  }
  for (const entry of jsonChildren(value)) {
    await fetchInputLinks(state, entry);
  }
}

function jsonChildren(value: JsonValue): JsonValue[] {
  if (Array.isArray(value)) {
    return value;
  }
  return value !== null && typeof value === 'object' ? Object.values(value) : [];
}

function result(state: ProviderState, id: string): Record<string, unknown> {
  const job = requireJob(state, id);
  if (job.status !== 'completed') {
    throw Object.assign(new Error(`Job ${id} is still running.`), { code: 'ACME_JOB_RUNNING' });
  }
  return {
    jobId: id,
    files: job.files.map((file) => ({ url: `${state.results!.origin}/results/${id}/${file.name}`, contentType: file.contentType, size: file.bytes.length })),
  };
}

function requireJob(state: ProviderState, id: string): FakeJob {
  const job = state.jobs.get(id);
  if (!job) {
    throw Object.assign(new Error(`There is no job ${id}.`), { code: 'ACME_JOB_NOT_FOUND' });
  }
  return job;
}

/** The acme provider needs no key, cache or network; this is the least context its methods accept. */
function catalogContext(): Omit<ProviderExecutionContext, 'outputDirectory'> {
  return {
    credential: '',
    metadataCache: { read: async () => null, write: async () => undefined, remove: async () => undefined },
    fetch: globalThis.fetch,
    signal: new AbortController().signal,
    requestTimeoutMs: 1_000,
    operationTimeoutMs: 5_000,
  };
}
