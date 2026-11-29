import { afterEach, describe, expect, it, vi } from 'vitest';
import { RESTORE_RELISTING_DELAY_MS, rewindProjectStorage, type RestoreBookmarks } from '../project-object/project-restore.js';
import { openTestCloud, type TestAgent, type TestCloud } from '../testing/test-cloud.js';

const MINUTE_MS = 60_000;

interface HistoryProject {
  cloud: TestCloud;
  agent: TestAgent;
  objectName: string;
}

async function openProject(): Promise<HistoryProject> {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-15T09:00:00.000Z') });
  const cloud = await openTestCloud();
  const agent = await cloud.connect();
  await agent.call('renku_command', { commands: [{ args: ['create', 'harbor', '--title', 'Harbor', '--json'] }, { args: ['project', 'open', 'harbor', '--json'] }] });
  const resolved = await cloud.env.ACCOUNT_OBJECT.getByName(cloud.accountId).resolveProject('harbor') as { ok: true; value: { projectId: string } };
  return { cloud, agent, objectName: `${cloud.accountId}/${resolved.value.projectId}` };
}

async function writeFile(project: HistoryProject, path: string, text: string): Promise<void> {
  const answer = await project.agent.call('renku_command', { commands: [{ args: ['about', '--json'], files: { [path]: text } }] }) as { results: { outcome: string }[] };
  expect(answer.results[0]!.outcome).toBe('succeeded');
}

async function readFile(project: HistoryProject, path: string): Promise<string | { code: string }> {
  const answer = await project.agent.call('renku_download', { paths: [path] }) as { files?: { url: string }[]; error?: { code: string } };
  if (answer.error) return { code: answer.error.code };
  return await (await project.cloud.fetch(answer.files![0]!.url)).text();
}

function releasedBlobs(project: HistoryProject): string[] {
  return project.cloud.projectObjects.storage(project.objectName).sql.exec<{ blob_key: string }>('SELECT blob_key FROM released_blob').toArray().map((row) => row.blob_key);
}

