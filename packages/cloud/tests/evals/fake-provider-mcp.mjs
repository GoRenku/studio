// A provider's own MCP server, as the agent's AI app connects to it beside
// Renku Cloud, for Engines' fictional acme routes. Results are the acme
// provider's deterministic files, served on loopback. It records every
// request, every link it fetched from a submitted request, and the most jobs
// it had running at once.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ACME_MODELS, createAcmeMediaProvider } from '@gorenku/studio-engines/testing';
import { z } from 'zod';
import { sendError, startLoopbackServer } from './loopback-http.mjs';

const acme = createAcmeMediaProvider();

/**
 * Starts the fake provider: `jobDurationMs` is how long each job stays
 * running after it is submitted. `createServer` gives one MCP server over the
 * shared state for each connection; `records()` is what the eval's checks read.
 */
export async function startFakeProvider({ jobDurationMs }) {
  const state = {
    jobs: new Map(), requests: [], fetchedInputs: [], peak: 0, timers: new Set(), jobDurationMs,
    outputRoot: await fs.mkdtemp(path.join(os.tmpdir(), 'renku-eval-provider-')),
    results: null,
  };
  state.results = await startLoopbackServer(async (request, response, url) => serveResult(state, request, response, url));
  return {
    createServer: () => createFakeProviderServer(state),
    records: () => ({
      requests: state.requests,
      peakRunningJobs: state.peak,
      fetchedInputs: state.fetchedInputs.map((input) => ({ url: input.url, status: input.status, contentType: input.contentType, size: input.size })),
    }),
    async close() {
      state.timers.forEach((timer) => clearTimeout(timer));
      await state.results.close();
      await fs.rm(state.outputRoot, { recursive: true, force: true });
    },
  };
}

async function serveResult(state, request, response, url) {
  const [, jobId, name] = /^\/results\/([^/]+)\/([^/]+)$/.exec(url.pathname) ?? [];
  const file = state.jobs.get(jobId ?? '')?.files.find((candidate) => candidate.name === name);
  if (request.method !== 'GET' || !file) {
    sendError(response, 404, 'ACME_RESULT_NOT_FOUND', 'No such result file.');
    return;
  }
  response.writeHead(200, { 'Content-Type': file.contentType, 'Content-Length': String(file.bytes.length) });
  response.end(file.bytes);
}

function createFakeProviderServer(state) {
  const server = new McpServer({ name: 'acme-media', version: '1.0.0' });
  const model = z.enum(ACME_MODELS);
  const jobId = z.string().min(1);
  server.registerTool('submit', { description: 'Start one acme generation.', inputSchema: { model, input: z.record(z.string(), z.unknown()) } },
    (input) => recorded(state, 'submit', input, () => submit(state, input.model, input.input)));
  server.registerTool('status', { description: 'The status of one job.', inputSchema: { jobId } },
    (input) => recorded(state, 'status', input, async () => ({ jobId: input.jobId, status: requireJob(state, input.jobId).status })));
  server.registerTool('result', { description: 'The result files of a completed job.', inputSchema: { jobId } },
    (input) => recorded(state, 'result', input, async () => result(state, input.jobId)));
  server.registerTool('schema', { description: 'The input schema of one model.', inputSchema: { model } },
    (input) => recorded(state, 'schema', input, async () => ({ model: input.model, inputSchema: await acme.readInputSchema(input.model, catalogContext()) })));
  server.registerTool('price', { description: 'The price of one model.', inputSchema: { model } },
    (input) => recorded(state, 'price', input, async () => ({ model: input.model, price: await acme.readPrice(input.model, catalogContext()) })));
  return server;
}

async function recorded(state, tool, input, answer) {
  state.requests.push({ tool, input: structuredClone(input) });
  try {
    const structured = await answer();
    return { content: [{ type: 'text', text: JSON.stringify(structured) }], structuredContent: structured };
  } catch (error) {
    const failure = { code: error?.code ?? 'ACME_REQUEST_FAILED', message: error instanceof Error ? error.message : String(error) };
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: failure }) }], structuredContent: { error: failure } };
  }
}

/** A valid request becomes a running job at once; it completes `jobDurationMs` after its files are made. */
async function submit(state, model, input) {
  await acme.validate({ model, input }, catalogContext());
  await fetchInputLinks(state, input);
  const jobId = `acme-job-${state.jobs.size + 1}`;
  const job = { jobId, model, status: 'running', files: [] };
  state.jobs.set(jobId, job);
  state.peak = Math.max(state.peak, [...state.jobs.values()].filter((candidate) => candidate.status === 'running').length);
  const execution = await acme.execute({ model, input }, { ...catalogContext(), outputDirectory: path.join(state.outputRoot, jobId) });
  job.files = await Promise.all(execution.artifacts.map(async (artifact) => ({
    name: path.basename(artifact.path), contentType: artifact.mimeType, bytes: await fs.readFile(artifact.path),
  })));
  const timer = setTimeout(() => {
    state.timers.delete(timer);
    job.status = 'completed';
  }, state.jobDurationMs);
  state.timers.add(timer);
  return { jobId, status: 'running' };
}

/** Fetches every link in the request, as a provider fetches its reference inputs before it starts. */
async function fetchInputLinks(state, value) {
  if (typeof value === 'string' && /^https?:\/\//.test(value)) {
    const response = await fetch(value);
    const bytes = Buffer.from(await response.arrayBuffer());
    state.fetchedInputs.push({ url: value, status: response.status, contentType: response.headers.get('content-type'), size: bytes.length });
    return;
  }
  for (const entry of jsonChildren(value)) {
    await fetchInputLinks(state, entry);
  }
}

function jsonChildren(value) {
  if (Array.isArray(value)) {
    return value;
  }
  return value !== null && typeof value === 'object' ? Object.values(value) : [];
}

function result(state, id) {
  const job = requireJob(state, id);
  if (job.status !== 'completed') {
    throw new StructuredError({ code: 'ACME_JOB_RUNNING', message: `Job ${id} is still running.` });
  }
  return {
    jobId: id,
    files: job.files.map((file) => ({ url: `${state.results.origin}/results/${id}/${file.name}`, contentType: file.contentType, size: file.bytes.length })),
  };
}

function requireJob(state, id) {
  const job = state.jobs.get(id);
  if (!job) {
    throw new StructuredError({ code: 'ACME_JOB_NOT_FOUND', message: `There is no job ${id}.` });
  }
  return job;
}

/** The acme provider needs no key, cache or network; this is the least context its methods accept. */
function catalogContext() {
  return {
    credential: '',
    metadataCache: { read: async () => null, write: async () => undefined, remove: async () => undefined },
    fetch: globalThis.fetch,
    signal: new AbortController().signal,
    requestTimeoutMs: 1_000,
    operationTimeoutMs: 5_000,
  };
}
