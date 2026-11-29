import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openTestCloud, type RecordedCall, type TestAgent, type TestBrowser, type TestCloud } from '../testing/test-cloud.js';

const CODEX_UI = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };
// Two 1 x 1 PNGs of different colors.
const STILLS = [
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
].map((base64) => new Uint8Array(Buffer.from(base64, 'base64')));

const SCREENPLAY = [
  '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
  '<FinalDraft DocumentType="Script" Template="No" Version="3"><Content>',
  '<Paragraph Type="Scene Heading"><Text>INT. ROOM - DAY</Text></Paragraph>',
  '<Paragraph Type="Action"><Text>Mara waits by the window.</Text></Paragraph>',
  '<Paragraph Type="Scene Heading"><Text>EXT. GARDEN - DUSK</Text></Paragraph>',
  '<Paragraph Type="Action"><Text>The gate stands open.</Text></Paragraph>',
  '</Content></FinalDraft>',
].join('\n');

/**
 * The calls one request made: the objects the Worker called, the calls the
 * objects made to each other, and every R2 call with its R2 method. Object
 * calls are counted by the kind of object, not by method, so a budget holds
 * whatever the objects' methods are named.
 */
interface RequestCalls {
  workerToObjects: string[];
  betweenObjects: string[];
  r2: string[];
}

function sortCalls(calls: readonly RecordedCall[]): RequestCalls {
  return {
    workerToObjects: calls.filter((call) => call.from === 'Worker' && call.to !== 'R2').map((call) => call.to),
    betweenObjects: calls.filter((call) => call.from !== 'Worker' && call.to !== 'R2').map((call) => `${call.from} → ${call.to}`),
    r2: calls.filter((call) => call.to === 'R2').map((call) => `${call.from}: ${call.method}`),
  };
}

/** Runs one request, reads its whole answer, and sorts the calls it made. */
async function callsOf(cloud: TestCloud, request: () => Promise<unknown>): Promise<RequestCalls & { status?: number }> {
  const first = cloud.calls.length;
  const answer = await request();
  let status: number | undefined;
  if (answer instanceof Response) {
    status = answer.status;
    await answer.arrayBuffer();
  }
  return { ...sortCalls(cloud.calls.slice(first)), status };
}

async function run(agent: TestAgent, commands: { args: string[]; files?: Record<string, string> }[]): Promise<string[]> {
  const answer = await agent.call('renku_command', { commands }) as { results: { outcome: string; stdout?: string; stderr?: string }[] };
  for (const result of answer.results) expect(result.outcome, result.stderr).toBe('succeeded');
  return answer.results.map((result) => result.stdout ?? '');
}

/** Sends a still from the agent's computer with renku_upload; answers its Project path. */
async function uploadStill(cloud: TestCloud, agent: TestAgent, fileName: string, still: Uint8Array): Promise<string> {
  const [upload] = (await agent.call('renku_upload', { uploads: [{ fileName, size: still.length }] }) as { uploads: { path: string; uploadUrl: string }[] }).uploads;
  expect((await cloud.fetch(upload!.uploadUrl, { method: 'PUT', body: still, headers: { 'Content-Length': String(still.length) } })).status).toBe(201);
  return upload!.path;
}

/**
 * A Project with what the Studio walk of plan 0261 opens, made by the agent
 * alone, so the Worker has not looked its object up yet: a Cast Member with a
 * profile image, a cover, a Location, a screenplay of two Scenes and a
 * supporting file.
 */
