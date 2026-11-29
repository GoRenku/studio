import fs from 'node:fs/promises';
import { expect, type Locator } from '@playwright/test';
import { readMissingCloudE2eRequirement } from '../fixtures/cloud-e2e-environment';
import { test } from '../fixtures/cloud-e2e-test';
import { appendFinalDraftScene, finalDraftScreenplay, GARDEN_SCENE, ROOM_SCENE, TOWER_SCENE } from '../fixtures/cloud-fixture-files';
import { importScreenplay, readScenes } from '../fixtures/cloud-projects';
import { openExternalScreenplayDialog, openStudio } from '../fixtures/cloud-studio-pages';

const missingRequirement = readMissingCloudE2eRequirement();
test.skip(missingRequirement !== null, missingRequirement ?? '');

/** A review compares the export with the whole production before it can be applied. */
const REVIEW_TIMEOUT_MS = 60_000;

test('I5: an FDX the agent puts in place, and one the person downloads from Studio, edits and uploads, are each reviewed and applied', async ({ page, connectAgent, cloudProjects }) => {
  const agent = await connectAgent();
  const project = await cloudProjects.create(agent, 'I5');
  await importScreenplay(agent, [ROOM_SCENE]);
  const agentEdit = finalDraftScreenplay([ROOM_SCENE, GARDEN_SCENE]);
  expect(await agent.renkuJson(['screenplay', 'fdx', 'update', '--source', 'tmp/uploads/agent-edit.fdx'], { 'tmp/uploads/agent-edit.fdx': agentEdit }))
    .toMatchObject({ exportPath: 'screenplay/edit/script.fdx', state: 'pending' });

  await openStudio(page, `/projects/${encodeURIComponent(project.projectName)}/screenplay`);
  await applyReviewedUpdate(await openExternalScreenplayDialog(page), '1 → 2 Scenes');
  await expect.poll(async () => (await readScenes(agent)).map((scene) => scene.heading)).toEqual([ROOM_SCENE.heading, GARDEN_SCENE.heading]);

  const external = await openExternalScreenplayDialog(page);
  const [download] = await Promise.all([page.waitForEvent('download'), external.getByRole('button', { name: 'Download FDX' }).click()]);
  const exported = await fs.readFile(await download.path(), 'utf8');
  expect(exported).toBe(agentEdit);
  await external.getByLabel('Upload updated FDX').setInputFiles({
    name: 'script.fdx',
    mimeType: 'application/xml',
    buffer: Buffer.from(appendFinalDraftScene(exported, TOWER_SCENE)),
  });
  await applyReviewedUpdate(external, '2 → 3 Scenes');
  await expect.poll(async () => (await readScenes(agent)).map((scene) => scene.heading))
    .toEqual([ROOM_SCENE.heading, GARDEN_SCENE.heading, TOWER_SCENE.heading]);
});

/** Waits for the review of the waiting export, checks its Scene counts and applies it. */
async function applyReviewedUpdate(dialog: Locator, sceneCounts: string): Promise<void> {
  const update = dialog.getByRole('button', { name: 'Update screenplay', exact: true });
  await expect(update).toBeEnabled({ timeout: REVIEW_TIMEOUT_MS });
  await expect(dialog).toContainText(sceneCounts);
  await update.click();
  await expect(dialog).toBeHidden();
}
