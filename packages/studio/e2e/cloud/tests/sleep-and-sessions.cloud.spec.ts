import { expect, type Page } from '@playwright/test';
import { CLOUD_E2E_SKIP_REASON, readCloudE2eAccount } from '../fixtures/cloud-e2e-environment';
import { test } from '../fixtures/cloud-e2e-test';
import { generationJobsDocument, generationReview, ROOM_SCENE, stillPng } from '../fixtures/cloud-fixture-files';
import { addHarborLocation, importScreenplay } from '../fixtures/cloud-projects';
import { openStudio } from '../fixtures/cloud-studio-pages';
import { forceSandboxSleep, readSandboxPhase } from '../fixtures/sandbox-sleep';

test.skip(readCloudE2eAccount() === null, CLOUD_E2E_SKIP_REASON);

const ROUTE_CHOOSER_URI = 'ui://renku/route-chooser';
const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';
/** The open tab reports its focus with a heartbeat every minute. */
const FOCUS_REPORT_TIMEOUT_MS = 3 * 60_000;

interface RecordedJob {
  id: string;
  providerJobId: string;
  status: string;
}

interface StudioEvent {
  id: string;
  type: string;
  projectRef?: { name: string };
  focus?: { screen: string; selection?: { type: string } };
}

interface StudioCurrent {
  project: { name: string } | null;
  selection: { type: string } | null;
}

