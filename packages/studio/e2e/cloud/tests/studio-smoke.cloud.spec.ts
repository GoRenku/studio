import { expect } from '@playwright/test';
import { ProjectLibraryPage } from '../../pages/project-library-page';
import { CLOUD_E2E_SKIP_REASON, readCloudE2eAccount } from '../fixtures/cloud-e2e-environment';
import { test } from '../fixtures/cloud-e2e-test';
import { GARDEN_SCENE, ROOM_SCENE } from '../fixtures/cloud-fixture-files';
import { addAdaCastMember, importScreenplay, importStill } from '../fixtures/cloud-projects';
import { openStudio } from '../fixtures/cloud-studio-pages';

test.skip(readCloudE2eAccount() === null, CLOUD_E2E_SKIP_REASON);

/** Studio's smoke checks, run against the real sandbox through the front door. */
test.describe('Studio through the front door', () => {
  test('J1: the Project Library lists a project the agent made and opens it', async ({ page, connectAgent, cloudProjects }) => {
    const agent = await connectAgent();
    const project = await cloudProjects.create(agent, 'J1');
    const library = new ProjectLibraryPage(page);

    await openStudio(page, '/');
    await library.expectProjectVisible(project);
    await library.openProject(project);

    await expect(page.getByLabel('Title')).toHaveValue(project.title);
    await expect(page.getByRole('button', { name: 'Go to Renku Studio home' })).toBeVisible();
  });

  test('J1: a Project created in the Project Library opens, and the Library deletes it again', async ({ page }) => {
    const title = `Cloud E2E Library ${Date.now().toString(36)}`;
    const project = { title, projectName: title.toLowerCase().replace(/[^a-z0-9]+/g, '-') };
    const library = new ProjectLibraryPage(page);

    await openStudio(page, '/');
    await page.getByRole('button', { name: 'Create Project', exact: true }).first().click();
    await page.getByLabel('Project title *').fill(project.title);
    await expect(page.getByLabel('Folder name *')).toHaveValue(project.projectName);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${project.projectName}/?$`));
    await expect(page.getByLabel('Title')).toHaveValue(project.title);

    await page.getByRole('button', { name: 'Go to Renku Studio home' }).click();
    await library.expectProjectVisible(project);
    await library.deleteProject(project);
  });

  test('J1: a Scene keeps its route across reload and browser navigation', async ({ page, connectAgent, cloudProjects }) => {
    const agent = await connectAgent();
    const project = await cloudProjects.create(agent, 'J1');
    const [room, garden] = await importScreenplay(agent, [ROOM_SCENE, GARDEN_SCENE]);
    const sceneRoute = (sceneId: string) => `/projects/${encodeURIComponent(project.projectName)}/scenes/${encodeURIComponent(sceneId)}`;

    await openStudio(page, sceneRoute(room!.id));
    await expect(page.getByText(ROOM_SCENE.heading).first()).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(new RegExp(`${sceneRoute(room!.id)}$`));
    await expect(page.getByText(ROOM_SCENE.heading).first()).toBeVisible();

    await page.goto(sceneRoute(garden!.id));
    await expect(page.getByText(GARDEN_SCENE.heading).first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${sceneRoute(room!.id)}$`));
    await page.goForward();
    await expect(page).toHaveURL(new RegExp(`${sceneRoute(garden!.id)}$`));
  });

  test('J1: a Cast Member\'s profile image loads through the front door and opens in its preview', async ({ page, connectAgent, cloudProjects }) => {
    const agent = await connectAgent();
    const project = await cloudProjects.create(agent, 'J1');
    const adaId = await addAdaCastMember(agent);
    await importStill(agent, { fileName: 'ada-profile.png', purpose: 'cast.profile', target: `cast:${adaId}`, title: 'Ada Profile' });

    await openStudio(page, `/projects/${encodeURIComponent(project.projectName)}/cast/${encodeURIComponent(adaId)}`);
    await page.getByRole('tab', { name: 'Assets' }).click();
    await expect(page.getByRole('heading', { name: 'Profile Images' })).toBeVisible();
    const profile = page.getByRole('button', { name: 'Ada Profile' });
    const card = profile.locator('xpath=ancestor::*[@data-media-card]');
    await expect.poll(async () => await card.locator('img').first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

    await profile.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByLabel('Close image preview').click();
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('J1: Settings in the cloud has no provider key section', async ({ page }) => {
    await openStudio(page, '/');
    await page.getByRole('button', { name: 'Open Settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await expect(settings).toBeVisible();
    await expect(settings.getByText('Provider API keys')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
  });
});
