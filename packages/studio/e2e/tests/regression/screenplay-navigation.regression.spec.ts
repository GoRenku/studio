import { MovieStudioPage } from '../../pages/movie-studio-page';
import { SceneDetailPage, sceneRoute as sceneDetailRoute } from '../../pages/scene-detail-page';
import { expect, test } from '../../fixtures/studio-e2e-test';
import { studioE2eStructuredShotDescription } from '../../fixtures/studio-e2e-project';

test('opens a Scene through its Act and Sequence rows with narrative content', async ({
  page,
  movieProject,
}) => {
  const movieStudio = new MovieStudioPage(page);
  const sceneDetail = new SceneDetailPage(page);

  await movieStudio.gotoScreenplay(movieProject);
  await movieStudio.openSceneThroughScreenplaySections();
  await expect(page).toHaveURL(sceneDetailRoute(movieProject));
  await sceneDetail.expectNarrativeVisible();
  await page
    .locator('[data-slot="tooltip-trigger"]')
    .filter({ hasText: 'Urban' })
    .hover();
  const narrativePreview = page
    .locator('[data-slot="tooltip-content"][data-side]')
    .getByRole('figure', { name: 'Urban' })
    .first();
  await expect(
    narrativePreview.getByRole('img', { name: 'Urban profile image' })
  ).toBeVisible();
  await expect(narrativePreview).toHaveText('Urban');
});

test('selects Scene Beats and navigates the Shot Plan rail', async ({
  page,
  movieProject,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const sceneRoute = `/projects/${encodeURIComponent(movieProject.projectName)}/scenes/${encodeURIComponent(movieProject.sceneId)}`;
  await page.goto(`${sceneRoute}?sceneTab=beats&beat=${movieProject.firstBeatId}`);
  await expect(page.getByText('Gate pressure', { exact: true }).first())
    .toBeVisible();
  await page.getByRole('button', { name: 'Beat 2 - Crew reaction' }).click();
  await expect(page).toHaveURL(
    `${sceneRoute}?sceneTab=beats&beat=${movieProject.secondBeatId}`
  );
  await expect(page.getByText('Show consequence through human response.'))
    .toBeVisible();

  await page.goto(`${sceneRoute}?sceneTab=shotPlans`);
  await page.getByRole('button', {
    name: 'Open Shot Plan Gate pressure coverage',
  }).click();
  await expect(
    page.getByRole('heading', { name: 'Urban holds beside the cannon' })
  ).toBeVisible();
  await expect(page.getByText('24mm lens')).toBeVisible();
  await expect(page.getByText('Deep Focus')).toBeVisible();
  // Shot brief and description text is opaque: authored handles stay exactly as written.
  await expect(page.getByText('Focus on @urban', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Description' }).click();
  const descriptionEditor = page.getByRole('textbox', {
    name: 'Shot description',
  });
  await expect(descriptionEditor).toHaveAttribute('aria-readonly', 'true');
  await expect(descriptionEditor)
    .toContainText('Hold @urban against the scale of @city-gate.');
  await descriptionEditor.focus();
  await descriptionEditor.press('ControlOrMeta+A');
  await descriptionEditor.press('ControlOrMeta+C');
  await expect.poll(
    () => page.evaluate(async () => navigator.clipboard.readText())
  ).toBe(studioE2eStructuredShotDescription);
  await page.getByRole('button', { name: 'Select Shot 2' }).click();
  await expect(page).toHaveURL(
    `${sceneRoute}?sceneTab=shotPlans&shotPlan=${movieProject.shotPlanId}&shot=${movieProject.secondShotId}`
  );
  await expect(
    page.getByRole('heading', { name: 'The crew absorbs the result' })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back to Shot Plans' }).click();
  await expect(page).toHaveURL(`${sceneRoute}?sceneTab=shotPlans`);
});
