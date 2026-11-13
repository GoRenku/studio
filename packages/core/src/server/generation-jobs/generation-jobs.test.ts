import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProjectDataService } from '../project-data-service.js';
import { createSampleMovieProject, writeConfig } from '../testing/project-data-fixtures.js';
import { FICTIONAL_PROVIDER_CATALOG } from '../testing/fictional-provider-catalog.js';

const REVIEW = 'tmp/operations/media-generation/harbor.json';
const REVIEW_DOCUMENT = {
  provider: 'fixture',
  model: 'still',
  mediaKind: 'image',
  prompt: 'A stone harbor at dawn',
  request: { prompt: 'A stone harbor at dawn', num_images: 2 },
};

/** A Project with an approved review, two output images and a receipt in tmp/. */
async function fixture() {
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-generation-jobs-'));
  await writeConfig(homeDir, path.join(homeDir, 'projects'));
  const service = createProjectDataService();
  const created = await createSampleMovieProject({ projectData: service, homeDir });
  if (!created) {
    throw new Error('SQLite fixture unavailable');
  }
  const project = { homeDir, projectName: 'constantinople' };
  const projectFolder = created.projectPath;
  const write = async (relativePath: string, text: string) => {
    await fs.mkdir(path.dirname(path.join(projectFolder, relativePath)), { recursive: true });
    await fs.writeFile(path.join(projectFolder, relativePath), text);
  };
  const reviewText = `${JSON.stringify(REVIEW_DOCUMENT, null, 2)}\n`;
  await write(REVIEW, reviewText);
  await write('tmp/media/harbor-1.png', 'first output');
  await write('tmp/media/harbor-2.png', 'second output');
  await write('tmp/operations/media-generation/harbor-receipt.json', JSON.stringify({ requestId: 'provider-job-1' }));
  const location = (await service.listLocations(project))[0]!;
  return {
    service,
    project,
    projectFolder,
    write,
    location: { kind: 'location' as const, id: location.id },
    requestSha256: createHash('sha256').update(reviewText).digest('hex'),
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function recordJob(f: Fixture, providerJobId = 'provider-job-1', draftId?: string) {
  const report = await f.service.recordGenerationJobs({
    ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG,
    document: { jobs: [{ review: REVIEW, expectedRequestSha256: f.requestSha256, providerJobId, ...(draftId ? { draftId } : {}) }] },
  });
  return report.jobs[0]!;
}

describe('recorded generation jobs', () => {
  it('records each job with its approved review and lists the unfinished ones', async () => {
    const f = await fixture();
    const report = await f.service.recordGenerationJobs({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      document: { jobs: [
        { review: REVIEW, expectedRequestSha256: f.requestSha256, providerJobId: 'provider-job-1' },
        { review: REVIEW, expectedRequestSha256: f.requestSha256, providerJobId: 'provider-job-2', draftId: 'draft-7' },
      ] },
    });

    expect(report.jobs).toMatchObject([
      { reviewPath: REVIEW, requestSha256: f.requestSha256, provider: 'fixture', model: 'still', providerJobId: 'provider-job-1', draftId: null, status: 'submitted', closeReason: null },
      { providerJobId: 'provider-job-2', draftId: 'draft-7', status: 'submitted' },
    ]);
    expect(report.jobs[0]!.id).toMatch(/^genjob_/);
    await f.service.closeGenerationJob({ ...f.project, jobId: report.jobs[1]!.id, reason: 'failed' });
    expect((await f.service.listGenerationJobs({ ...f.project, unfinished: true })).jobs.map((job) => job.providerJobId)).toEqual(['provider-job-1']);
    expect((await f.service.listGenerationJobs(f.project)).jobs.map((job) => job.status)).toEqual(['submitted', 'closed']);
  });

  it('checks every job before writing any: a changed review, a repeated provider job and a bad entry', async () => {
    const f = await fixture();
    await recordJob(f);
    const error = await f.service.recordGenerationJobs({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      document: { jobs: [
        { review: REVIEW, expectedRequestSha256: '0'.repeat(64), providerJobId: 'provider-job-9' },
        { review: REVIEW, expectedRequestSha256: f.requestSha256, providerJobId: 'provider-job-1' },
        { review: REVIEW, providerJobId: 'provider-job-10' },
      ] },
    }).catch((failure: unknown) => failure);

    expect(error).toMatchObject({ code: 'CORE_GENERATION_JOB_RECORD_INVALID' });
    expect((error as { issues: { code: string; location: { path: string[] } }[] }).issues.map((issue) => [issue.code, issue.location.path.join('.')])).toEqual([
      ['CORE_GENERATION_JOB_RECORD_INVALID', 'jobs.2.expectedRequestSha256'],
      ['CORE_MEDIA_GENERATION_REVIEW_CHANGED', 'jobs.0'],
      ['CORE_GENERATION_JOB_DUPLICATE', 'jobs.1'],
    ]);
    expect((await f.service.listGenerationJobs(f.project)).jobs).toHaveLength(1);
  });

  it('closes a job once, for a known reason', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    await expect(f.service.closeGenerationJob({ ...f.project, jobId: job.id, reason: 'lost' })).rejects.toMatchObject({ code: 'CORE_GENERATION_JOB_CLOSE_REASON_INVALID' });
    await expect(f.service.closeGenerationJob({ ...f.project, jobId: 'genjob_missing', reason: 'failed' })).rejects.toMatchObject({ code: 'CORE_GENERATION_JOB_NOT_FOUND' });
    await expect(f.service.closeGenerationJob({ ...f.project, jobId: job.id, reason: 'cancelled' })).resolves.toMatchObject({ job: { status: 'closed', closeReason: 'cancelled' } });
    await expect(f.service.closeGenerationJob({ ...f.project, jobId: job.id, reason: 'failed' })).rejects.toMatchObject({ code: 'CORE_GENERATION_JOB_CLOSED' });
  });
});

describe('imports with a recorded job and the provider receipt', () => {
  it('F10: writes the review and the receipt as provenance, in the shape a local run writes', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    const report = await f.service.attachGenerationMedia({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'location.sheet', target: f.location, sourceProjectRelativePath: 'tmp/media/harbor-1.png', title: 'Harbor sheet',
      generationJob: { jobId: job.id, receipt: { requestId: 'provider-job-1' } },
    });

    expect(report.generationProvenance).toEqual({ ...REVIEW_DOCUMENT, receipt: { requestId: 'provider-job-1' } });
    expect(report.assetFile).toMatchObject({ origin: 'generated', generationProvenance: { ...REVIEW_DOCUMENT, receipt: { requestId: 'provider-job-1' } } });
    expect((await f.service.listGenerationJobs({ ...f.project, unfinished: true })).jobs).toEqual([]);
    expect((await f.service.listGenerationJobs(f.project)).jobs).toMatchObject([{ id: job.id, status: 'imported' }]);
  });

  it('M2: takes several imports from one job, and none once it is closed', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    const generationJob = { jobId: job.id, receipt: { requestId: 'provider-job-1' } };
    for (const source of ['tmp/media/harbor-1.png', 'tmp/media/harbor-2.png']) {
      await f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'location.sheet', target: f.location, sourceProjectRelativePath: source, title: 'Harbor sheet', generationJob });
    }
    await f.service.closeGenerationJob({ ...f.project, jobId: job.id, reason: 'cancelled' });

    await expect(f.service.attachGenerationMedia({ ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'location.sheet', target: f.location, sourceProjectRelativePath: 'tmp/media/harbor-1.png', title: 'Harbor sheet', generationJob }))
      .rejects.toMatchObject({ code: 'CORE_GENERATION_JOB_CLOSED' });
    const sheets = (await f.service.listAssetFiles({ ...f.project, owner: { kind: 'location', id: f.location.id } }))
      .filter((assetFile) => assetFile.origin === 'generated');
    expect(sheets).toHaveLength(2);
  });

  it('refuses a review that changed since the job was recorded, and writes nothing', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    await f.write(REVIEW, JSON.stringify({ ...REVIEW_DOCUMENT, request: { prompt: 'A different harbor' } }));

    await expect(f.service.attachGenerationMedia({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'location.sheet', target: f.location, sourceProjectRelativePath: 'tmp/media/harbor-1.png', title: 'Harbor sheet',
      generationJob: { jobId: job.id, receipt: { requestId: 'provider-job-1' } },
    })).rejects.toMatchObject({ code: 'CORE_GENERATION_JOB_REQUEST_CHANGED' });
    expect((await f.service.listGenerationJobs(f.project)).jobs).toMatchObject([{ status: 'submitted' }]);
  });

  it('F10: refuses a receipt holding a secret or a signed link, naming each field, and writes nothing', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    const error = await f.service.attachGenerationMedia({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'location.sheet', target: f.location, sourceProjectRelativePath: 'tmp/media/harbor-1.png', title: 'Harbor sheet',
      generationJob: { jobId: job.id, receipt: { requestId: 'provider-job-1', token: 'secret', outputs: ['https://outputs.example/a.png?signature=abc'] } },
    }).catch((failure: unknown) => failure);

    expect(error).toMatchObject({ code: 'CORE_MEDIA_GENERATION_PROVENANCE_UNSAFE' });
    expect((error as { issues: { location: { path: string[] } }[] }).issues.map((issue) => issue.location.path.join('.')))
      .toEqual(['receipt.token', 'receipt.outputs.0']);
    expect((await f.service.listGenerationJobs(f.project)).jobs).toMatchObject([{ status: 'submitted' }]);
  });

  it('F13: keeps a draft id in the receipt, so the draft can be finished later from the imported file', async () => {
    const f = await fixture();
    const job = await recordJob(f, 'provider-job-1', 'draft-42');
    const report = await f.service.attachGenerationMedia({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'location.sheet', target: f.location, sourceProjectRelativePath: 'tmp/media/harbor-1.png', title: 'Harbor sheet',
      generationJob: { jobId: job.id, receipt: { requestId: 'provider-job-1', draft_id: 'draft-42' } },
    });

    const inspected = await f.service.readAssetFileMediaGenerationRequest({ ...f.project, assetFileId: report.assetFile.id });
    expect(inspected).toBeDefined();
    const [listed] = (await f.service.listAssetFiles({ ...f.project, owner: { kind: 'location', id: f.location.id } }))
      .filter((assetFile) => assetFile.id === report.assetFile.id);
    expect(listed!.generationProvenance).toMatchObject({ receipt: { draft_id: 'draft-42' } });
  });

  it('takes a recorded job or a provenance document, not both', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    await expect(f.service.attachGenerationMedia({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG, purpose: 'location.sheet', target: f.location, sourceProjectRelativePath: 'tmp/media/harbor-1.png',
      generationProvenance: { ...REVIEW_DOCUMENT, mediaKind: 'image' },
      generationJob: { jobId: job.id, receipt: { requestId: 'provider-job-1' } },
    })).rejects.toMatchObject({ code: 'CORE_GENERATION_IMPORT_SOURCE_CONFLICT' });
  });
});

