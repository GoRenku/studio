import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { BusyState } from '../../src/activity/busy-state.js';
import { CommandRuns } from '../../src/agent-tools/command-runs.js';
import { linkBundledDefaultModelList } from '../../src/processes/bundled-default-model-list.js';
import { PROVIDER_INPUT_LINKS_PATH, providerInputLinksRoute } from '../../src/processes/control-routes/provider-input-links.js';
import { createMcpRequestListener } from '../../src/processes/mcp-process.js';
import { SavedMcpSessions } from '../../src/processes/mcp-sessions.js';
import { createCloudPanelMediaDelivery } from '../../src/processes/panel-media-links.js';
import { startFakeProvider, type FakeProvider } from '../scenarios/harness/fake-provider-mcp.js';
import { RENKU_TEST_CLI, renkuHomeEnvironment, runLocalRenku } from '../scenarios/harness/local-renku.js';
import { readJsonBody, sendError, sendJson, startLoopbackServer, type LoopbackServer } from '../scenarios/harness/loopback-server.js';
import { startMemoryLinks } from '../scenarios/harness/memory-links.js';
import { startMemoryStorage } from '../scenarios/harness/memory-storage.js';
import { createEvalFixture, writeAgentFiles } from './eval-fixtures.js';
import { startRecordingMcpProxy, startStatelessMcpServer, type McpTraffic } from './mcp-over-http.js';

export interface CloudForEvalsOptions {
  /** A fixture name from `EVAL_FIXTURES`. */
  fixture: string;
  /** The agent's working folder on its computer; agent files go under its `inbox/`. */
  workspace: string;
  /** Agent file set names from `AGENT_FILE_SETS`. */
  agentFiles: readonly string[];
  /** The studio-skills checkout bundled the way the image bundles it (`RENKU_SKILLS_ROOT`). */
  skillsRoot: string;
  /** How long each fake provider job runs. */
  providerJobMs: number;
}

/** What an eval runner needs to point an AI app at Renku Cloud and check the project afterwards. */
export interface CloudForEvalsAddresses {
  /** The sandbox's MCP server, as the cloud plugin's `cloud.mcp.json` names it. */
  mcpUrl: string;
  /** The fictional acme provider's own MCP server. */
  providerMcpUrl: string;
  /** `GET /records` and `POST /renku`, for the runner only. */
  evalControlUrl: string;
  project: { name: string; folder: string };
  ids: Record<string, string>;
}

export interface CloudForEvals extends CloudForEvalsAddresses {
  close(): Promise<void>;
}

/** Everything the eval's AI apps did, read by the runner's checks. */
export interface EvalRecords {
  renku: McpTraffic;
  provider: {
    requests: FakeProvider['requests'];
    peakRunningJobs: number;
    fetchedInputs: { url: string; status: number; contentType: string | null; size: number }[];
  };
}

/**
 * Renku Cloud for agent evals (Q3), in this process and on loopback only: the
 * sandbox's real MCP server with the cloud agent tools, the in-memory front
 * door's storage and links, the sandbox's provider-input link route, and the
 * fake acme provider's MCP server. There is no sign-in: it is test-only and
 * never listens beyond 127.0.0.1. The process becomes the fixture person's
 * Renku install, as the sandbox container is one person's.
 */
export async function startCloudForEvals(options: CloudForEvalsOptions): Promise<CloudForEvals> {
  const { project, ids } = await createEvalFixture(options.fixture);
  await writeAgentFiles(options.workspace, options.agentFiles);
  Object.assign(process.env, renkuHomeEnvironment(project.homeDir), { RENKU_EDITION: 'cloud', RENKU_SKILLS_ROOT: options.skillsRoot });
  await linkBundledDefaultModelList({ homeDir: project.homeDir });
  const storage = await startMemoryStorage();
  const links = await startMemoryLinks({ storage });
  const providerInputs = providerInputLinksRoute({ storage: storage.client, links: links.client });
  const control = await startLoopbackServer(async (request, response, url) => {
    if (request.method === 'POST' && url.pathname === PROVIDER_INPUT_LINKS_PATH) {
      await providerInputs(request, response);
      return;
    }
    sendError(response, 404, 'EVAL_CONTROL_ROUTE_UNKNOWN', `No sandbox control route for ${request.method} ${url.pathname}.`);
  });
  process.env.RENKU_PROVIDER_INPUT_LINKS_URL = `${control.origin}${PROVIDER_INPUT_LINKS_PATH}`;
  const sandboxMcp = await startSandboxMcp({
    panelMediaDelivery: createCloudPanelMediaDelivery(links.client, links.origin),
    agentTools: { runs: new CommandRuns(RENKU_TEST_CLI, new BusyState()), links: links.client, storage: storage.client },
  }, new SavedMcpSessions(path.join(project.root, 'mcp-sessions')));
  const front = await startRecordingMcpProxy(sandboxMcp.origin);
  const provider = await startFakeProvider({ jobDurationMs: options.providerJobMs });
  const providerMcp = await startStatelessMcpServer(() => provider.createServer());
  const evalControl = await startEvalControl(project.homeDir, project.projectFolder, () => readRecords(front.traffic, provider));
  return {
    mcpUrl: `${front.origin}/mcp`,
    providerMcpUrl: `${providerMcp.origin}/mcp`,
    evalControlUrl: evalControl.origin,
    project: { name: project.projectName, folder: project.projectFolder },
    ids,
    async close() {
      for (const server of [evalControl, providerMcp, front, sandboxMcp, control]) {
        await server.close();
      }
      await provider.close();
      await links.close();
      await storage.close();
      await project.close();
    },
  };
}

async function startSandboxMcp(options: Parameters<typeof createMcpRequestListener>[0], saved: SavedMcpSessions): Promise<LoopbackServer> {
  const server = createServer(createMcpRequestListener(options, saved));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

/** The runner's own door: the records so far, and renku commands run on the project as the person's local renku runs them. */
async function startEvalControl(homeDir: string, projectFolder: string, records: () => EvalRecords): Promise<LoopbackServer> {
  return await startLoopbackServer(async (request, response, url) => {
    if (request.method === 'GET' && url.pathname === '/records') {
      sendJson(response, 200, records());
      return;
    }
    if (request.method === 'POST' && url.pathname === '/renku') {
      const { args } = await readJsonBody<{ args?: unknown }>(request);
      if (!Array.isArray(args) || !args.every((arg) => typeof arg === 'string')) {
        sendError(response, 400, 'EVAL_RENKU_ARGS_INVALID', 'POST /renku takes { "args": [string, ...] }.');
        return;
      }
      sendJson(response, 200, await runLocalRenku(homeDir, args, projectFolder));
      return;
    }
    sendError(response, 404, 'EVAL_CONTROL_ROUTE_UNKNOWN', `No eval control route for ${request.method} ${url.pathname}.`);
  });
}

function readRecords(renku: McpTraffic, provider: FakeProvider): EvalRecords {
  return {
    renku,
    provider: {
      requests: provider.requests,
      peakRunningJobs: provider.peakRunningJobs(),
      fetchedInputs: provider.fetchedInputs.map((input) => ({ url: input.url, status: input.status, contentType: input.contentType, size: input.bytes.length })),
    },
  };
}
