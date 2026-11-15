import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openTestCloud } from '../testing/test-cloud.js';

/** The archive's members as `tar -tf` lists them on the person's computer, and the text of one. */
async function readArchive(bytes: Uint8Array, member?: string): Promise<{ members: string[]; text: string | null }> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-cloud-downloads-'));
  try {
    const archive = path.join(folder, 'download.tar');
    await fs.writeFile(archive, bytes);
    const members = execFileSync('tar', ['-tf', archive], { encoding: 'utf8' }).split('\n').filter((line) => line.length > 0 && !line.endsWith('/')).sort();
    const text = member ? execFileSync('tar', ['-xOf', archive, member], { encoding: 'utf8' }) : null;
    return { members, text };
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
}

describe('the project downloads page', () => {
  it('C7: hands over the whole Project and one of its folders as archives whose listings match, without tmp/', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect();
    await agent.call('renku_command', { commands: [{ args: ['create', 'harbor', '--title', 'The Harbor', '--json'] }, { args: ['project', 'open', 'harbor', '--json'] }] });
    const browser = await cloud.browser();
    const notes = '# Harbor notes\n\nThe lighthouse keeper never sleeps.\n';
    const uploaded = await browser.fetch('/studio-api/projects/harbor/supporting-files?fileName=harbor-notes.md', { method: 'POST', body: notes });
    const material = ((await uploaded.json()) as { material: { projectRelativePath: string } }).material;
    await agent.call('renku_command', { commands: [{ args: ['about', '--json'], files: { 'tmp/notes/draft.md': 'work in progress' } }] });
    const folder = path.posix.dirname(material.projectRelativePath);

    const page = await (await browser.fetch('/cloud/downloads')).text();
    expect(page).toContain('<h2>harbor</h2>');
    expect(page).toContain('<p>The Harbor</p>');
    expect(page).toContain(`<input type="radio" name="folder" value="${folder}"`);
    expect(page).not.toContain('value="tmp');

    const whole = await browser.postForm('/cloud/downloads/archive', { project: 'harbor' });
    expect(whole.status).toBe(200);
    expect(whole.headers.get('Content-Disposition')).toBe('attachment; filename="harbor.tar"');
    const wholeBytes = new Uint8Array(await whole.arrayBuffer());
    expect(Number(whole.headers.get('Content-Length'))).toBe(wholeBytes.length);
    const project = await readArchive(wholeBytes, material.projectRelativePath);
    expect(project.members).toContain(material.projectRelativePath);
    expect(project.members.filter((member) => member.startsWith('tmp/'))).toEqual([]);
    expect(project.text).toBe(notes);

    const part = await browser.postForm('/cloud/downloads/archive', { project: 'harbor', folder });
    const folderArchive = await readArchive(new Uint8Array(await part.arrayBuffer()));
    expect(folderArchive.members).toEqual([path.posix.basename(material.projectRelativePath)]);
    expect(project.members).toEqual(expect.arrayContaining(folderArchive.members.map((member) => `${folder}/${member}`)));
  });

  it('lists a Project\'s top-level folders first, each folder that holds folders opening to show them', async () => {
    const cloud = await openTestCloud();
    const agent = await cloud.connect();
    const operations = 'tmp/operations/location-operations.json';
    await agent.call('renku_command', { commands: [
      { args: ['create', 'harbor', '--title', 'The Harbor', '--json'] },
      { args: ['project', 'open', 'harbor', '--json'] },
      { args: ['location', 'apply', '--file', operations, '--json'], files: { [operations]: JSON.stringify({
        kind: 'locationOperations',
        operations: [{ operation: 'location.add', location: { key: 'pier', handle: 'pier', name: 'Pier', description: { overview: 'A wooden pier.' } } }],
      }) } },
    ] });
    const [location] = JSON.parse((await agent.call('renku_command', { commands: [{ args: ['location', 'list', '--json'] }] }) as { results: { stdout: string }[] }).results[0]!.stdout) as { id: string }[];
    const [upload] = (await agent.call('renku_upload', { uploads: [{ fileName: 'pier.png', size: 4 }] }) as { uploads: { path: string; uploadUrl: string }[] }).uploads;
    expect((await cloud.fetch(upload!.uploadUrl, { method: 'PUT', body: 'pier', headers: { 'Content-Length': '4' } })).status).toBe(201);
    const imported = await agent.call('renku_command', { commands: [
      { args: ['media', 'import', '--purpose', 'location.sheet', '--target', `location:${location!.id}`, '--source', upload!.path, '--title', 'Pier sheet', '--json'] },
    ] }) as { results: { outcome: string; stdout: string; stderr?: string }[] };
    expect(imported.results[0]!.outcome, imported.results[0]!.stderr).toBe('succeeded');
    const sheetFolder = path.posix.dirname((JSON.parse(imported.results[0]!.stdout) as { assetFile: { projectRelativePath: string } }).assetFile.projectRelativePath);
    const [top, ...nested] = sheetFolder.split('/');
    expect(nested.length).toBeGreaterThan(0);

    const page = await (await (await cloud.browser()).fetch('/cloud/downloads')).text();
    const choice = (folder: string) => `<input type="radio" name="folder" value="${folder}" aria-label="${folder}" required>`;
    const folders = page.slice(page.indexOf('aria-label="Folders of harbor">'));
    // The top level lists the top folder and opens it to its subfolders, down to the sheet's folder.
    expect(folders).toContain(`<ul class="folders"><li><details><summary>${choice(top!)} ${top}</summary><ul class="folders">`);
    expect(folders).toContain(`<li><label>${choice(sheetFolder)} ${nested.at(-1)}</label></li>`);
    expect(folders.indexOf(choice(top!))).toBeLessThan(folders.indexOf(choice(sheetFolder)));

    const part = await (await cloud.browser()).postForm('/cloud/downloads/archive', { project: 'harbor', folder: sheetFolder });
    expect((await readArchive(new Uint8Array(await part.arrayBuffer()))).members).toHaveLength(1);
  });

  it('refuses an archive asked for from another page, and names a Project the account does not have', async () => {
    const cloud = await openTestCloud();
    const browser = await cloud.browser();
    const foreign = await browser.fetch('/cloud/downloads/archive', { method: 'POST', body: new URLSearchParams({ project: 'harbor' }), headers: { Origin: 'https://elsewhere.example' } });
    expect(foreign.status).toBe(403);
    const missing = await browser.postForm('/cloud/downloads/archive', { project: 'harbor' });
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain('Project does not exist: harbor');
  });
});
