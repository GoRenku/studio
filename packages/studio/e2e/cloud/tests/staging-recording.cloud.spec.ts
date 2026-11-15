import { expect } from '@playwright/test';
import type { RenkuCommandReport } from '../fixtures/cloud-agent';
import { CLOUD_E2E_ORIGIN, readMissingCloudE2eRequirement } from '../fixtures/cloud-e2e-environment';
import { test } from '../fixtures/cloud-e2e-test';
import { ROOM_SCENE } from '../fixtures/cloud-fixture-files';
import { createStagedPrevisPlan, importScreenplay } from '../fixtures/cloud-projects';
import { openStudio } from '../fixtures/cloud-studio-pages';

const missingRequirement = readMissingCloudE2eRequirement();
test.skip(missingRequirement !== null, missingRequirement ?? '');

// Studio records H.264 video with WebCodecs, which Google Chrome has and Playwright's own Chromium build does not.
test.use({ channel: 'chrome' });

const RECORDING_TIMEOUT_MS = 3 * 60_000;

interface StagingRecordingReport {
  shotPlanId: string;
  revision: { number: number };
}

test('H1: staging record hands back the recorder link; the person\'s browser records the staging and the command finishes with the saved revision', async ({ page, connectAgent, cloudProjects }) => {
  const agent = await connectAgent();
  const project = await cloudProjects.create(agent, 'H1');
  const [scene] = await importScreenplay(agent, [ROOM_SCENE]);
  const shotPlanId = await createStagedPrevisPlan(agent, scene!.id);

  let report = await agent.call<RenkuCommandReport>('renku_command', { commands: [{ args: ['shot-plan', 'staging', 'record', '--shot-plan', shotPlanId, '--json'] }] });
  while (report.status === 'running' && !report.runningCommand?.stdout.trim()) {
    report = await agent.call<RenkuCommandReport>('renku_command', { runId: report.runId });
  }
  if (report.status !== 'running') {
    throw new Error(`staging record finished before anyone opened its recorder link: ${JSON.stringify(report)}`);
  }
  const { recorderUrl } = JSON.parse(report.runningCommand!.stdout.split('\n')[0]!) as { recorderUrl: string };
  expect(recorderUrl).toBe(`${CLOUD_E2E_ORIGIN}/record/staging/${project.projectName}/${shotPlanId}`);

  await openStudio(page, new URL(recorderUrl).pathname);
  await expect(page.getByText('Saved as Previs revision 1.')).toBeVisible({ timeout: RECORDING_TIMEOUT_MS });

  while (report.status === 'running') {
    report = await agent.call<RenkuCommandReport>('renku_command', { runId: report.runId });
  }
  const [result] = report.results;
  expect(result).toMatchObject({ outcome: 'succeeded', exitCode: 0 });
  const [linkLine, ...answer] = result!.stdout!.split('\n');
  expect(JSON.parse(linkLine!)).toEqual({ recorderUrl });
  expect(JSON.parse(answer.join('\n')) as StagingRecordingReport).toMatchObject({ shotPlanId, revision: { number: 1 } });
});

test('H2: the person records a staging with Studio\'s Record button in the cloud, and the revision lands in the project', async ({ page, connectAgent, cloudProjects }) => {
  const agent = await connectAgent();
  const project = await cloudProjects.create(agent, 'H2');
  const [scene] = await importScreenplay(agent, [ROOM_SCENE]);
  const shotPlanId = await createStagedPrevisPlan(agent, scene!.id);

  const staging = new URLSearchParams({ sceneTab: 'shotPlans', shotPlan: shotPlanId, shotPlanTab: 'staging' });
  await openStudio(page, `/projects/${encodeURIComponent(project.projectName)}/scenes/${encodeURIComponent(scene!.id)}?${staging}`);
  await page.getByRole('button', { name: 'Record revision 1' }).click();
  await page.getByRole('dialog', { name: 'Record revision 1' }).getByRole('button', { name: /^Record \d+ videos?$/ }).click();
  await expect(page.getByRole('dialog', { name: 'Revision 1 saved' })).toBeVisible({ timeout: RECORDING_TIMEOUT_MS });

  const previs = await agent.renkuJson<{ revisions: unknown[] }>(['shot-plan', 'previs', 'show', '--shot-plan', shotPlanId]);
  expect(previs.revisions).toHaveLength(1);
});
