import { describe, expect, it } from 'vitest';
import { publishTestSampleFilm } from '../testing/sample-film-release.js';
import { openTestCloud, type TestCloud } from '../testing/test-cloud.js';

const FILES = { 'cast/urban.md': '# Urban\n\nA cannon founder.\n', 'research/notes.md': 'Hagia Sophia, 1453.\n' };

function accountBlobs(cloud: TestCloud): string[] {
  return [...cloud.bucket.objects.keys()].filter((key) => key.startsWith('accounts/'));
}

async function command(cloud: TestCloud, args: string[]): Promise<Record<string, unknown>> {
  const agent = await cloud.connect();
  const answer = await agent.call('renku_command', { commands: [{ args }] }) as { results: { outcome: string; stdout: string; stderr: string }[] };
  expect(answer.results[0]!.outcome, answer.results[0]!.stderr).toBe('succeeded');
  return JSON.parse(answer.results[0]!.stdout) as Record<string, unknown>;
}

describe('the sample film in the cloud', () => {
  it('opens the published release as a Project whose files name the shared release blobs, nothing copied', async () => {
    const cloud = await openTestCloud();
    const published = await publishTestSampleFilm(cloud.bucket, FILES);
    const browser = await cloud.browser();

    const before = await (await browser.fetch('/studio-api/sample-film')).json() as { sampleFilm: unknown };
    expect(before.sampleFilm).toEqual({ archiveBytes: null, inLibrary: false, installation: { state: 'idle' } });
    const started = await browser.fetch('/studio-api/sample-film', { method: 'POST' });
    expect(await started.json()).toEqual({ sampleFilm: { archiveBytes: null, inLibrary: true, installation: { state: 'ready', projectName: 'sample-project' } } });

    const library = await (await browser.fetch('/studio-api/projects')).json() as { library: { projects: { projectName: string; title: string }[] } };
    expect(library.library.projects.map((project) => [project.projectName, project.title])).toEqual([['sample-project', 'Basilica']]);
    const shell = await browser.fetch('/studio-api/projects/sample-project');
    expect(((await shell.json()) as { project: { project: { title: string } } }).project.project.title).toBe('Basilica');
    expect(accountBlobs(cloud)).toEqual([]);

    await command(cloud, ['project', 'open', 'sample-project', '--json']);
    const agent = await cloud.connect();
    const download = await agent.call('renku_download', { paths: ['cast/urban.md'] }) as { files: { url: string }[] };
    const served = await cloud.fetch(download.files[0]!.url);
    expect(await served.text()).toBe(FILES['cast/urban.md']);
    const sharedKey = published.files.find((entry) => entry.path === 'cast/urban.md')!;
    expect(sharedKey.kind === 'file' && sharedKey.blobKey.startsWith('sample-film/1.0.0/blobs/')).toBe(true);
  });

  it('answers alreadyInLibrary when the sample is placed, from Studio and from sample-film install', async () => {
    const cloud = await openTestCloud();
    await publishTestSampleFilm(cloud.bucket, FILES);
    const installed = await command(cloud, ['sample-film', 'install', '--json']);
    expect(installed).toMatchObject({ outcome: 'installed', projectName: 'sample-project', title: 'Basilica', version: '1.0.0' });
    const again = await command(cloud, ['sample-film', 'install', '--json']);
    expect(again).toMatchObject({ outcome: 'alreadyInLibrary', projectName: 'sample-project', title: 'Basilica', version: null });
    const browser = await cloud.browser();
    const started = await (await browser.fetch('/studio-api/sample-film', { method: 'POST' })).json() as { sampleFilm: { installation: { state: string } } };
    expect(started.sampleFilm.installation.state).toBe('ready');
    const library = await (await browser.fetch('/studio-api/projects')).json() as { library: { projects: unknown[] } };
    expect(library.library.projects).toHaveLength(1);
  });

  it('gives a new file of the sample its own blob under the account, and never releases or deletes a shared one', async () => {
    const cloud = await openTestCloud();
    const published = await publishTestSampleFilm(cloud.bucket, FILES);
    const browser = await cloud.browser();
    await browser.fetch('/studio-api/sample-film', { method: 'POST' });
    const uploaded = await browser.fetch('/studio-api/projects/sample-project/supporting-files?fileName=notes-on-the-walls.md', { method: 'POST', body: 'The walls held for 53 days.\n' });
    expect(uploaded.status).toBe(201);

    const own = accountBlobs(cloud);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatch(new RegExp(`^accounts/${cloud.accountId}/projects/[0-9a-f-]{36}/blobs/`));
    for (const entry of published.files) {
      if (entry.kind === 'file') expect(cloud.bucket.objects.has(entry.blobKey)).toBe(true);
    }
    const projectId = (await cloud.env.ACCOUNT_OBJECT.getByName(cloud.accountId).resolveProject('sample-project') as { ok: true; value: { projectId: string } }).value.projectId;
    const released = cloud.projectObjects.storage(`${cloud.accountId}/${projectId}`).sql.exec<{ blob_key: string }>('SELECT blob_key FROM released_blob').toArray();
    expect(released).toEqual([]);

    const deleted = await browser.fetch('/studio-api/projects/sample-project', { method: 'DELETE', body: JSON.stringify({ confirmationProjectName: 'sample-project' }), headers: { 'Content-Type': 'application/json' } });
    expect(deleted.status).toBe(200);
    expect(accountBlobs(cloud)).toEqual([]);
    for (const entry of published.files) {
      if (entry.kind === 'file') expect(cloud.bucket.objects.has(entry.blobKey)).toBe(true);
    }
  });

  it('places nothing when no sample film is published, and leaves no Project', async () => {
    const cloud = await openTestCloud();
    const browser = await cloud.browser();
    const started = await browser.fetch('/studio-api/sample-film', { method: 'POST' });
    expect(started.status).toBeGreaterThanOrEqual(400);
    expect(((await started.json()) as { error: { code: string } }).error.code).toBe('CLOUD_SAMPLE_FILM_NOT_PUBLISHED');
    const library = await (await browser.fetch('/studio-api/projects')).json() as { library: { projects: unknown[] } };
    expect(library.library.projects).toEqual([]);
  });
});
