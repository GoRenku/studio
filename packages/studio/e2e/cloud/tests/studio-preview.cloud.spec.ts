import { expect } from '@playwright/test';
import { readMissingCloudE2eRequirement } from '../fixtures/cloud-e2e-environment';
import { test } from '../fixtures/cloud-e2e-test';
import { generationReview } from '../fixtures/cloud-fixture-files';
import { openStudio } from '../fixtures/cloud-studio-pages';

const missingRequirement = readMissingCloudE2eRequirement();
test.skip(missingRequirement !== null, missingRequirement ?? '');

/** Studio delivers previews through its event poll, every two seconds. */
const PREVIEW_TIMEOUT_MS = 60_000;

interface PreviewAnswer {
  valid: boolean;
  requestCount: number;
  studio: { delivery: 'delivered' | 'waiting' };
}

test('G4: a preview sent before any tab is open waits, shows when a tab opens the project, and the next preview reaches that tab', async ({ page, connectAgent, cloudProjects }) => {
  const agent = await connectAgent();
  const project = await cloudProjects.create(agent, 'G4');
  const dawn = generationReview('harbor-dawn', 'A stone harbor at dawn, gulls over the quay.');
  const waiting = await agent.renkuJson<PreviewAnswer>(['generation', 'preview', 'show', '--file', dawn.path], { [dawn.path]: dawn.text });
  expect(waiting).toMatchObject({ valid: true, requestCount: 1, studio: { delivery: 'waiting' } });

  await openStudio(page, `/projects/${encodeURIComponent(project.projectName)}`);
  const dawnPreview = page.getByRole('dialog').filter({ hasText: dawn.prompt });
  await expect(dawnPreview).toBeVisible({ timeout: PREVIEW_TIMEOUT_MS });
  await page.keyboard.press('Escape');
  await expect(dawnPreview).toBeHidden();

  const dusk = generationReview('harbor-dusk', 'The same harbor at dusk, lamps lit along the quay.');
  const delivered = await agent.renkuJson<PreviewAnswer>(['generation', 'preview', 'show', '--file', dusk.path], { [dusk.path]: dusk.text });
  expect(delivered).toMatchObject({ valid: true, requestCount: 1, studio: { delivery: 'delivered' } });
  await expect(page.getByRole('dialog').filter({ hasText: dusk.prompt })).toBeVisible({ timeout: PREVIEW_TIMEOUT_MS });
});
