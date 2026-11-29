import { expect, type Page } from '@playwright/test';
import type { StudioE2eMovieProject } from '../fixtures/studio-e2e-project';

export class MediaSurfacePage {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async gotoLocation(project: StudioE2eMovieProject): Promise<void> {
    await this.page.goto(
      `/projects/${encodeURIComponent(project.projectName)}/locations/${encodeURIComponent(project.locationId)}`
    );
    await expect(
      this.page
        .getByLabel('Details')
        .getByRole('heading', { name: 'City Gate' })
    ).toBeVisible();
  }

  async openLocationVisualContent(): Promise<void> {
    await this.page.getByRole('tab', { name: 'Assets' }).click();
    await expect(
      this.page.getByRole('heading', { name: 'Location Sheets' })
    ).toBeVisible();
  }

  async previewLocationSheet(): Promise<void> {
    await this.page
      .getByRole('button', {
        name: 'The gate, approach, and defensive masonry.',
      })
      .click();
    await expect(
      this.page.getByRole('dialog', { name: /Gate Location Sheet/i })
    ).toBeVisible();
    await this.page.getByLabel('Close image preview').click();
  }

  async expectLocationSheetVisible(title: string): Promise<void> {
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