async function walkProject(): Promise<{ cloud: TestCloud; agent: TestAgent; browser: TestBrowser; castMemberId: string; locationId: string; sceneId: string; profileId: string; coverId: string }> {
  const cloud = await openTestCloud();
  const agent = await cloud.connect();
  const cast = 'tmp/operations/cast.json';
  const locations = 'tmp/operations/locations.json';
  await run(agent, [
    { args: ['create', 'harbor', '--title', 'Harbor', '--json'] },
    { args: ['project', 'open', 'harbor', '--json'] },
    { args: ['cast', 'apply', '--file', cast, '--json'], files: { [cast]: JSON.stringify({ kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key: 'ada', handle: 'ada', name: 'Ada Quill', role: 'protagonist' } }] }) } },
    { args: ['location', 'apply', '--file', locations, '--json'], files: { [locations]: JSON.stringify({ kind: 'locationOperations', operations: [{ operation: 'location.add', location: { key: 'pier', handle: 'pier', name: 'Pier', description: { overview: 'A wooden pier.' } } }] }) } },
    { args: ['screenplay', 'import-fdx', '--file', 'tmp/uploads/screenplay.fdx', '--json'], files: { 'tmp/uploads/screenplay.fdx': SCREENPLAY } },
    { args: ['screenplay', 'supporting-material', 'import', '--file', 'tmp/uploads/harbor-notes.md', '--json'], files: { 'tmp/uploads/harbor-notes.md': '# Harbor notes\n' } },
  ]);
  const [castList, locationList, screenplay] = await run(agent, [{ args: ['cast', 'list', '--json'] }, { args: ['location', 'list', '--json'] }, { args: ['screenplay', 'show', '--json'] }]);
  const castMemberId = (JSON.parse(castList!) as { id: string }[])[0]!.id;
  const profile = await uploadStill(cloud, agent, 'ada.png', STILLS[0]!);
  const cover = await uploadStill(cloud, agent, 'cover.png', STILLS[1]!);
  const [importedProfile, importedCover] = await run(agent, [
    { args: ['media', 'import', '--purpose', 'cast.profile', '--target', `cast:${castMemberId}`, '--source', profile, '--title', 'Ada', '--json'] },
    { args: ['media', 'import', '--purpose', 'project.cover', '--target', 'project', '--source', cover, '--title', 'Cover', '--json'] },
  ]);
  return {
    cloud,
    agent,
    browser: await cloud.browser(),
    castMemberId,
    locationId: (JSON.parse(locationList!) as { id: string }[])[0]!.id,
    sceneId: (JSON.parse(screenplay!) as { scenes: { id: string }[] }).scenes[0]!.id,
    profileId: (JSON.parse(importedProfile!) as { assetFile: { id: string } }).assetFile.id,
    coverId: (JSON.parse(importedCover!) as { assetFile: { id: string } }).assetFile.id,
  };
}

