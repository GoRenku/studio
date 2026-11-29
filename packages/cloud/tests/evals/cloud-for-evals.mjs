// Renku Cloud for agent evals (Q3), on this computer and on loopback only.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startEvalControl } from './eval-control.mjs';
import { buildEvalFixture, checkEvalSetup, writeAgentFiles } from './eval-fixtures.mjs';
import { initRenkuHome, runLocalRenku } from './eval-renku.mjs';
import { startEvalWorker } from './eval-worker.mjs';
import { startFakeProvider } from './fake-provider-mcp.mjs';
import { startRecordingMcpFront, startStatelessMcpServer } from './mcp-over-http.mjs';
import { copyProjectFromCloud, placeProjectInCloud } from './project-moves.mjs';
import { connectWorkerAgent } from './worker-agent.mjs';

/** The one invited person of an eval's Worker. */
const EVAL_PERSON = { workosUserId: 'user_cloud_eval', email: 'director@example.test' };

/**
 * Starts Renku Cloud for one eval: the Worker of packages/cloud in
 * Wrangler's local runtime with Engines' fictional providers, the fixture
 * Project built on the eval person's computer and moved into their account
 * with `renku cloud upload`, the recording front of its /mcp, the fake acme
 * provider's MCP server and the runner's eval control. Options: `fixture`
 * (from EVAL_FIXTURES), `workspace` (the agent's working folder; agent files
 * go under its `inbox/`), `skillsRoot` (the studio-skills checkout the Worker
 * bundles), `agentFiles` (from AGENT_FILE_SETS) and `providerJobMs` (how long
 * each fake provider job runs). Answers the addresses an eval runner needs
 * (`mcpUrl`, `providerMcpUrl`, `evalControlUrl`, `project: { name, folder }`,
 * `ids`) and `close()`, which stops everything and removes the state folder.
 */
export async function startCloudForEvals({ fixture, workspace, skillsRoot, agentFiles, providerJobMs }) {
  checkEvalSetup({ fixture, agentFiles });
  const stateFolder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cloud-eval-')));
  const closers = [() => fs.rm(stateFolder, { recursive: true, force: true })];
  const close = async () => {
    for (const closeOne of closers.splice(0).reverse()) await closeOne();
  };
  try {
    const computer = { homeDir: path.join(stateFolder, 'computer'), library: path.join(stateFolder, 'computer', 'library'), inputFolder: path.join(stateFolder, 'fixture-input') };
    await initRenkuHome(computer.homeDir, computer.library);
    const { projectName, ids } = await buildEvalFixture(fixture, computer);
    await writeAgentFiles(workspace, agentFiles);
    const worker = await startEvalWorker({ stateFolder, skillsRoot, person: EVAL_PERSON });
    closers.push(worker.stop);
    const workerAgent = await connectWorkerAgent(worker);
    closers.push(workerAgent.close);
    const moves = { computer, projectName, worker, workerAgent };
    await placeProjectInCloud(moves);
    const front = await startRecordingMcpFront({ workerOrigin: worker.origin, agentToken: worker.agentToken });
    closers.push(front.close);
    const provider = await startFakeProvider({ jobDurationMs: providerJobMs });
    closers.push(provider.close);
    const providerMcp = await startStatelessMcpServer(() => provider.createServer());
    closers.push(providerMcp.close);
    const projectFolder = path.join(computer.library, projectName);
    const evalControl = await startEvalControl({
      records: () => ({ renku: front.traffic, provider: provider.records() }),
      copyProject: () => copyProjectFromCloud(moves),
      runRenku: (args) => runLocalRenku(computer.homeDir, args, projectFolder),
    });
    closers.push(evalControl.close);
    return {
      mcpUrl: `${front.origin}/mcp`,
      providerMcpUrl: `${providerMcp.origin}/mcp`,
      evalControlUrl: evalControl.origin,
      project: { name: projectName, folder: projectFolder },
      ids,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
