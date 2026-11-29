import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalCoreHost, initRenkuConfig, runWithCoreHost } from '@gorenku/studio-core/server';
import { runRenkuCli } from '@gorenku/studio-cli';
import { openTestCloud, type TestAgent, type TestCloud } from '../testing/test-cloud.js';
import type { BundledProductFiles } from '../product-files/bundled-product-file-source.js';
import { refusedCommandUseFor } from './refused-commands.js';

// The Default Model List that ships with the skills names Renku's providers;
// these tests compose fictional ones, so the shipped list names a fictional model.
vi.mock('../../generated/product-files.js', async (importOriginal) => {
  const shipped = (await importOriginal<{ default: BundledProductFiles }>()).default;
  const detail = { lowest: {}, mid: {}, highest: {} };
  // A fictional model on the fictional provider and on the built-in Codex provider, which only Codex sessions are offered.
  const defaultModels = {
    formatVersion: 2,
    generationTypes: {
      image: [{ model: 'acme-still', name: 'Acme Still', providers: [{ provider: 'acme', route: 'image-basic', detail }, { provider: 'codex', route: 'route/acme-still', detail }], recommendedFor: ['codex'] }],
      imageEdit: [],
      video: [],
      audio: [],
    },
  };
  return { default: { ...shipped, skills: { ...shipped.skills, 'skills/media-producer/references/default-models.json': JSON.stringify(defaultModels) } } };
});

type BatchAnswer = {
  status: string;
  results: { index: number; outcome: string; exitCode?: number; stdout?: string; stderr?: string; answer?: { url: string; path: string; characters: number } }[];
  error?: { code: string; message: string; issues?: { message: string }[] };
};

const CAST = {
  kind: 'castOperations',
  operations: [
    { operation: 'castMember.add', castMember: { key: 'ada', handle: 'ada', name: 'Ada', role: 'protagonist' } },
    { operation: 'castMember.add', castMember: { key: 'sima', handle: 'sima', name: 'Sima', role: 'supporting' } },
  ],
};
const CAST_FILE = 'tmp/operations/cast-operations.json';

let cloud: TestCloud;
let agent: TestAgent;
let local: { root: string; homeDir: string };

async function run(commands: { args: string[]; files?: Record<string, string> }[], extra: Record<string, unknown> = {}, as: TestAgent = agent): Promise<BatchAnswer> {
  return await as.call('renku_command', { commands, ...extra }) as BatchAnswer;
}

/** What the local renku program prints for the same arguments, in its Project folder, as a shell redirect writes it. */
async function localRenku(args: string[]): Promise<string> {
  let stdout = '';
  const projectFolder = path.join(local.root, 'movies', 'harbor');
  const previous = process.cwd();
  process.chdir(await fs.stat(projectFolder).then(() => projectFolder, () => local.root));
  try {
    await runWithCoreHost(createLocalCoreHost(), () => runRenkuCli(args, {
      homeDir: local.homeDir,
      io: { stdout: { log: (line) => void (stdout += `${line}\n`) }, stderr: { error: () => {} } },
    }));
  } finally {
    process.chdir(previous);
  }
  return stdout;
}

/** Generated ids differ between two Projects; everything else must match. */
function withoutGeneratedIds(text: string): string {
  return text.replace(/"[a-z]+(?:_[a-z]+)*_[0-9a-z]{8}"/g, '"<id>"');
}

async function download(url: string): Promise<string> {
  return await (await cloud.fetch(url)).text();
}