test.describe('Renku Cloud across a forced sleep', () => {
  test('F8: a job recorded before a forced sleep is listed as unfinished by a new session, which brings its output in and finishes it', async ({ connectAgent, cloudProjects, signedInAccount }) => {
    const first = await connectAgent();
    const project = await cloudProjects.create(first, 'F8');
    const harborId = await addHarborLocation(first);
    const review = generationReview('slow-tide', 'A slow tide over the stone harbor.');
    const providerJobId = `acme-job-${Date.now().toString(36)}`;
    const recorded = await first.renkuJson<{ jobs: RecordedJob[] }>(['generation', 'job', 'record', '--file', review.jobsPath], {
      [review.path]: review.text,
      [review.jobsPath]: generationJobsDocument(review, providerJobId),
    });
    expect(recorded.jobs).toEqual([expect.objectContaining({ providerJobId, status: 'submitted' })]);
    await first.close();

    await forceSandboxSleep(signedInAccount.account);

    const later = await connectAgent();
    expect(later.sessionId).not.toBe(first.sessionId);
    await later.openProject(project.projectName);
    const listed = await later.renkuJson<{ jobs: RecordedJob[] }>(['generation', 'job', 'list', '--unfinished']);
    const unfinished = listed.jobs.find((job) => job.providerJobId === providerJobId);
    expect(unfinished).toEqual(expect.objectContaining({ id: recorded.jobs[0]!.id, status: 'submitted' }));
    const [output] = await later.uploadFiles([{ fileName: `${providerJobId}.png`, bytes: stillPng() }]);
    await later.renkuJson(
      ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${harborId}`, '--source', output!, '--title', 'Slow tide', '--job', unfinished!.id, '--receipt', review.receiptPath],
      { [review.receiptPath]: JSON.stringify({ requestId: providerJobId }) },
    );
    const after = await later.renkuJson<{ jobs: RecordedJob[] }>(['generation', 'job', 'list', '--unfinished']);
    expect(after.jobs.map((job) => job.providerJobId)).not.toContain(providerJobId);
  });

  test('G5: after a forced sleep and a wake, Studio events are kept and the open tab reports what the person is looking at', async ({ page, connectAgent, cloudProjects, signedInAccount }) => {
    const agent = await connectAgent();
    const project = await cloudProjects.create(agent, 'G5');
    await importScreenplay(agent, [ROOM_SCENE]);
    await openStudio(page, `/projects/${encodeURIComponent(project.projectName)}/screenplay`);
    await expect.poll(async () => focusOf(await agent.renkuJson<StudioCurrent>(['studio', 'current'])), { timeout: 60_000 })
      .toEqual({ project: project.projectName, selection: 'screenplay' });
    const before = await readStudioEvents(page);

    await forceSandboxSleep(signedInAccount.account);
    await expect(page.getByText('Studio is asleep. Your work is saved.')).toBeVisible({ timeout: 60_000 });

    // The agent's next command wakes the sandbox while the person's tab stays open.
    await agent.renkuJson(['project', 'current']);
    await expect.poll(async () => newFocusReports(await readStudioEvents(page), before, project.projectName).length, {
      timeout: FOCUS_REPORT_TIMEOUT_MS,
      intervals: [5_000],
    }).toBeGreaterThan(0);
    const after = await readStudioEvents(page);
    expect(after.map((event) => event.id)).toEqual(expect.arrayContaining(before.map((event) => event.id)));
    expect(focusOf(await agent.renkuJson<StudioCurrent>(['studio', 'current']))).toEqual({ project: project.projectName, selection: 'screenplay' });
  });

  test('G6: a Codex connection keeps its MCP session across a forced sleep, and Codex panels still open', async ({ connectAgent, cloudProjects, signedInAccount }) => {
    const codex = await connectAgent('codex-mcp-client');
    const project = await cloudProjects.create(codex, 'G6');
    const sessionId = codex.sessionId;
    expect(sessionId).toBeTruthy();
    expect(await codex.call('generation.review.capabilities', {})).toMatchObject({ panel: { status: 'advertised' } });

    await forceSandboxSleep(signedInAccount.account);

    expect(await codex.renkuJson(['project', 'current'])).toMatchObject({ project: { projectName: project.projectName } });
    expect(codex.sessionId).toBe(sessionId);
    expect(codex.exchanges.map((exchange) => exchange.status)).not.toContain(404);
    expect(await codex.call('generation.review.capabilities', {})).toMatchObject({ client: { name: 'codex-mcp-client' }, panel: { status: 'advertised' } });
    const opened = await codex.call<{ chooser: { choiceId: string } }>('generation.route.choose', {
      project: project.projectName,
      purpose: 'image.edit',
      generationType: 'imageEdit',
      defaultModelList: 'skill:media-producer/references/default-models.json',
    });
    expect(opened.chooser.choiceId).toEqual(expect.any(String));
    const panel = await codex.readResource(ROUTE_CHOOSER_URI);
    expect(panel.contents[0]).toMatchObject({ uri: ROUTE_CHOOSER_URI, mimeType: MCP_APP_MIME_TYPE });
  });

  test('G7: an open panel\'s polling is background traffic, and a poll to a sleeping sandbox gets 503 without waking it', async ({ page, connectAgent, signedInAccount }) => {
    const panel = await connectAgent('codex-mcp-client');
    await panel.readResource(ROUTE_CHOOSER_URI);
    expect(panel.lastExchange('resources/read')).toMatchObject({ status: 200, activity: 'background' });
    await panel.call('generation.review.capabilities', {});
    expect(panel.lastExchange('tools/call')).toMatchObject({ status: 200, activity: null });

    await forceSandboxSleep(signedInAccount.account);

    await expect(panel.readResource(ROUTE_CHOOSER_URI)).rejects.toThrow();
    expect(panel.lastExchange('resources/read')).toMatchObject({ status: 503, errorCode: 'FRONT_DOOR_SANDBOX_ASLEEP' });
    expect(await readSandboxPhase(page)).toBe('asleep');
  });
});

function focusOf(current: StudioCurrent): { project: string | null; selection: string | null } {
  return { project: current.project?.name ?? null, selection: current.selection?.type ?? null };
}

/** Studio's event log, read by the person's tab as Studio reads it; empty while the sandbox sleeps. */
async function readStudioEvents(page: Page): Promise<StudioEvent[]> {
  return await page.evaluate(async () => {
    const response = await fetch('/studio-api/studio/events', { cache: 'no-store' });
    return response.ok ? ((await response.json()) as { events: StudioEvent[] }).events : [];
  });
}

/** Activity the tab reported after `before`, naming the project and the Screenplay it shows. */
function newFocusReports(events: StudioEvent[], before: StudioEvent[], projectName: string): StudioEvent[] {
  const known = new Set(before.map((event) => event.id));
  return events.filter((event) => !known.has(event.id)
    && event.type === 'studio.browserSessionActive'
    && event.projectRef?.name === projectName
    && event.focus?.selection?.type === 'screenplay');
}
