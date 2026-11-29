import { expect, type Page } from '@playwright/test';
import type { StudioE2eMovieProject } from '../fixtures/studio-e2e-project';

export class SceneDetailPage {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async gotoNarrative(project: StudioE2eMovieProject): Promise<void> {
    await this.page.goto(sceneRoute(project));
    await this.expectNarrativeVisible();
  }

  async expectNarrativeVisible(): Promise<void> {
    await expect(
      this.page.getByRole('heading', { name: '1 - Ceremony Becomes Physics' })
    ).toBeVisible();
    await expect(
      this.page.getByRole('button', { name: /1 - Ceremony Becomes Physics/ })
    ).toBeVisible();
    await expect(this.page.getByText('Urban stands near the cannon')).toBeVisible();
    await expect(this.page.getByText('Hold the gate.')).toBeVisible();
    await expect(
      this.page.getByRole('group', { name: 'Dialogue by URBAN' })
        .locator('[data-dialogue-turn-number="1"]')
    ).toHaveText('1');
  }

  async gotoShotPlanAudio(project: StudioE2eMovieProject): Promise<void> {
    await this.page.goto(shotPlanAudioRoute(project));
    await expect(this.page.getByRole('tab', { name: 'Audio' })).toHaveAttribute(
      'data-state',
      'active'
    );
  }

  async expectDialogueAudioTakeVisible(): Promise<void> {
    await expect(this.page.getByText('Hold the gate.', { exact: true })).toBeVisible();
    await expect(this.page.getByText('Take 1', { exact: true })).toBeVisible();
    await expect(this.page.getByRole('button', { name: 'Play Take 1' }))
      .toBeVisible();
  }

  async expectDialogueAudioTakeSelected(selected: boolean): Promise<void> {
    await expect(this.dialogueAudioTakeSelection(selected))
      .toHaveAttribute('aria-pressed', String(selected));
  }

  async selectDialogueAudioTake(): Promise<void> {
    await this.dialogueAudioTakeSelection(false).click();
    await this.expectDialogueAudioTakeSelected(true);
  }

  async clearDialogueAudioTakeSelection(): Promise<void> {
    await this.dialogueAudioTakeSelection(true).click();
    await this.expectDialogueAudioTakeSelected(false);
  }

  private dialogueAudioTakeSelection(selected: boolean) {
    return this.page.getByRole('button', {
      name: selected
        ? 'Remove Take 1 of Line 1 from selected audio'
        : 'Select Take 1 of Line 1 as audio context',
    });
  }
}

export function sceneRoute(project: StudioE2eMovieProject): string {
  return `/projects/${encodeURIComponent(project.projectName)}/scenes/${encodeURIComponent(project.sceneId)}`;
}

export function shotPlanAudioRoute(project: StudioE2eMovieProject): string {
  return `${sceneRoute(project)}?sceneTab=shotPlans&shotPlan=${encodeURIComponent(project.shotPlanId)}&shotPlanTab=audio`;
}
