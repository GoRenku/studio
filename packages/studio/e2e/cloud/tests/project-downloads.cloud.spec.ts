import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, type Download, type Page } from '@playwright/test';
import { readMissingCloudE2eRequirement } from '../fixtures/cloud-e2e-environment';
import { test } from '../fixtures/cloud-e2e-test';
import { finalDraftScreenplay, GARDEN_SCENE, ROOM_SCENE } from '../fixtures/cloud-fixture-files';
import { addHarborLocation, importScreenplay, importStill } from '../fixtures/cloud-projects';
import { openExternalScreenplayDialog, openStudio } from '../fixtures/cloud-studio-pages';

const missingRequirement = readMissingCloudE2eRequirement();
test.skip(missingRequirement !== null, missingRequirement ?? '');

/** The Worker streams an archive from the file index and R2; a large one takes a while. */
const ARCHIVE_TIMEOUT_MS = 5 * 60_000;

interface SupportingFile {
  assetFile: { id: string; title: string | null; projectRelativePath: string };
}

test('C7: the project downloads page hands over the whole project and one folder as archives whose listings match', async ({ page, connectAgent, cloudProjects }, testInfo) => {
  const agent = await connectAgent();
  const project = await cloudProjects.create(agent, 'C7');
  const harborId = await addHarborLocation(agent);
  const sheet = await importStill(agent, { fileName: 'harbor-sheet.png', purpose: 'location.sheet', target: `location:${harborId}`, title: 'Harbor sheet' });
  const folder = path.posix.dirname(sheet.projectRelativePath);
  const { folders } = await agent.call<{ folders: { folder: string; files: { path: string }[] }[] }>('renku_download', { folders: [folder] });
  const folderFiles = folders[0]!.files.map((file) => path.posix.relative(folder, file.path)).sort();

  await page.goto('/cloud/downloads');
  const actions = page.getByRole('heading', { name: project.projectName, exact: true }).locator('xpath=following-sibling::div[1]');
  const wholeProject = await downloadArchive(page, () => actions.getByRole('button', { name: 'Download project' }).click(), testInfo.outputPath('project.tar'));
  expect(wholeProject).toEqual(expect.arrayContaining([sheet.projectRelativePath]));
  // The database stays in the Project's object; renku cloud download brings it to a computer.
  expect(wholeProject.filter((member) => member.startsWith('tmp/') || member.startsWith('.renku/'))).toEqual([]);

  await page.goto('/cloud/downloads');
  const folderForm = page.getByRole('form', { name: `Folders of ${project.projectName}` });
  const choice = (path: string) => folderForm.locator(`input[type="radio"][value="${path}"]`);
  // The top-level folders show first; the sheet's folder is chosen inside the folders that hold it.
  await expect(choice(folder)).toBeHidden();
  for (const ancestor of ancestorsOf(folder)) {
    await folderForm.locator('summary').filter({ has: page.locator(`input[type="radio"][value="${ancestor}"]`) }).click();
  }
  await choice(folder).check();
  const folderArchive = await downloadArchive(page, () => folderForm.getByRole('button', { name: 'Download folder' }).click(), testInfo.outputPath('folder.tar'));
  expect(folderArchive).toEqual(folderFiles);
  expect(wholeProject).toEqual(expect.arrayContaining(folderArchive.map((member) => `${folder}/${member}`)));
});

test('J2: Studio in the cloud downloads a supporting file and the FDX export where it would open their folders', async ({ page, connectAgent, cloudProjects }) => {
  const agent = await connectAgent();
  const project = await cloudProjects.create(agent, 'J2');
  await importScreenplay(agent, [ROOM_SCENE]);

  await openStudio(page, `/projects/${encodeURIComponent(project.projectName)}`);
  const supporting = await readSupportingFiles(page, project.projectName);
  const file = supporting.find((candidate) => candidate.assetFile.title)?.assetFile;
  expect(file, 'The imported screenplay leaves a supporting file').toBeTruthy();
  await page.getByRole('tab', { name: 'Supporting Files' }).click();
  await page.getByRole('button', { name: `File information: ${file!.title}` }).click();
  const information = page.getByRole('dialog', { name: 'File information' });
  await expect(information.getByRole('button', { name: 'Open In Folder' })).toHaveCount(0);
  const supportingDownload = await downloadedBytes(page, () => information.getByRole('button', { name: 'Download' }).click());
  expect(supportingDownload).toEqual(await agent.downloadFile(file!.projectRelativePath));
  await page.keyboard.press('Escape');

  // An updated export waiting for review, as the agent leaves one with screenplay fdx update.
  const exported = finalDraftScreenplay([ROOM_SCENE, GARDEN_SCENE]);
  await agent.renkuJson(['screenplay', 'fdx', 'update', '--source', 'tmp/uploads/export.fdx'], { 'tmp/uploads/export.fdx': exported });
  await openStudio(page, `/projects/${encodeURIComponent(project.projectName)}/screenplay`);
  const external = await openExternalScreenplayDialog(page);
  await expect(external.getByRole('button', { name: 'Open containing folder' })).toHaveCount(0);
  await expect(external.getByRole('button', { name: 'Copy path' })).toHaveCount(0);
  const fdx = await downloadedBytes(page, () => external.getByRole('button', { name: 'Download FDX' }).click());
  expect(fdx.toString('utf8')).toBe(exported);
});

/** The folders that hold a Project folder, from the top: `locations` and `locations/harbor` for `locations/harbor/sheets`. */
function ancestorsOf(folder: string): string[] {
  const parts = folder.split('/');
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'));
}

/** Studio's supporting files for a project, read through the person's tab. */
async function readSupportingFiles(page: Page, projectName: string): Promise<SupportingFile[]> {
  return await page.evaluate(async (name) => {
    const response = await fetch(`/studio-api/projects/${encodeURIComponent(name)}/supporting-files`, { cache: 'no-store' });
    return ((await response.json()) as { items: SupportingFile[] }).items;
  }, projectName);
}

async function waitForDownload(page: Page, start: () => Promise<void>): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: ARCHIVE_TIMEOUT_MS }), start()]);
  return download;
}

async function downloadedBytes(page: Page, start: () => Promise<void>): Promise<Buffer> {
  const download = await waitForDownload(page, start);
  return await fs.readFile(await download.path());
}

/** Saves the downloaded archive and lists its files, as `tar -tf` shows them on the person's computer. */
async function downloadArchive(page: Page, start: () => Promise<void>, archivePath: string): Promise<string[]> {
  const download = await waitForDownload(page, start);
  await download.saveAs(archivePath);
  return execFileSync('tar', ['-tf', archivePath], { encoding: 'utf8' })
    .split('\n')
    .map((member) => member.replace(/^\.\//, ''))
    .filter((member) => member.length > 0 && !member.endsWith('/'))
    .sort();
}