describe('calls per request in Renku Cloud (plan 0261\'s budgets)', () => {
  it('answers each request of the Studio walk with one object call and no R2 call, once the Worker knows the Project\'s object', async () => {
    const { cloud, browser, castMemberId, locationId, sceneId } = await walkProject();
    const project = '/studio-api/projects/harbor';
    // The Worker's first request for a Project in an isolate asks the AccountObject which object holds it.
    expect((await callsOf(cloud, () => browser.fetch(project))).workerToObjects).toEqual(['AccountObject', 'ProjectObject']);

    const walk = [
      '/studio-api/projects',
      project,
      `${project}/cast`,
      `${project}/cast/${castMemberId}/asset-files`,
      `${project}/continuity/locations`,
      `${project}/locations/${locationId}/asset-files`,
      `${project}/visual-language/lookbooks`,
      `${project}/screenplay/structure`,
      `${project}/screenplay/beat-gallery`,
      `${project}/screenplay/scenes/${sceneId}`,
      `${project}/screenplay/scenes/${sceneId}/shot-plans`,
      `${project}/production-path`,
      `${project}/continuity/cast`,
      `${project}/supporting-files`,
    ];
    for (const path of walk) {
      const calls = await callsOf(cloud, () => browser.fetch(path));
      expect({ path, status: calls.status, objects: calls.workerToObjects.length, r2: calls.r2 }).toEqual({ path, status: 200, objects: 1, r2: [] });
    }
    // A tab opens one Studio connection, which the AccountObject answers; its events and presence then travel on it, not as requests.
    const beforeConnection = cloud.calls.length;
    const { response, socket } = await browser.openStudioConnection({ browserSessionId: 'studio_browser_walk' });
    expect({ status: response.status, ...sortCalls(cloud.calls.slice(beforeConnection)) }).toMatchObject({ status: 101, workerToObjects: ['AccountObject'], r2: [] });
    socket!.send(JSON.stringify({ type: 'studio.connection.open', engaged: true, presence: { focus: { screen: 'projectLibrary' }, engagement: 'focused' } }));
    await cloud.accountObjects.settleWebSockets();
    expect(JSON.parse(String(socket!.received.at(-1)))).toMatchObject({ type: 'studio.connection.events' });
    // Studio's current focus is read from the AccountObject first, then answered by the Project the focus shows.
    expect((await callsOf(cloud, () => browser.fetch('/studio-api/studio/events/current'))).workerToObjects).toEqual(['AccountObject', 'AccountObject']);
    // A change sends the Project's new library summary to the AccountObject, from the ProjectObject.
    const changed = await callsOf(cloud, () => browser.fetch(`${project}/information`, { method: 'PATCH', body: JSON.stringify({ logline: 'A pier at dawn.' }), headers: { 'Content-Type': 'application/json' } }));
    expect(changed).toMatchObject({ status: 200, workerToObjects: ['ProjectObject'], betweenObjects: ['ProjectObject → AccountObject'], r2: [] });
  });

  it('delivers a stored file with one object call and at most one R2 read, none when the browser holds it', async () => {
    const { cloud, browser, profileId } = await walkProject();
    const file = `/studio-api/projects/harbor/asset-files/${profileId}`;
    await browser.fetch(file);
    expect(await callsOf(cloud, () => browser.fetch(file))).toMatchObject({ status: 200, workerToObjects: ['ProjectObject'], r2: ['Worker: get'] });
    expect(await callsOf(cloud, () => browser.fetch(file, { headers: { Range: 'bytes=0-3' } }))).toMatchObject({ status: 206, workerToObjects: ['ProjectObject'], r2: ['Worker: get'] });
    const held = `"${createHash('sha256').update(STILLS[0]!).digest('hex')}"`;
    expect(await callsOf(cloud, () => browser.fetch(file, { headers: { 'If-None-Match': held } }))).toMatchObject({ status: 304, workerToObjects: ['ProjectObject'], r2: [] });
  });

  it('runs each agent command with no R2 call: the session\'s initialize and the batch from the AccountObject, the commands in the Project\'s object', async () => {
    const { cloud, agent, sceneId } = await walkProject();
    for (const args of [['info', 'show', '--json'], ['cast', 'list', '--json'], ['screenplay', 'show', '--json'], ['generation', 'context', '--purpose', 'scene.storyboard-sheet', '--target', `scene:${sceneId}`, '--json']]) {
      const calls = await callsOf(cloud, () => run(agent, [{ args }]));
      expect({ args, worker: calls.workerToObjects, r2: calls.r2 }).toEqual({ args, worker: ['AccountObject', 'AccountObject'], r2: [] });
      expect(calls.betweenObjects.slice(0, 2)).toEqual(['AccountObject → ProjectObject', 'AccountObject → ProjectObject']);
      // What the commands read of the account's state (its Renku config) comes from the AccountObject.
      expect(calls.betweenObjects.slice(2).every((call) => call === 'ProjectObject → AccountObject')).toBe(true);
    }
  });

  it('G7: answers an open panel\'s poll from its Project\'s object, with no R2 call and nothing running for it between polls', async () => {
    const { cloud, profileId, coverId } = await walkProject();
    const codex = await cloud.connect('codex-mcp-client', CODEX_UI);
    const opened = await codex.callRaw('image.edit.target.choose', { project: 'harbor', assetFileIds: [profileId, coverId], suggestedAssetFileId: profileId });
    expect(opened.isError, JSON.stringify(opened.structuredContent ?? opened.content)).not.toBe(true);
    const { chooserId } = (opened.structuredContent as { chooser: { chooserId: string } }).chooser;
    const poll = await callsOf(cloud, () => codex.client.readResource({ uri: `renku-image-target://${chooserId}` }));
    expect(poll).toMatchObject({ workerToObjects: ['AccountObject', 'ProjectObject'], betweenObjects: [], r2: [] });
    // The object's one alarm is the panel record's day after its last use; nothing else stays due.
    const objectName = `${cloud.accountId}/${(await cloud.env.ACCOUNT_OBJECT.getByName(cloud.accountId).resolveProject('harbor') as { ok: true; value: { projectId: string } }).value.projectId}`;
    const alarm = await cloud.projectObjects.storage(objectName).getAlarm();
    expect(alarm! - Date.now()).toBeGreaterThan(23 * 60 * 60_000);
  });
});
