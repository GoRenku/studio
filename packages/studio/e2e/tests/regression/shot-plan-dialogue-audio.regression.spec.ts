import { SceneDetailPage } from '../../pages/scene-detail-page';
import { test } from '../../fixtures/studio-e2e-test';

test('shows Shot Plan dialogue audio after reload', async ({
  page,
  movieProject,
}) => {
  const sceneDetail = new SceneDetailPage(page);

  await sceneDetail.gotoShotPlanAudio(movieProject);
  await sceneDetail.expectDialogueAudioTakeVisible();

  await page.reload();
  await sceneDetail.expectDialogueAudioTakeVisible();
});

test('persists the Shot Plan dialogue audio Take selection', async ({
  page,
  movieProject,
}) => {
  const sceneDetail = new SceneDetailPage(page);
  await sceneDetail.gotoShotPlanAudio(movieProject);
  // Attaching a Take selects it.
  await sceneDetail.expectDialogueAudioTakeSelected(true);
  await sceneDetail.clearDialogueAudioTakeSelection();

  await page.reload();
  await sceneDetail.expectDialogueAudioTakeSelected(false);
  await sceneDetail.selectDialogueAudioTake();

  await page.reload();
  await sceneDetail.expectDialogueAudioTakeSelected(true);
});