beforeEach(async () => {
  cloud = await openTestCloud();
  agent = await cloud.connect();
  const created = await run([
    { args: ['create', 'harbor', '--title', 'Harbor', '--json'] },
    { args: ['cast', 'apply', '--file', CAST_FILE, '--json'], files: { [CAST_FILE]: JSON.stringify(CAST) } },
  ]);
  expect(created.results.map((result) => result.outcome)).toEqual(['succeeded', 'succeeded']);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cloud-local-'));
  local = { root, homeDir: path.join(root, 'home') };
  await runWithCoreHost(createLocalCoreHost(), () => initRenkuConfig(path.join(root, 'movies'), { homeDir: local.homeDir }));
  await localRenku(['create', 'harbor', '--title', 'Harbor', '--json']);
  await fs.mkdir(path.join(root, 'movies', 'harbor', 'tmp', 'operations'), { recursive: true });
  await fs.writeFile(path.join(root, 'movies', 'harbor', CAST_FILE), JSON.stringify(CAST));
  await localRenku(['cast', 'apply', '--file', CAST_FILE, '--json']);
});

afterEach(async () => {
  await fs.rm(local.root, { recursive: true, force: true });
});

describe('running renku commands in the cloud objects', () => {
  it('A1: one command\'s answer is the local renku program\'s answer on the same project', async () => {
    const answer = await run([{ args: ['cast', 'list', '--json'] }]);
    expect(answer.status).toBe('completed');
    expect(answer.results).toMatchObject([{ index: 0, outcome: 'succeeded', exitCode: 0, stderr: '' }]);
    expect(withoutGeneratedIds(answer.results[0]!.stdout!)).toBe(withoutGeneratedIds(await localRenku(['cast', 'list', '--json'])));
  });

  it('A5: arguments are plain text: no pipe, redirect or variable reaches a shell, and a saved answer is filtered on the agent\'s computer', async () => {
    const piped = await run([{ args: ['cast', 'list', '--json', '|', 'jq', '.[0].name'] }]);
    // The pipe is an argument the CLI reads, not a shell's; the command answers as the CLI does.
    expect(piped.results[0]!.stdout ?? '').not.toContain('"Ada"\n');
    const saved = await run([{ args: ['cast', 'list', '--json'] }], { saveAnswers: true });
    const downloaded = JSON.parse(await download(saved.results[0]!.answer!.url)) as { name: string }[];
    const localFiltered = (JSON.parse(await localRenku(['cast', 'list', '--json'])) as { name: string }[]).map((member) => member.name);
    expect(downloaded.map((member) => member.name)).toEqual(localFiltered);
  });

  it('A6: every saved answer is byte-identical to the local renku output redirected to a file, as a one-hour link', async () => {
    const saved = await run([{ args: ['about', '--json'] }, { args: ['settings', 'show', '--json'] }], { saveAnswers: true });
    expect(saved.results.map((result) => [result.answer!.path, result.stdout])).toEqual([[expect.stringMatching(/^tmp\/answers\/[^/]+\/0\.txt$/), undefined], [expect.stringMatching(/\/1\.txt$/), undefined]]);
    expect(await download(saved.results[0]!.answer!.url)).toBe(await localRenku(['about', '--json']));
    expect(withoutGeneratedIds(await download(saved.results[1]!.answer!.url))).toBe(withoutGeneratedIds(await localRenku(['settings', 'show', '--json'])));
    expect(saved.results[0]!.answer!.characters).toBe((await localRenku(['about', '--json'])).length);
  });

  it('A7: each refused command and flag is refused with its reason, and a batch holding one runs nothing', async () => {
    const refused = await run([{ args: ['create', 'never-made', '--title', 'X'] }, { args: ['studio', 'start'] }, { args: ['cast', 'list', '--storage-root=/elsewhere'] }]);
    expect(refused.error).toMatchObject({ code: 'CLOUD_COMMAND_NOT_AVAILABLE' });
    expect(refused.error!.message).toContain('commands[1] (renku studio start), commands[2] (--storage-root)');
    expect(refused.error!.issues).toHaveLength(2);
    const projects = await run([{ args: ['project', 'open', 'never-made', '--json'] }]);
    expect(projects.results[0]!.outcome).toBe('failed');
  });

  it('I7: an answer too big for the batch\'s inline budget comes back as a file holding all of it', async () => {
    const castMembers = Array.from({ length: 400 }, (_, index) => ({
      operation: 'castMember.add',
      castMember: { key: `extra-${index}`, handle: `extra-${index}`, name: `Extra ${index} ${'of the harbor crowd '.repeat(8)}`.trim(), role: 'supporting' },
    }));
    const answer = await run([
      { args: ['cast', 'apply', '--file', 'tmp/operations/crowd.json', '--json'], files: { 'tmp/operations/crowd.json': JSON.stringify({ kind: 'castOperations', operations: castMembers }) } },
      { args: ['cast', 'list', '--json'] },
      { args: ['cast', 'list', '--json'] },
    ]);
    expect(answer.error).toBeUndefined();
    const [, first, second] = answer.results;
    expect(first!.stdout).toBeUndefined();
    expect(first!.answer!.characters).toBeGreaterThan(100_000);
    const listed = JSON.parse(await download(first!.answer!.url)) as unknown[];
    expect(listed).toHaveLength(402);
    expect(second!.answer!.path).not.toBe(first!.answer!.path);
  });

  it('shares the inline budget across the batch: an answer past what is left comes back as a file', async () => {
    const big = 'x'.repeat(60_000);
    const answer = await run([
      { args: ['about'], files: { 'tmp/big-a.txt': big } },
      { args: ['generation', 'models', 'guide', 'write', '--provider', 'acme', '--model', 'image-basic', '--file', 'tmp/big-a.txt', '--json'] },
      { args: ['generation', 'models', 'guide', 'show', '--provider', 'acme', '--model', 'image-basic', '--json'] },
      { args: ['generation', 'models', 'guide', 'show', '--provider', 'acme', '--model', 'image-basic', '--json'] },
    ]);
    expect(answer.results.map((result) => result.outcome)).toEqual(['succeeded', 'succeeded', 'succeeded', 'succeeded']);
    expect(answer.results[2]!.stdout!.length).toBeGreaterThan(60_000);
    expect(answer.results[3]!.stdout).toBeUndefined();
    expect(await download(answer.results[3]!.answer!.url)).toBe(answer.results[2]!.stdout);
  });

  it('stops at the first failed command unless the batch continues, and fails a command whose project does not exist in its place', async () => {
    const stopped = await run([{ args: ['cast', 'show', 'nobody', '--json'] }, { args: ['about', '--json'] }]);
    expect(stopped.results.map((result) => result.outcome)).toEqual(['failed', 'skipped']);
    const continued = await run([{ args: ['info', 'show', '--project', 'no-such-film', '--json'] }, { args: ['about', '--json'] }], { onFailure: 'continue' });
    expect(continued.results.map((result) => result.outcome)).toEqual(['failed', 'succeeded']);
    expect(JSON.parse(continued.results[0]!.stderr!)).toMatchObject({ error: { code: 'PROJECT_DATA020' } });
  });
});

