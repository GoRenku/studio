import { afterEach, describe, expect, it, vi } from 'vitest';
import { openTestCloud, type TestAgent, type TestCloud } from '../testing/test-cloud.js';
import { RELEASED_BLOB_LIFETIME_MS } from './blob-retention.js';

const DAY_MS = 24 * 60 * 60_000;

async function openProject(): Promise<{ cloud: TestCloud; agent: TestAgent; objectName: string }> {
  const cloud = await openTestCloud();
  const agent = await cloud.connect();
  await agent.call('renku_command', { commands: [{ args: ['create', 'harbor', '--title', 'Harbor', '--json'] }, { args: ['project', 'open', 'harbor', '--json'] }] });
  const resolved = await cloud.env.ACCOUNT_OBJECT.getByName(cloud.accountId).resolveProject('harbor') as { ok: true; value: { projectId: string } };
  return { cloud, agent, objectName: `${cloud.accountId}/${resolved.value.projectId}` };
}

async function writeNotes(agent: TestAgent, text: string): Promise<void> {
  const answer = await agent.call('renku_command', { commands: [{ args: ['about', '--json'], files: { 'tmp/notes/harbor.md': text } }] }) as { results: { outcome: string }[] };
  expect(answer.results[0]!.outcome).toBe('succeeded');
}

function releasedBlobs(cloud: TestCloud, objectName: string): { blob_key: string; released_ms: number }[] {
  return cloud.projectObjects.storage(objectName).sql.exec<{ blob_key: string; released_ms: number }>('SELECT * FROM released_blob').toArray();
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the ProjectObject\'s one alarm', () => {
  it('sets no alarm for an idle Project with nothing due, read or written', async () => {
    const { cloud, agent, objectName } = await openProject();
    await agent.call('renku_command', { commands: [{ args: ['info', 'show', '--json'] }, { args: ['cast', 'list', '--json'] }] });
    await writeNotes(agent, 'The lighthouse keeper never sleeps.\n');
    expect(releasedBlobs(cloud, objectName)).toEqual([]);
    expect(await cloud.projectObjects.storage(objectName).getAlarm()).toBeNull();
  });

  it('deletes a released blob thirty days after its release, and then sets no alarm', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-15T09:00:00.000Z') });
    const { cloud, agent, objectName } = await openProject();
    await writeNotes(agent, 'First draft.\n');
    const [first] = [...cloud.bucket.objects.keys()].filter((key) => key.startsWith(`accounts/${cloud.accountId}/`));
    await writeNotes(agent, 'Second draft.\n');
    const released = releasedBlobs(cloud, objectName);
    expect(released.map((row) => row.blob_key)).toEqual([first]);
    const storage = cloud.projectObjects.storage(objectName);
    expect(await storage.getAlarm()).toBe(released[0]!.released_ms + RELEASED_BLOB_LIFETIME_MS);

    vi.setSystemTime(released[0]!.released_ms + RELEASED_BLOB_LIFETIME_MS - DAY_MS);
    await cloud.projectObjects.fireAlarm(objectName);
    expect(cloud.bucket.objects.has(first!)).toBe(true);
    expect(await storage.getAlarm()).toBe(released[0]!.released_ms + RELEASED_BLOB_LIFETIME_MS);

    vi.setSystemTime(released[0]!.released_ms + RELEASED_BLOB_LIFETIME_MS);
    await cloud.projectObjects.fireAlarm(objectName);
    expect(cloud.bucket.objects.has(first!)).toBe(false);
    expect(releasedBlobs(cloud, objectName)).toEqual([]);
    expect(await storage.getAlarm()).toBeNull();
    // The agent signs in again: its token of a month ago has expired.
    const download = await (await cloud.connect()).call('renku_download', { paths: ['tmp/notes/harbor.md'] }) as { files: { url: string }[] };
    expect(await (await cloud.fetch(download.files[0]!.url)).text()).toBe('Second draft.\n');
  });

  it('runs the old uploads\' deletion and the released blobs\' on the same alarm, the earliest first', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-15T09:00:00.000Z') });
    const { cloud, agent, objectName } = await openProject();
    await agent.call('renku_upload', { uploads: [{ fileName: 'late.png', size: 4 }] });
    const linkMade = Date.now();
    await writeNotes(agent, 'First draft.\n');
    await writeNotes(agent, 'Second draft.\n');
    const storage = cloud.projectObjects.storage(objectName);
    expect(await storage.getAlarm()).toBe(linkMade + 7 * DAY_MS);

    vi.setSystemTime(linkMade + 7 * DAY_MS);
    await cloud.projectObjects.fireAlarm(objectName);
    expect(storage.sql.exec('SELECT * FROM pending_upload').toArray()).toEqual([]);
    expect(await storage.getAlarm()).toBe(releasedBlobs(cloud, objectName)[0]!.released_ms + RELEASED_BLOB_LIFETIME_MS);
  });
});
