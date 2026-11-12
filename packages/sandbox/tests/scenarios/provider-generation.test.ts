import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProjectDataService } from '@gorenku/studio-core/server';
import type { CommandBatchReport, CommandResult } from '../../src/agent-tools/command-batch.js';
import { providerInputLinksRoute } from '../../src/processes/control-routes/provider-input-links.js';
import { fetchBytes, placeFile, uploadLocalFiles } from './harness/agent-files.js';
import { connectCloudAgent, type CloudAgent } from './harness/cloud-agent.js';
import { startFakeProviderMcp, type FakeProviderMcp } from './harness/fake-provider-mcp.js';
import { createSmallProject, writeScenarioMedia, type ScenarioMedia, type ScenarioProject } from './harness/fixtures.js';
import { runLocalRenkuJson } from './harness/local-renku.js';
import { startLoopbackServer, type LoopbackServer } from './harness/loopback-server.js';
import { compareProjects, createLocalTwin, type LocalTwin, type RenkuCommandStep } from './harness/parity.js';

const REVIEWS = 'tmp/operations/media-generation';
const REFERENCE = 'tmp/references/still.png';

interface NativeRequestAnswer {
  results: { review: string; provider: string; model: string; request: { model: string; input: Record<string, unknown> } }[];
}

interface RecordedJob {
  id: string;
  providerJobId: string;
  draftId: string | null;
  status: string;
}

interface ProviderResult {
  jobId: string;
  files: { url: string; contentType: string; size: number }[];
}

/** An agent in Renku Cloud, with the sandbox's provider-input link route its commands reach. */
interface CloudSession {
  agent: CloudAgent;
  control: LoopbackServer;
  close(): Promise<void>;
}

/**
 * Renku Cloud holds no provider keys: the agent sends Renku's exact native
 * request through the provider's own MCP server (here the fake acme one),
 * records the job, brings the outputs in and imports them with the job and
 * the provider's receipt.
 */