describe('where each command runs', () => {
  it('sends each run of commands to the object of the Project it needs, the account\'s own commands to the account', async () => {
    const answer = await run([
      { args: ['create', 'lighthouse', '--title', 'Lighthouse', '--json'] },
      { args: ['info', 'show', '--json'] },
      { args: ['info', 'show', '--project', 'harbor', '--json'] },
      { args: ['project', 'open', 'harbor', '--json'] },
      { args: ['cast', 'list', '--json'] },
      { args: ['project', 'current', '--json'] },
      { args: ['studio', 'current', '--json'] },
    ]);
    expect(answer.results.map((result) => result.outcome)).toEqual(Array(7).fill('succeeded'));
    const titles = answer.results.slice(1, 3).map((result) => (JSON.parse(result.stdout!) as { project: { title: string } }).project.title);
    expect(titles).toEqual(['Lighthouse', 'Harbor']);
    expect((JSON.parse(answer.results[4]!.stdout!) as unknown[]).length).toBe(2);
    expect(JSON.parse(answer.results[5]!.stdout!)).toMatchObject({ project: { projectName: 'harbor' } });
    expect(JSON.parse(answer.results[6]!.stdout!)).toMatchObject({ studio: { url: 'https://renku-cloud.test' } });
  });

  it('lists the account\'s Projects in the account, sorted by title, as the local program lists its Project Library', async () => {
    const answer = await run([
      { args: ['create', 'lighthouse', '--title', 'A Lighthouse', '--json'] },
      { args: ['project', 'list', '--json'] },
      { args: ['project', 'current', '--json'] },
    ]);
    expect(answer.results.map((result) => result.outcome)).toEqual(['succeeded', 'succeeded', 'succeeded']);
    const library = JSON.parse(answer.results[1]!.stdout!) as { projects: { projectName: string; title: string }[] };
    expect(library.projects.map(({ projectName, title }) => ({ projectName, title }))).toEqual([
      { projectName: 'lighthouse', title: 'A Lighthouse' },
      { projectName: 'harbor', title: 'Harbor' },
    ]);
    const localLibrary = JSON.parse(await localRenku(['project', 'list', '--json'])) as { projects: { projectName: string; title: string }[] };
    expect(localLibrary.projects.map(({ projectName, title }) => ({ projectName, title }))).toEqual([{ projectName: 'harbor', title: 'Harbor' }]);
    expect(JSON.parse(answer.results[2]!.stdout!)).toMatchObject({ project: { projectName: 'lighthouse' } });
  });

  it('answers as the local program does for a Project name a new Project cannot take, and forgets a Project whose creation failed', async () => {
    const answer = await run([{ args: ['create', 'harbor', '--title', 'Again', '--json'] }, { args: ['create', 'Not Kebab', '--title', 'X', '--json'] }], { onFailure: 'continue' });
    expect(answer.results.map((result) => (JSON.parse(result.stderr!) as { error: { code: string } }).error.code)).toEqual(['PROJECT_DATA024', 'PROJECT_DATA025']);
    const library = await cloud.env.ACCOUNT_OBJECT.getByName(cloud.accountId).listLibrary();
    expect(library.ok && library.value.projects.map((project) => project.projectName)).toEqual(['harbor']);
  });

  it('runs a Project command with no current Project in the account, where Core answers as on a person\'s computer', async () => {
    await run([{ args: ['project', 'close', '--json'] }]);
    const answer = await run([{ args: ['cast', 'list', '--json'] }]);
    expect(JSON.parse(answer.results[0]!.stderr!)).toMatchObject({ error: { code: 'PROJECT_DATA202' } });
  });

  it('F1: runs every command for the AI app of the MCP session that sent it', async () => {
    const options = ['generation', 'route', 'options', '--project', 'harbor', '--purpose', 'image.create', '--type', 'image', '--file', 'skill:media-producer/references/default-models.json', '--json'];
    const providers = async (as: TestAgent) => {
      const answer = await run([{ args: options }], {}, as);
      expect(answer.results[0]!.outcome, answer.results[0]!.stderr).toBe('succeeded');
      return (JSON.parse(answer.results[0]!.stdout!) as { providers: { provider: string }[] }).providers.map((option) => option.provider);
    };
    expect(await providers(await cloud.connect('codex-mcp-client'))).toContain('codex');
    expect(await providers(agent)).not.toContain('codex');
  });

  it('G4: hands a preview to Studio through the account\'s Studio events: waiting with no tab on the project, delivered once one shows it', async () => {
    const review = 'tmp/operations/media-generation/harbor-dawn.json';
    const document = JSON.stringify({ provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt: 'A stone harbor at dawn.', request: { prompt: 'A stone harbor at dawn.' } });
    const preview = async () => {
      const answer = await run([{ args: ['generation', 'preview', 'show', '--file', review, '--json'], files: { [review]: document } }]);
      expect(answer.results[0]!.outcome, answer.results[0]!.stderr).toBe('succeeded');
      return JSON.parse(answer.results[0]!.stdout!) as { requestCount: number; studio: { delivery: string } };
    };
    expect(await preview()).toMatchObject({ requestCount: 1, studio: { delivery: 'waiting' } });

    const browser = await cloud.browser();
    const shell = await (await browser.fetch('/studio-api/projects/harbor')).json() as { project: { storageRoot: string; project: { id: string; projectName: string } } };
    const projectRef = { id: shell.project.project.id, name: shell.project.project.projectName, storageRoot: shell.project.storageRoot };
    const { socket } = await browser.openStudioConnection({ browserSessionId: 'studio_browser_harbor' });
    socket!.send(JSON.stringify({ type: 'studio.connection.open', engaged: true, presence: { projectRef, focus: { screen: 'movieStudio', selection: { type: 'projectInformation' } }, engagement: 'focused' } }));
    await cloud.accountObjects.settleWebSockets();
    expect(await preview()).toMatchObject({ studio: { delivery: 'delivered' } });
    const waiting = await (await browser.fetch(`/studio-api/studio/events/generation-previews/waiting?projectId=${projectRef.id}`)).json() as { previews: { prompt: string }[] };
    // Both requests wait for the tab to show them; the later preview of the same document replaces the earlier.
    expect(waiting.previews.map((shown) => shown.prompt)).toEqual(['A stone harbor at dawn.']);
  });

  it('L1: a price the agent found in the provider documentation is saved with no key, in the account, and read back', async () => {
    const price = {
      currency: 'USD',
      components: [{ unit: 'image', unitPriceUsd: 0.025, quantity: { kind: 'field', pointer: '/num_images', default: 1 } }],
      source: { kind: 'recorded', url: 'https://acme.invalid/models/image-basic', observedAt: '2026-11-14T00:00:00.000Z' },
      notes: [],
    };
    const recorded = await run([
      { args: ['generation', 'price', 'record', '--provider', 'acme', '--model', 'image-basic', '--file', 'tmp/price.json', '--json'], files: { 'tmp/price.json': JSON.stringify(price) } },
    ]);
    expect(recorded.results[0]!.outcome, recorded.results[0]!.stderr).toBe('succeeded');
    const shown = await run([{ args: ['generation', 'price', 'show', '--provider', 'acme', '--model', 'image-basic', '--json'] }], {}, await cloud.connect());
    expect(JSON.parse(shown.results[0]!.stdout!)).toMatchObject({ price: { price: { components: [{ unitPriceUsd: 0.025 }], source: { kind: 'recorded' } } } });
  });
});