describe('media import lists', () => {
  it('F9: imports every entry of the list in one call, each with its job and receipt', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    const report = await f.service.importMediaList({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      document: { imports: [
        { purpose: 'location.sheet', target: `location:${f.location.id}`, source: 'tmp/media/harbor-1.png', title: 'Harbor 1', job: job.id, receipt: 'tmp/operations/media-generation/harbor-receipt.json' },
        { purpose: 'location.sheet', target: `location:${f.location.id}`, source: 'tmp/media/harbor-2.png', title: 'Harbor 2', summary: 'The second take', job: job.id, receipt: 'tmp/operations/media-generation/harbor-receipt.json' },
      ] },
    });

    expect(report.imports.map((item) => [item.assetFile.title, item.generationJobId])).toEqual([['Harbor 1', job.id], ['Harbor 2', job.id]]);
    expect(report.imports[1]!.assetFile).toMatchObject({ oneLineSummary: 'The second take', generationProvenance: { receipt: { requestId: 'provider-job-1' } } });
    expect((await f.service.listGenerationJobs(f.project)).jobs).toMatchObject([{ status: 'imported' }]);
  });

  it('reports every entry\'s problems before writing anything', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    await f.service.closeGenerationJob({ ...f.project, jobId: job.id, reason: 'failed' });
    const before = await f.service.listAssetFiles({ ...f.project, owner: { kind: 'location', id: f.location.id } });
    const error = await f.service.importMediaList({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      document: { imports: [
        { purpose: 'location.sheet', target: `location:${f.location.id}`, source: 'tmp/media/harbor-1.png' },
        { purpose: 'location.sheet', target: 'cast:nobody', source: 'tmp/media/harbor-2.png' },
        { purpose: 'location.sheet', target: `location:${f.location.id}`, source: 'tmp/media/missing.png' },
        { purpose: 'location.sheet', target: `location:${f.location.id}`, source: 'tmp/media/harbor-2.png', job: job.id, receipt: 'tmp/operations/media-generation/harbor-receipt.json' },
        { purpose: 'location.sheet', target: `location:${f.location.id}`, source: 'tmp/media/harbor-2.png', job: job.id },
        { purpose: 'scene.storyboard-sheet', target: 'scene:any', source: 'tmp/media/harbor-2.png' },
      ] },
    }).catch((failure: unknown) => failure);

    expect(error).toMatchObject({ code: 'CORE_MEDIA_IMPORT_LIST_INVALID' });
    expect((error as { issues: { code: string; location: { path: string[] } }[] }).issues.map((issue) => [issue.code, issue.location.path.join('.')])).toEqual([
      ['CORE_MEDIA_IMPORT_LIST_INVALID', 'imports.4.receipt'],
      ['CORE_GENERATION_TARGET_INVALID', 'imports.1'],
      ['PROJECT_ASSET_FILE_SOURCE_NOT_FOUND', 'imports.2'],
      ['CORE_GENERATION_JOB_CLOSED', 'imports.3'],
      ['CORE_MEDIA_IMPORT_LIST_INVALID', 'imports.5'],
    ]);
    expect(await f.service.listAssetFiles({ ...f.project, owner: { kind: 'location', id: f.location.id } })).toEqual(before);
  });

  it('leaves no row, file or job change behind when an import fails while the list is written', async () => {
    const f = await fixture();
    const job = await recordJob(f);
    const before = await f.service.listAssetFiles({ ...f.project, owner: { kind: 'location', id: f.location.id } });
    const filesBefore = await projectFiles(f.projectFolder);

    // The second sheet has no title, which a generated location file needs for its name, so its write fails.
    await expect(f.service.importMediaList({
      ...f.project, providerCatalog: FICTIONAL_PROVIDER_CATALOG,
      document: { imports: [
        { purpose: 'location.sheet', target: `location:${f.location.id}`, source: 'tmp/media/harbor-1.png', title: 'Harbor 1', job: job.id, receipt: 'tmp/operations/media-generation/harbor-receipt.json' },
        { purpose: 'location.sheet', target: `location:${f.location.id}`, source: 'tmp/media/harbor-2.png', job: job.id, receipt: 'tmp/operations/media-generation/harbor-receipt.json' },
      ] },
    })).rejects.toMatchObject({ code: 'CORE_MEDIA_IMPORT_LIST_INVALID', issues: [{ code: 'PROJECT_ASSET_FILE_SEMANTIC_NAME_REQUIRED', location: { path: ['imports', '1'] } }] });

    expect(await f.service.listAssetFiles({ ...f.project, owner: { kind: 'location', id: f.location.id } })).toEqual(before);
    expect(await projectFiles(f.projectFolder)).toEqual(filesBefore);
    expect((await f.service.listGenerationJobs(f.project)).jobs).toMatchObject([{ status: 'submitted' }]);
  });
});

/** Every file of the Project outside its database folder. */
async function projectFiles(projectFolder: string): Promise<string[]> {
  const entries = await fs.readdir(projectFolder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(projectFolder, path.join(entry.parentPath, entry.name)))
    .filter((relative) => !relative.startsWith('.renku'))
    .sort();
}
