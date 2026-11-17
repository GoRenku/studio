import { expect, type Page } from '@playwright/test';
import type {
  StudioE2eMovieProject,
  StudioE2eProject,
} from '../fixtures/studio-e2e-project';

export class MovieStudioPage {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async expectProjectInformationVisible(project: StudioE2eProject): Promise<void> {
    await this.openProjectInformationTab();
    await expect(
      this.page.getByText(project.projectName, { exact: true })
    ).toBeVisible();
    await expect(this.page.getByLabel('Title')).toHaveValue(project.title);
  }

  async editProjectInformation(input: {
    title: string;
    logline: string;
    synopsis: string;
    projectLanguage: string;
  }): Promise<void> {
    const projectName = decodeURIComponent(new URL(this.page.url()).pathname.split('/')[2] ?? '');
    await this.openProjectInformationTab();
    await this.page.getByLabel('Title').fill(input.title);
    await this.page.getByLabel('Logline').fill(input.logline);
    await this.page.getByLabel('Synopsis').fill(input.synopsis);
    await this.page.getByLabel('Project language').click();
    await this.page.getByRole('option', { name: input.projectLanguage }).click();
    await expect(this.page.getByText('Add language')).toHaveCount(0);
    await expect
      .poll(
        async () =>
          await this.page.evaluate(async (name) => {
            const response = await fetch(
              `/studio-api/projects/${encodeURIComponent(name)}/information`
            );
            const body = (await response.json()) as {
              resource?: {
                title?: string;
                languages?: Array<{ localeTag: string; isBase: boolean }>;
              };
            };
            return {
              title: body.resource?.title ?? null,
              baseLocaleTag:
                body.resource?.languages?.find((language) => language.isBase)
                  ?.localeTag ?? null,
            };
          }, projectName),
        { timeout: 15_000 }
      )
      .toEqual({ title: input.title, baseLocaleTag: 'es-ES' });
  }

  async expectProjectInformationValues(input: {
    title: string;
    logline: string;
    synopsis: string;
    projectLanguage: string;
  }): Promise<void> {
    await this.openProjectInformationTab();
    await expect(this.page.getByLabel('Title')).toHaveValue(input.title);
    await expect(this.page.getByLabel('Logline')).toHaveValue(input.logline);
    await expect(this.page.getByLabel('Synopsis')).toHaveValue(input.synopsis);
    await expect(this.page.getByLabel('Project language')).toContainText(
      input.projectLanguage
    );
    await expect(this.page.getByText('Add language')).toHaveCount(0);
  }

  /** Project Details opens on its Overview tab; the information fields are on Project Info. */
  async openProjectInformationTab(): Promise<void> {
    await this.page.getByRole('tab', { name: 'Project Info' }).click();
  }

  async gotoProject(project: StudioE2eProject): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(project.projectName)}`);
  }

  async gotoScreenplay(project: StudioE2eProject): Promise<void> {
    await this.page.goto(
      `/projects/${encodeURIComponent(project.projectName)}/screenplay`
    );
  }

  /** Act and Sequence rows only disclose Scenes in the sidebar; they have no routes. */
  async openSceneThroughScreenplaySections(): Promise<void> {
    const sidebar = this.page.getByRole('complementary');
    const sequenceRow = sidebar.getByRole('button', {
      name: 'The Bombardment 1 scene',
    });
    const sceneRow = sidebar.getByRole('button', {
      name: '1 - Ceremony Becomes Physics Scene',
    });
    await expect(sidebar.getByRole('button', { name: 'Act I 1 scene' }))
      .toBeVisible();
    await expect(sequenceRow).toHaveCount(0);
    await sidebar.getByRole('button', { name: 'Expand Act I' }).click();
    await expect(sequenceRow).toBeVisible();
    await expect(sceneRow).toHaveCount(0);
    await sidebar.getByRole('button', { name: 'Expand The Bombardment' }).click();
    await sceneRow.click();
  }

  async gotoCastMember(project: StudioE2eMovieProject): Promise<void> {
    await this.page.goto(
      `/projects/${encodeURIComponent(project.projectName)}/cast/${encodeURIComponent(project.castMemberId)}`
    );
  }

  async openCastAssetsTab(): Promise<void> {
    await this.page.getByRole('tab', { name: 'Assets' }).click();
    await expect(
      this.page.getByRole('heading', { name: 'Profile Images' })
    ).toBeVisible();
  }

  async openProfileImagePreview(input: {
    cardName: string;
    dialogName: string;
  }): Promise<void> {
    await this.page.getByRole('button', { name: input.cardName }).click();
    await expect(
      this.page.getByRole('dialog', { name: input.dialogName })
    ).toBeVisible();
    await this.page.getByLabel('Close image preview').click();
    await expect(
      this.page.getByRole('dialog', { name: input.dialogName })
    ).toBeHidden();
  }

  async clearProfileImagePick(): Promise<void> {
    await this.page.getByLabel('Clear profile image pick').click();
    await expect(this.page.getByLabel('Set profile image pick')).toBeVisible();
  }

  async expectProfileImageVisible(title: string): Promise<void> {
    await expect(this.page.getByRole('button', { name: title, exact: true })).toBeVisible({
      timeout: 15_000,
    });
  }

  /** Waits until Studio receives a change of this resource over its connection, as the agent's command reports it. */
  async waitForResourceChange(resourceKey: string): Promise<void> {
    await this.page.evaluate(
      (key) => new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Studio received no change of ${key}.`)), 15_000);
        const listener = (event: Event) => {
          if ((event as CustomEvent<{ resourceKeys: string[] }>).detail.resourceKeys.includes(key)) {
            clearTimeout(timer);
            window.removeEventListener('renku:studio-resource-changed', listener);
            resolve();
          }
        };
        window.addEventListener('renku:studio-resource-changed', listener);
      }),
      resourceKey
    );
  }
}