describe('renku_command refusals', () => {
  it.each([
    [['studio', 'start'], 'renku studio start'],
    [['--project', 'movie', 'generation', 'execute', '--file', 'tmp/x.json'], 'renku generation execute'],
    [['generation', 'recover'], 'renku generation recover'],
    [['init', '/home/renku'], 'renku init'],
    [['credentials', 'status'], 'renku credentials'],
    [['codex', 'permissions'], 'renku codex permissions'],
    [['update', 'skills'], 'renku update'],
    [['cloud', 'sign-in'], 'renku cloud'],
    [['telemetry', 'enable'], 'renku telemetry enable'],
    [['telemetry', 'disable'], 'renku telemetry disable'],
    [['cast', 'list', '--storage-root', '/elsewhere'], '--storage-root'],
    [['cast', 'list', '--storage-root=/elsewhere'], '--storage-root'],
    [['cast', 'apply', '--file', '-'], '--file -'],
    [['cast', 'apply', '--file=-'], '--file -'],
  ])('A7: refuses %j with its reason', (args, name) => {
    const refusal = refusedCommandUseFor(args);
    expect(refusal?.name).toBe(name);
    expect(refusal?.reason.length).toBeGreaterThan(20);
  });

  it.each([
    [['studio', 'current', '--json']],
    [['cast', 'list', '--json']],
    [['telemetry', 'status']],
    [['generation', 'preview', 'show', '--file', 'tmp/x.json']],
  ])('allows %j', (args) => {
    expect(refusedCommandUseFor(args)).toBeUndefined();
  });
});