describe('F. Generation through the provider\'s MCP server', () => {
  let project: ScenarioProject;
  let provider: FakeProviderMcp;
  let media: ScenarioMedia;
  let session: CloudSession;
  let harborId: string;
  let adaId: string;

  beforeAll(async () => {
    project = await createSmallProject();
    provider = await startFakeProviderMcp();
    media = await writeScenarioMedia(path.join(project.root, 'agent-computer'));
    harborId = (await runLocalRenkuJson<{ id: string }[]>(project.homeDir, ['location', 'list'], project.projectFolder))[0]!.id;
    adaId = (await runLocalRenkuJson<{ id: string; handle: string }[]>(project.homeDir, ['cast', 'list'], project.projectFolder)).find((member) => member.handle === 'ada')!.id;
    session = await connectCloudSession(project);
    await uploadLocalFiles(session.agent, [{ file: media.png, folder: 'tmp/references' }]);
    await inCloud(session, () => session.agent.call('renku_command', { commands: [{ args: ['cast', 'list', '--json'] }] }));
  });

  afterAll(async () => {
    await session?.close();
    await provider?.close();
    await project?.close();
  });

  it('C6: the native request carries 24-hour links with the file\'s real type; the provider fetches them; provenance keeps no link', async () => {
    const review = reviewDocument('harbor-reference', { model: 'image-basic', mediaKind: 'image', prompt: 'A stone harbor at dawn', request: {
      num_images: 1,
      reference_image_urls: [{ $file: REFERENCE, mimeType: 'image/png', reviewLabel: 'Harbor still' }],
    } });

    const native = await nativeRequest(review);
    const link = native.request.input.reference_image_urls as string[];
    const { jobId } = await provider.call<{ jobId: string }>('submit', native.request);
    const fetched = provider.fetchedInputs.find((input) => input.url === link[0]);
    const job = await recordJob(review, jobId);
    const files = await finishedFiles(jobId);
    await bringIn(files, [`${jobId}-harbor.png`]);
    const [imported] = await cloud([{
      args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harborId}`, '--source', `tmp/media/${jobId}-harbor.png`, '--title', 'Harbor reference sheet', '--job', job.id, '--receipt', review.receiptPath, '--json'],
      files: { [review.receiptPath]: JSON.stringify({ requestId: jobId }) },
    }]);

    expect(native).toMatchObject({ review: review.path, provider: 'acme', model: 'image-basic', request: { model: 'image-basic', input: { prompt: 'A stone harbor at dawn', num_images: 1 } } });
    expect(link).toEqual([expect.stringMatching(/\/cloud\/links\/provider-input\/[^/]+$/)]);
    expect(fetched).toMatchObject({ status: 200, contentType: 'image/png' });
    expect(fetched!.bytes).toEqual(await fs.readFile(media.png));
    const { generationProvenance } = JSON.parse(imported!.stdout!) as { generationProvenance: Record<string, unknown> };
    expect(generationProvenance).toEqual({ ...review.document, receipt: { requestId: jobId } });
    expect(JSON.stringify(generationProvenance)).not.toContain('/cloud/links/');
  });

  it('F7: a reference file reaches the provider as its link, with the right bytes and type', async () => {
    const review = reviewDocument('first-frame', { model: 'video-basic', mediaKind: 'video', prompt: 'Waves reach the quay', request: {
      duration: 4,
      image_url: { $file: REFERENCE, mimeType: 'image/png', reviewLabel: 'First frame' },
    } });

    const native = await nativeRequest(review);
    await provider.call('submit', native.request);
    const fetched = provider.fetchedInputs.find((input) => input.url === native.request.input.image_url);

    expect(fetched).toMatchObject({ status: 200, contentType: 'image/png' });
    expect(fetched!.bytes).toEqual(await fs.readFile(path.join(project.projectFolder, REFERENCE)));
  });

  it('F6: native request, the provider\'s submit, job record, status, result, one upload and one import list with receipts', async () => {
    const twin = await createLocalTwin(project);
    const review = reviewDocument('harbor-pair', { model: 'image-basic', mediaKind: 'image', prompt: 'Two harbor stills', request: { num_images: 2 } });
    const callsBefore = renkuCalls(session.agent);

    const native = await nativeRequest(review);
    const { jobId } = await provider.call<{ jobId: string }>('submit', native.request);
    const job = await recordJob(review, jobId);
    const files = await finishedFiles(jobId);
    const names = files.map((_, index) => `harbor-pair-${index + 1}.png`);
    await bringIn(files, names);
    const [imported] = await cloud([importList(review, job.id, names, 'Harbor pair')]);

    expect(renkuCalls(session.agent) - callsBefore).toBe(4);
    expect((JSON.parse(imported!.stdout!) as { imports: unknown[] }).imports).toHaveLength(2);

    // The same job and import, the local way, give the same project.
    for (const [index, file] of files.entries()) {
      await placeOutput(twin, file.url, `tmp/media/${names[index]}`);
    }
    const localJob = await runLocal(twin, [recordStep(review, jobId)]);
    const localJobId = (JSON.parse(localJob[0]!.stdout) as { jobs: RecordedJob[] }).jobs[0]!.id;
    const [localImport] = await runLocal(twin, [importList(review, localJobId, names, 'Harbor pair')]);
    expect(localImport!.exitCode).toBe(0);
    // Renku names generated files with a random part, such as harbor-pair-1-sheet-g6cp.png, on each side.
    expect(await compareProjects(project, twin, { cloud: generatedNames(imported!.stdout!), local: generatedNames(localImport!.stdout) })).toEqual([]);
  });

  it('F8: a recorded job outlives the session that submitted it; a new session lists it as unfinished and finishes it', async () => {
    const review = reviewDocument('long-take', { model: 'image-basic', mediaKind: 'image', prompt: 'A slow tide', request: { num_images: 1 } });
    const first = await connectCloudSession(project);
    let jobId: string;
    try {
      const native = await nativeRequest(review, first);
      jobId = (await provider.call<{ jobId: string }>('submit', native.request)).jobId;
      await recordJob(review, jobId, undefined, first);
    } finally {
      await first.close();
    }

    const later = await connectCloudSession(project);
    try {
      const [listed] = await cloud([{ args: ['generation', 'job', 'list', '--unfinished', '--json'] }], later);
      const unfinished = (JSON.parse(listed!.stdout!) as { jobs: RecordedJob[] }).jobs.find((job) => job.providerJobId === jobId)!;
      await bringIn(await finishedFiles(unfinished.providerJobId), [`${jobId}-tide.png`], later);
      const [, after] = await cloud([
        {
          args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harborId}`, '--source', `tmp/media/${jobId}-tide.png`, '--title', 'Tide', '--job', unfinished.id, '--receipt', review.receiptPath, '--json'],
          files: { [review.receiptPath]: JSON.stringify({ requestId: jobId }) },
        },
        { args: ['generation', 'job', 'list', '--unfinished', '--json'] },
      ], later);

      expect(unfinished).toMatchObject({ status: 'submitted', providerJobId: jobId });
      expect((JSON.parse(after!.stdout!) as { jobs: RecordedJob[] }).jobs.map((job) => job.providerJobId)).not.toContain(jobId);
    } finally {
      await later.close();
    }
  });

  it('F9: twelve outputs come in with one upload call and one import list: two Renku calls', async () => {
    const review = reviewDocument('harbor-dozen', { model: 'image-basic', mediaKind: 'image', prompt: 'Harbor variations', request: { num_images: 4 } });
    const native = await nativeRequest(review);
    const jobIds = [];
    for (let index = 0; index < 3; index += 1) {
      jobIds.push((await provider.call<{ jobId: string }>('submit', native.request)).jobId);
    }
    const jobs = await recordJobs(review, jobIds);
    const outputs = [];
    for (const [index, jobId] of jobIds.entries()) {
      for (const [fileIndex, file] of (await finishedFiles(jobId)).entries()) {
        outputs.push({ file, name: `dozen-${index + 1}-${fileIndex + 1}.png`, job: jobs[index]!.id });
      }
    }
    const callsBefore = session.agent.calls.length;

    await bringIn(outputs.map((output) => output.file), outputs.map((output) => output.name));
    const list = `${REVIEWS}/harbor-dozen-imports.json`;
    const [imported] = await cloud([{
      args: ['media', 'import', '--file', list, '--json'],
      files: {
        [list]: JSON.stringify({ imports: outputs.map((output, index) => ({ purpose: 'location.sheet', target: `location:${harborId}`, source: `tmp/media/${output.name}`, title: `Harbor variation ${index + 1}`, job: output.job, receipt: review.receiptPath })) }),
        [review.receiptPath]: JSON.stringify({ requestId: 'see-job' }),
      },
    }]);

    expect(outputs).toHaveLength(12);
    expect(session.agent.calls.slice(callsBefore).map((call) => call.tool)).toEqual(['renku_upload', 'renku_command']);
    expect((JSON.parse(imported!.stdout!) as { imports: unknown[] }).imports).toHaveLength(12);
  });

  it('F10: Asset Inspection data for a cloud import equals a local import of the same request and receipt', async () => {
    const twin = await createLocalTwin(project);
    const review = reviewDocument('inspected', { model: 'image-basic', mediaKind: 'image', prompt: 'The harbor, inspected', request: {
      num_images: 1,
      reference_image_urls: [{ $file: REFERENCE, mimeType: 'image/png', reviewLabel: 'Harbor still' }],
    } });
    const receipt = { requestId: 'acme-inspected-1' };
    const output = path.join(project.root, 'agent-computer', 'inspected.png');
    await fs.copyFile(media.png, output);

    const job = await recordJob(review, receipt.requestId);
    await uploadLocalFiles(session.agent, [{ file: output, folder: 'tmp/media' }]);
    const [cloudImport] = await cloud([{
      args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harborId}`, '--source', 'tmp/media/inspected.png', '--title', 'Inspected', '--job', job.id, '--receipt', review.receiptPath, '--json'],
      files: { [review.receiptPath]: JSON.stringify(receipt) },
    }]);
    // A local run's Execute writes this provenance: the review document with the provider's receipt.
    await placeFile(twin, 'tmp/media/inspected.png', output);
    const provenancePath = `${REVIEWS}/inspected-provenance.json`;
    const [localImport] = await runLocal(twin, [{
      args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harborId}`, '--source', 'tmp/media/inspected.png', '--title', 'Inspected', '--provenance', provenancePath, '--json'],
      files: { [review.path]: review.text, [provenancePath]: JSON.stringify({ ...review.document, receipt }) },
    }]);

    const service = createProjectDataService();
    const cloudInspection = await service.readAssetFileMediaGenerationRequest({ homeDir: project.homeDir, projectName: project.projectName, assetFileId: assetFileId(cloudImport!.stdout!) });
    const localInspection = await service.readAssetFileMediaGenerationRequest({ homeDir: twin.homeDir, projectName: project.projectName, assetFileId: assetFileId(localImport!.stdout) });
    expect(cloudInspection).toEqual(localInspection);
    expect(cloudInspection).toMatchObject({ provider: 'acme', model: 'image-basic', prompt: 'The harbor, inspected', references: [{ projectRelativePath: REFERENCE }] });
  });

  it('F10: a receipt holding a secret or a signed link is refused, naming each field, and nothing is written', async () => {
    const review = reviewDocument('unsafe-receipt', { model: 'image-basic', mediaKind: 'image', prompt: 'A quay', request: {} });
    const job = await recordJob(review, 'acme-unsafe-1');
    const output = path.join(project.root, 'agent-computer', 'unsafe.png');
    await fs.copyFile(media.png, output);
    await uploadLocalFiles(session.agent, [{ file: output, folder: 'tmp/media' }]);

    const [refused, listed] = await cloud([
      {
        args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harborId}`, '--source', 'tmp/media/unsafe.png', '--title', 'Unsafe', '--job', job.id, '--receipt', review.receiptPath, '--json'],
        files: { [review.receiptPath]: JSON.stringify({ requestId: 'acme-unsafe-1', api_key: 'sk-secret', output: { url: 'https://outputs.example/a.png?X-Amz-Signature=abc' } }) },
      },
      { args: ['generation', 'job', 'list', '--json'] },
    ], session, 'continue');

    const error = JSON.parse(refused!.stderr!) as { error: { code: string }; issues: { location: { path: string[] } }[] };
    expect(refused).toMatchObject({ outcome: 'failed', exitCode: 1 });
    expect(error.error.code).toBe('CORE_MEDIA_GENERATION_PROVENANCE_UNSAFE');
    expect(error.issues.map((issue) => issue.location.path.join('.'))).toEqual(['receipt.api_key', 'receipt.output.url']);
    expect((JSON.parse(listed!.stdout!) as { jobs: RecordedJob[] }).jobs.find((candidate) => candidate.id === job.id)).toMatchObject({ status: 'submitted' });
  });

  it('F13: a draft id is kept with the job and in the receipt, so the draft can be finished later', async () => {
    const review = reviewDocument('draft', { model: 'image-basic', mediaKind: 'image', prompt: 'A draft of the tide', request: { num_images: 1 } });
    const native = await nativeRequest(review);
    const { jobId } = await provider.call<{ jobId: string }>('submit', native.request);
    const job = await recordJob(review, jobId, 'draft-acme-1');
    const [listed] = await cloud([{ args: ['generation', 'job', 'list', '--unfinished', '--json'] }]);
    await bringIn(await finishedFiles(jobId), [`${jobId}-draft.png`]);
    const [imported] = await cloud([{
      args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harborId}`, '--source', `tmp/media/${jobId}-draft.png`, '--title', 'Tide draft', '--job', job.id, '--receipt', review.receiptPath, '--json'],
      files: { [review.receiptPath]: JSON.stringify({ requestId: jobId, draft_id: 'draft-acme-1' }) },
    }]);

    expect((JSON.parse(listed!.stdout!) as { jobs: RecordedJob[] }).jobs.find((candidate) => candidate.id === job.id)).toMatchObject({ draftId: 'draft-acme-1' });
    expect(JSON.parse(imported!.stdout!)).toMatchObject({ generationProvenance: { receipt: { requestId: jobId, draft_id: 'draft-acme-1' } } });
  });

  it('F15: a voice sample is generated through the provider, uploaded, and attached with cast voice attach --job --receipt', async () => {
    const review = reviewDocument('ada-voice', { model: 'voice-basic', mediaKind: 'audio', prompt: 'Calm and close', request: { text: 'The tide turns.', voice_id: 'acme-voice-ada' } });
    const native = await nativeRequest(review);
    const { jobId } = await provider.call<{ jobId: string }>('submit', native.request);
    const job = await recordJob(review, jobId);
    await bringIn(await finishedFiles(jobId), ['ada-calm.wav']);
    const attachment = `${REVIEWS}/ada-voice-attachment.json`;

    const [attached] = await cloud([{
      args: ['cast', 'voice', 'attach', '--file', attachment, '--job', job.id, '--receipt', review.receiptPath, '--json'],
      files: {
        [attachment]: JSON.stringify({ kind: 'castVoiceFileAttachment', castMemberId: adaId, name: 'calm', purpose: 'dialogue', voiceIdentity: { provider: 'acme', voiceId: 'acme-voice-ada' }, sample: { sourceProjectRelativePath: 'tmp/media/ada-calm.wav', title: 'Ada, calm' } }),
        [review.receiptPath]: JSON.stringify({ requestId: jobId }),
      },
    }]);

    expect(native.request).toEqual({ model: 'voice-basic', input: { text: 'The tide turns.', voice_id: 'acme-voice-ada' } });
    expect(JSON.parse(attached!.stdout!)).toMatchObject({ voice: { name: 'calm', sample: { origin: 'generated', generationProvenance: { ...review.document, receipt: { requestId: jobId } } } } });
  });

  it('M2: several outputs of one job import together, each with the job and its receipt', async () => {
    const review = reviewDocument('harbor-three', { model: 'image-basic', mediaKind: 'image', prompt: 'Three harbor stills', request: { num_images: 3 } });
    const native = await nativeRequest(review);
    const { jobId } = await provider.call<{ jobId: string }>('submit', native.request);
    const job = await recordJob(review, jobId);
    const names = ['three-1.png', 'three-2.png', 'three-3.png'];
    await bringIn(await finishedFiles(jobId), names);

    const [imported, listed] = await cloud([importList(review, job.id, names, 'Harbor three'), { args: ['generation', 'job', 'list', '--json'] }]);

    expect((JSON.parse(imported!.stdout!) as { imports: { generationJobId: string }[] }).imports.map((item) => item.generationJobId)).toEqual([job.id, job.id, job.id]);
    expect((JSON.parse(listed!.stdout!) as { jobs: RecordedJob[] }).jobs.find((candidate) => candidate.id === job.id)).toMatchObject({ status: 'imported' });
  });

  /** A review document as the agent writes it, with its exact text and hash. */
  function reviewDocument(name: string, document: { model: string; mediaKind: string; prompt: string; request: Record<string, unknown> }) {
    const full = { provider: 'acme', ...document };
    const text = `${JSON.stringify(full, null, 2)}\n`;
    return {
      path: `${REVIEWS}/${name}.json`,
      receiptPath: `${REVIEWS}/${name}-receipt.json`,
      document: full,
      text,
      sha256: createHash('sha256').update(text).digest('hex'),
    };
  }

  async function nativeRequest(review: ReturnType<typeof reviewDocument>, on: CloudSession = session): Promise<NativeRequestAnswer['results'][number]> {
    const [answer] = await cloud([{
      args: ['generation', 'native-request', '--file', review.path, '--expected-request-sha256', review.sha256, '--json'],
      files: { [review.path]: review.text },
    }], on);
    return (JSON.parse(answer!.stdout!) as NativeRequestAnswer).results[0]!;
  }

  async function recordJob(review: ReturnType<typeof reviewDocument>, providerJobId: string, draftId?: string, on: CloudSession = session): Promise<RecordedJob> {
    const [recorded] = await cloud([recordStep(review, providerJobId, draftId)], on);
    return (JSON.parse(recorded!.stdout!) as { jobs: RecordedJob[] }).jobs[0]!;
  }

  async function recordJobs(review: ReturnType<typeof reviewDocument>, providerJobIds: string[]): Promise<RecordedJob[]> {
    const jobsFile = `${REVIEWS}/${path.basename(review.path, '.json')}-jobs.json`;
    const [recorded] = await cloud([{
      args: ['generation', 'job', 'record', '--file', jobsFile, '--json'],
      files: { [review.path]: review.text, [jobsFile]: JSON.stringify({ jobs: providerJobIds.map((providerJobId) => ({ review: review.path, expectedRequestSha256: review.sha256, providerJobId })) }) },
    }]);
    return (JSON.parse(recorded!.stdout!) as { jobs: RecordedJob[] }).jobs;
  }

  function recordStep(review: ReturnType<typeof reviewDocument>, providerJobId: string, draftId?: string): RenkuCommandStep {
    const jobsFile = `${REVIEWS}/${path.basename(review.path, '.json')}-jobs.json`;
    return {
      args: ['generation', 'job', 'record', '--file', jobsFile, '--json'],
      files: {
        [review.path]: review.text,
        [jobsFile]: JSON.stringify({ jobs: [{ review: review.path, expectedRequestSha256: review.sha256, providerJobId, ...(draftId ? { draftId } : {}) }] }),
      },
    };
  }

  function importList(review: ReturnType<typeof reviewDocument>, jobId: string, names: string[], title: string): RenkuCommandStep {
    const list = `${REVIEWS}/${path.basename(review.path, '.json')}-imports.json`;
    return {
      args: ['media', 'import', '--file', list, '--json'],
      files: {
        [list]: JSON.stringify({ imports: names.map((name, index) => ({ purpose: 'location.sheet', target: `location:${harborId}`, source: `tmp/media/${name}`, title: `${title} ${index + 1}`, job: jobId, receipt: review.receiptPath })) }),
        [review.receiptPath]: JSON.stringify({ requestId: 'acme-receipt' }),
      },
    };
  }

  /** Waits for the provider's job and returns its result files. */
  async function finishedFiles(jobId: string): Promise<ProviderResult['files']> {
    while ((await provider.call<{ status: string }>('status', { jobId })).status !== 'completed') {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return (await provider.call<ProviderResult>('result', { jobId })).files;
  }

  /** One renku_upload call that fetches every output link into tmp/media under the given names. */
  async function bringIn(files: ProviderResult['files'], names: string[], on: CloudSession = session): Promise<void> {
    await inCloud(on, () => on.agent.call('renku_upload', { uploads: files.map((file, index) => ({ url: file.url, fileName: names[index], folder: 'tmp/media' })) }));
  }

  async function cloud(commands: RenkuCommandStep[], on: CloudSession = session, onFailure: 'stop' | 'continue' = 'stop'): Promise<CommandResult[]> {
    const report = await inCloud(on, () => on.agent.call<CommandBatchReport>('renku_command', { commands, onFailure }));
    if (report.status !== 'completed') {
      throw new Error(`Expected a completed batch, got ${JSON.stringify(report)}`);
    }
    if (onFailure === 'stop' && report.results.some((result) => result.outcome !== 'succeeded')) {
      throw new Error(`A command failed: ${JSON.stringify(report.results)}`);
    }
    return report.results;
  }
});