function blobOf(project: HistoryProject, path: string): string {
  return project.cloud.projectObjects.storage(project.objectName).sql.exec<{ blob_key: string }>('SELECT blob_key FROM project_file WHERE path = ?', path).one().blob_key;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('history: rewinding a Project and undoing it', () => {
  it('J5: rewinds a Project to an earlier time, releases the files added since, and undoes the rewind', async () => {
    const project = await openProject();
    await writeFile(project, 'tmp/notes/before.md', 'Before the storm.\n');
    vi.setSystemTime(Date.now() + MINUTE_MS);
    project.cloud.projectObjects.captureBookmarks();
    const rewindPoint = Date.now();
    vi.setSystemTime(Date.now() + MINUTE_MS);
    await writeFile(project, 'tmp/notes/after.md', 'After the storm.\n');
    const afterBlob = blobOf(project, 'tmp/notes/after.md');
    const browser = await project.cloud.browser();

    const rewound = await browser.postForm('/cloud/history/rewind', { project: 'harbor', restoreToMs: String(rewindPoint) });
    expect(rewound.status).toBe(303);
    expect(rewound.headers.get('Location')).toBe('/cloud/history?rewound=harbor');
    expect(await readFile(project, 'tmp/notes/before.md')).toBe('Before the storm.\n');
    expect(await readFile(project, 'tmp/notes/after.md')).toEqual({ code: 'CLOUD_DOWNLOAD_NOT_FOUND' });
    expect(releasedBlobs(project)).toContain(afterBlob);
    expect(project.cloud.bucket.objects.has(afterBlob)).toBe(true);
    const library = await (await browser.fetch('/studio-api/projects')).json() as { library: { projects: { projectName: string; title: string }[] } };
    expect(library.library.projects).toMatchObject([{ projectName: 'harbor', title: 'Harbor' }]);
    expect(await project.cloud.projectObjects.storage(project.objectName).getAlarm()).toBeLessThanOrEqual(Date.now() + RESTORE_RELISTING_DELAY_MS);
    const page = await (await browser.fetch('/cloud/history?rewound=harbor')).text();
    expect(page).toContain('Last rewind: back to 2026-11-15 09:01 UTC');
    expect(page).toContain('Undo the last rewind');

    const undone = await browser.postForm('/cloud/history/undo', { project: 'harbor' });
    expect(undone.status).toBe(303);
    expect(await readFile(project, 'tmp/notes/after.md')).toBe('After the storm.\n');
    expect(releasedBlobs(project)).not.toContain(afterBlob);
    const again = await browser.postForm('/cloud/history/undo', { project: 'harbor' });
    expect(again.status).toBe(400);
    expect(await again.text()).toContain('harbor has no rewind to undo.');
  });

  it('J5: lists the blobs again an hour after a rewind, for uploads whose links were issued before it', async () => {
    const project = await openProject();
    project.cloud.projectObjects.captureBookmarks();
    const rewindPoint = Date.now();
    vi.setSystemTime(Date.now() + MINUTE_MS);
    const browser = await project.cloud.browser();
    expect((await browser.postForm('/cloud/history/rewind', { project: 'harbor', restoreToMs: String(rewindPoint) })).status).toBe(303);
    // A presigned upload issued before the rewind arrives straight in R2 afterwards.
    const late = `accounts/${project.cloud.accountId}/projects/${project.objectName.split('/')[1]}/blobs/late-arrival`;
    await project.cloud.bucket.put(late, 'late bytes');
    vi.setSystemTime(Date.now() + RESTORE_RELISTING_DELAY_MS);
    await project.cloud.projectObjects.fireAlarm(project.objectName);
    expect(releasedBlobs(project)).toContain(late);
  });

  it('J5: drops an upload on its way when the Project is rewound: its link answers 410 and its bytes are deleted', async () => {
    const project = await openProject();
    project.cloud.projectObjects.captureBookmarks();
    const rewindPoint = Date.now();
    vi.setSystemTime(Date.now() + MINUTE_MS);
    const answer = await project.agent.call('renku_upload', { uploads: [{ fileName: 'still.png', size: 5 }] }) as { uploads: { uploadUrl: string }[] };
    const browser = await project.cloud.browser();
    expect((await browser.postForm('/cloud/history/rewind', { project: 'harbor', restoreToMs: String(rewindPoint) })).status).toBe(303);
    const objects = project.cloud.bucket.objects.size;
    const sent = await project.cloud.fetch(answer.uploads[0]!.uploadUrl, { method: 'PUT', body: 'fives', headers: { 'Content-Length': '5' } });
    expect(sent.status).toBe(410);
    expect(project.cloud.bucket.objects.size).toBe(objects);
  });

  it('J5: refuses a time before the Project existed, in the future or older than 30 days, and changes nothing', async () => {
    const project = await openProject();
    const created = Date.now();
    const browser = await project.cloud.browser();
    vi.setSystemTime(Date.now() + MINUTE_MS);
    for (const restoreToMs of [created - MINUTE_MS, Date.now() + MINUTE_MS, Date.now() - 31 * 24 * 60 * MINUTE_MS, Number.NaN]) {
      const refused = await browser.postForm('/cloud/history/rewind', { project: 'harbor', restoreToMs: String(restoreToMs) });
      expect(refused.status).toBe(400);
    }
    const page = await (await browser.fetch('/cloud/history')).text();
    expect(page).not.toContain('Last rewind');
    expect(page).toContain('Rewind to this time');
  });

  it('J5: finishes a rewind whose last step did not run when the history page opens', async () => {
    const project = await openProject();
    await writeFile(project, 'tmp/notes/before.md', 'Before.\n');
    project.cloud.projectObjects.captureBookmarks();
    const rewindPoint = Date.now();
    vi.setSystemTime(Date.now() + MINUTE_MS);
    await writeFile(project, 'tmp/notes/after.md', 'After.\n');
    const afterBlob = blobOf(project, 'tmp/notes/after.md');
    const browser = await project.cloud.browser();
    await browser.postForm('/cloud/history/rewind', { project: 'harbor', restoreToMs: String(rewindPoint) });
    const projectStorage = project.cloud.projectObjects.storage(project.objectName);
    projectStorage.sql.exec('DELETE FROM released_blob');
    project.cloud.accountObjects.storage(project.cloud.accountId).sql.exec('UPDATE project_restore SET finished_ms = NULL');

    await browser.fetch('/cloud/history');
    expect(releasedBlobs(project)).toContain(afterBlob);
    expect(project.cloud.accountObjects.storage(project.cloud.accountId).sql.exec('SELECT finished_ms FROM project_restore').one().finished_ms).not.toBeNull();
  });

  it('J5: points the next start at the storage as it is now when the undo bookmark cannot be kept', async () => {
    const pointed: string[] = [];
    const bookmarks: RestoreBookmarks = {
      getBookmarkForTime: async () => 'bookmark-then',
      onNextSessionRestoreBookmark: async (bookmark: string) => {
        pointed.push(bookmark);
        return bookmark === 'bookmark-then' ? 'bookmark-now' : 'bookmark-then';
      },
    };
    const aborted: string[] = [];
    await expect(rewindProjectStorage({
      bookmarks,
      timeMs: Date.parse('2026-11-14T09:00:00.000Z'),
      recordUndo: async () => { throw new Error('The account did not answer.'); },
      abort: (reason) => void aborted.push(reason),
    })).rejects.toThrow('The account did not answer.');
    expect(pointed).toEqual(['bookmark-then', 'bookmark-now']);
    expect(aborted).toEqual(['The rewind was not recorded, so the Project restarts unchanged.']);
  });
});
