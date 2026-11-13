import fs from 'node:fs/promises';
import path from 'node:path';
import { createProjectDataService, importPersonalMediaModel, listMediaModels, readMediaModel } from '@gorenku/studio-core/server';
import { showStudioE2eGenerationPreviews } from '../../fixtures/studio-e2e-generation-preview';
import { FICTIONAL_PROVIDER_CATALOG } from '../../../server/testing/fictional-provider-catalog';
import { test, expect } from '../../fixtures/studio-e2e-test';

test('shows an unguided personal route in desktop generation Preview', async ({
  page, minimalMovieProject, studioE2eRuntime,
}) => {
  const homeDir = studioE2eRuntime.isolatedHomeDirectory;
  const provider = 'acme';
  const apiId = 'fixture/personal-image';
  const library = await listMediaModels({ homeDir });
  await importPersonalMediaModel({ homeDir, expectedRevision: library.revision,
    providerIds: [provider], route: { provider, apiId, name: 'Personal image model' } });
  const model = await readMediaModel({ homeDir, provider, apiId });
  await expect(fs.stat(model.personalGuidePath)).rejects.toMatchObject({ code: 'ENOENT' });
  const documentPath = 'tmp/operations/media-generation/personal-model.json';
  const absolutePath = path.join(minimalMovieProject.projectPath, documentPath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, JSON.stringify({
    provider, model: apiId, mediaKind: 'image', prompt: 'An empty stone courtyard.',
    request: { prompt: 'An empty stone courtyard.', size: 'landscape' },
  }));
  const preview = await createProjectDataService().readMediaGenerationPreview({
    homeDir, projectName: minimalMovieProject.projectName, documentPath, providerCatalog: FICTIONAL_PROVIDER_CATALOG,
  });
  expect(preview.diagnostics).toEqual([]);
  await page.goto(`/projects/${encodeURIComponent(minimalMovieProject.projectName)}`);
  await expect(page.getByRole('main')).toBeVisible();
  await showStudioE2eGenerationPreviews({ page, runtime: studioE2eRuntime,
    projectName: minimalMovieProject.projectName, previews: [preview], requestEventId: 'personal-model-e2e' });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Media generation prompt' }))
    .toContainText('An empty stone courtyard.');
  await dialog.getByRole('tab', { name: 'Configuration' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Model', exact: true })).toHaveValue(apiId);
  await expect(dialog.getByRole('textbox', { name: 'Size', exact: true })).toHaveValue('landscape');
});