function renkuCalls(agent: CloudAgent): number {
  return agent.calls.filter((call) => call.tool.startsWith('renku_')).length;
}

function generatedNames(stdout: string): string[] {
  return (JSON.parse(stdout) as { imports: { assetFile: { projectRelativePath: string } }[] }).imports.map((item) => path.basename(item.assetFile.projectRelativePath));
}

function assetFileId(stdout: string): string {
  return (JSON.parse(stdout) as { assetFile: { id: string } }).assetFile.id;
}

async function placeOutput(twin: LocalTwin, url: string, relativePath: string): Promise<void> {
  const target = path.join(twin.projectFolder, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, await fetchBytes(url));
}

async function runLocal(twin: LocalTwin, steps: RenkuCommandStep[]) {
  return twin.run(steps);
}

/**
 * Connects an agent in the cloud edition, with the sandbox's provider-input
 * link route on loopback, as the sandbox's control process serves it.
 */
async function connectCloudSession(project: ScenarioProject): Promise<CloudSession> {
  const agent = await connectCloudAgent({ homeDir: project.homeDir, clientName: 'claude-code' });
  const route = providerInputLinksRoute({ storage: agent.storage.client, links: agent.links.client });
  const control = await startLoopbackServer(async (request, response, url) => {
    if (request.method === 'POST' && url.pathname === '/provider-input-links') {
      await route(request, response);
      return;
    }
    response.writeHead(404);
    response.end();
  });
  return {
    agent,
    control,
    async close() {
      await control.close();
      await agent.close();
    },
  };
}

/**
 * The sandbox sets RENKU_EDITION=cloud and RENKU_PROVIDER_INPUT_LINKS_URL for
 * every process it starts. Local twins run in this same test process, so the
 * variables are set only while the cloud side runs.
 */
async function inCloud<T>(on: CloudSession, run: () => Promise<T>): Promise<T> {
  const previous = { edition: process.env.RENKU_EDITION, links: process.env.RENKU_PROVIDER_INPUT_LINKS_URL };
  process.env.RENKU_EDITION = 'cloud';
  process.env.RENKU_PROVIDER_INPUT_LINKS_URL = `${on.control.origin}/provider-input-links`;
  try {
    return await run();
  } finally {
    restore('RENKU_EDITION', previous.edition);
    restore('RENKU_PROVIDER_INPUT_LINKS_URL', previous.links);
  }
}

function restore(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
