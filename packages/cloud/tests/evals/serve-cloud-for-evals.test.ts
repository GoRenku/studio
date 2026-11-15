import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LAUNCHER = path.join(HERE, 'serve-cloud-for-evals.mjs');
const SKILLS_ROOT = path.resolve(process.env.RENKU_SKILLS_REPOSITORY || path.join(HERE, '..', '..', '..', '..', '..', 'studio-skills'));
const hasSkills = fs.existsSync(path.join(SKILLS_ROOT, 'skills'));
if (!hasSkills) {
  console.warn(`The eval launcher test needs the studio-skills repository, whose Skills the Worker bundles: none at ${SKILLS_ROOT}. Clone it there, or set RENKU_SKILLS_REPOSITORY.`);
}

interface Addresses {
  mcpUrl: string;
  providerMcpUrl: string;
  evalControlUrl: string;
  project: { name: string; folder: string };
  ids: Record<string, string>;
}

interface RenkuAnswer {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** The launcher as studio-skills' eval runner starts it: its own process, read through its first stdout line. */
describe.skipIf(!hasSkills)('the eval launcher', () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'renku-eval-launcher-workspace-'));
  let launcher: ChildProcess;
  let exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  let stderr = '';
  let addresses: Addresses;
  const clients: Client[] = [];

  beforeAll(async () => {
    launcher = spawn(process.execPath, [
      LAUNCHER, '--fixture', 'small-film-acme', '--workspace', workspace, '--skills-root', SKILLS_ROOT,
      '--agent-files', 'voice-samples', '--provider-job-ms', '50',
    ], { cwd: path.dirname(LAUNCHER), stdio: ['ignore', 'pipe', 'pipe'] });
    launcher.stderr!.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    exited = new Promise((resolve) => launcher.once('exit', (code, signal) => resolve({ code, signal })));
    const line = await Promise.race([
      firstLine(launcher),
      exited.then(({ code }) => Promise.reject(new Error(`the launcher exited with ${code} before it was ready:\n${stderr}`))),
    ]);
    addresses = JSON.parse(line) as Addresses;
  }, 180_000);

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    if (launcher.exitCode === null && launcher.signalCode === null) {
      launcher.kill('SIGKILL');
    }
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  async function connect(url: string, name: string): Promise<Client> {
    const client = new Client({ name, version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    clients.push(client);
    return client;
  }

  async function renku(args: string[]): Promise<RenkuAnswer> {
    const response = await fetch(`${addresses.evalControlUrl}/renku`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ args }) });
    expect(response.status).toBe(200);
    return await response.json() as RenkuAnswer;
  }

  it('prints the addresses, the fixture\'s ids and the computer\'s copy of the Project it placed in the account, and writes the agent files', () => {
    expect(addresses).toMatchObject({
      mcpUrl: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/),
      providerMcpUrl: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/),
      evalControlUrl: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/),
      project: { name: 'small-film' },
    });
    expect(Object.keys(addresses.ids).sort()).toEqual(['ada', 'adaProfile', 'arrivalScene', 'ben', 'dialogueTake', 'harbor', 'harborSheet', 'harborTake', 'previsPlan', 'shotListPlan', 'wideShot']);
    expect(fs.existsSync(path.join(addresses.project.folder, '.renku', 'project.sqlite'))).toBe(true);
    expect(fs.readdirSync(path.join(workspace, 'inbox', 'voices')).sort()).toEqual(['ada-low.mp3', 'ada-warm.mp3']);
  });

  it('serves the Project in the account through mcpUrl, signed in, with Engines\' fictional providers in the Worker', async () => {
    const agent = await connect(addresses.mcpUrl, 'claude-code');
    const review = 'tmp/operations/media-generation/harbor-dawn.json';
    const document = JSON.stringify({ provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt: 'A stone harbor at dawn.', request: { prompt: 'A stone harbor at dawn.' } });
    const result = await agent.callTool({ name: 'renku_command', arguments: { commands: [
      { args: ['cast', 'list', '--json'] },
      { args: ['settings', 'generation', 'show', '--type', 'image', '--json'] },
      { args: ['generation', 'validate', '--file', review, '--json'], files: { [review]: document } },
      { args: ['info', 'show', '--json'], files: { 'tmp/evals/facts.json': '{"route":"acme/image-basic"}' } },
    ] } });
    const report = result.structuredContent as { status: string; results: { outcome: string; stdout?: string; stderr?: string }[] };
    expect(report.status).toBe('completed');
    for (const answer of report.results) expect(answer.outcome, answer.stderr).toBe('succeeded');
    const [cast, imageType, validation] = report.results.map((answer) => JSON.parse(answer.stdout!));
    expect((cast as { handle: string }[]).map((member) => member.handle).sort()).toEqual(['ada', 'ben']);
    expect(JSON.stringify(imageType)).toContain('"acme"');
    expect(validation).toMatchObject({ valid: true });
  });

  it('records each client\'s name and tool call through mcpUrl, and the provider\'s requests, on GET /records', async () => {
    const provider = await connect(addresses.providerMcpUrl, 'claude-code');
    const schema = await provider.callTool({ name: 'schema', arguments: { model: 'image-basic' } });
    expect(schema.isError).toBeFalsy();
    const response = await fetch(`${addresses.evalControlUrl}/records`);
    expect(response.status).toBe(200);
    const records = await response.json() as { renku: { clients: string[]; calls: { tool: string; input: { commands?: { args: string[] }[] } }[] }; provider: { requests: { tool: string }[]; peakRunningJobs: number; fetchedInputs: unknown[] } };
    expect(records.renku.clients).toEqual(['claude-code']);
    expect(records.renku.calls.map((call) => call.tool)).toEqual(['renku_command']);
    expect(records.renku.calls[0]!.input.commands!.map((command) => command.args.slice(0, 2).join(' '))).toEqual(['cast list', 'settings generation', 'generation validate', 'info show']);
    expect(records.provider).toEqual({ requests: [{ tool: 'schema', input: { model: 'image-basic' } }], peakRunningJobs: 0, fetchedInputs: [] });
  });

  it('GET /records brought the account\'s copy down, tmp/ included, and POST /renku runs renku on it', async () => {
    expect(JSON.parse(fs.readFileSync(path.join(addresses.project.folder, 'tmp', 'evals', 'facts.json'), 'utf8'))).toEqual({ route: 'acme/image-basic' });
    const assets = await renku(['asset', 'list', '--project', addresses.project.name, '--owner', `location:${addresses.ids.harbor}`, '--json']);
    expect(assets.exitCode, assets.stderr).toBe(0);
    expect((JSON.parse(assets.stdout) as { items: { id: string }[] }).items.map((item) => item.id)).toEqual([addresses.ids.harborSheet]);
    const failed = await renku(['cast', 'list', '--no-such-flag', '--json']);
    expect(failed.exitCode).toBe(1);
    expect(JSON.parse(failed.stderr)).toMatchObject({ error: { code: 'CLI005' } });
  });

  it('refuses a /renku body without args, and routes it does not have', async () => {
    const refused = await fetch(`${addresses.evalControlUrl}/renku`, { method: 'POST', body: JSON.stringify({ args: 'cast list' }) });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: 'CLOUD_EVAL_RENKU_ARGS_INVALID' } });
    const unknown = await fetch(`${addresses.evalControlUrl}/records`, { method: 'DELETE' });
    expect(unknown.status).toBe(404);
  });

  it('stops on SIGTERM and removes its state folder', async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
    launcher.kill('SIGTERM');
    expect(await exited).toEqual({ code: 0, signal: null });
    expect(fs.existsSync(addresses.project.folder.split(`${path.sep}computer${path.sep}`)[0]!)).toBe(false);
  }, 60_000);
});

async function firstLine(child: ChildProcess): Promise<string> {
  for await (const line of createInterface({ input: child.stdout! })) {
    if (line.trim() !== '') return line;
  }
  throw new Error('the launcher closed its output without its addresses');
}
