import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const packagesRoot = path.resolve(new URL('.', import.meta.url).pathname, '..', '..');
const sandboxSource = path.join(packagesRoot, 'sandbox', 'src');

async function sourceFiles(folder: string): Promise<string[]> {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && /\.(ts|tsx|mjs|js)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !file.includes(`${path.sep}node_modules${path.sep}`) && !file.includes(`${path.sep}dist${path.sep}`));
}

describe('cloud package boundaries', () => {
  it('starts child processes only without a shell', async () => {
    for (const file of await sourceFiles(sandboxSource)) {
      const text = await fs.readFile(file, 'utf8');
      expect(/shell:\s*true/.test(text), `${file} asks for a shell`).toBe(false);
      const childProcessImport = text.split('\n').find((line) => line.includes("from 'node:child_process'")) ?? '';
      expect(/\bexec(Sync)?\b/.test(childProcessImport), `${file} imports a shell runner`).toBe(false);
    }
  });

  it('starts programs other than the renku CLI only from the tar archive module, the folder mounts and the view tool\'s ffmpeg frames', async () => {
    const programFiles = [];
    for (const file of await sourceFiles(sandboxSource)) {
      if ((await fs.readFile(file, 'utf8')).includes("from 'node:child_process'")) programFiles.push(path.relative(sandboxSource, file));
    }
    expect(programFiles.sort()).toEqual([path.join('agent-tools', 'command-runs.ts'), path.join('agent-tools', 'view-tool.ts'), path.join('archives', 'tar-archive.ts'), path.join('project-folders', 'folder-mounts.ts')]);
  });

  it('keeps network clients to the links client; storage goes through Core\'s cloud storage client', async () => {
    const networkFiles = [];
    for (const file of await sourceFiles(sandboxSource)) {
      if (/\bfetch\s*\(/.test(await fs.readFile(file, 'utf8'))) networkFiles.push(path.relative(sandboxSource, file));
    }
    expect(networkFiles.sort()).toEqual([path.join('links', 'links-client.ts')]);
  });

  it('is imported by no other package, and the front door is imported by none', async () => {
    for (const name of await fs.readdir(packagesRoot)) {
      if (name === 'sandbox' || name === 'front-door') continue;
      const manifest = await fs.readFile(path.join(packagesRoot, name, 'package.json'), 'utf8').catch(() => '');
      expect(manifest.includes('@gorenku/studio-sandbox'), `${name} depends on the sandbox package`).toBe(false);
      expect(manifest.includes('@gorenku/studio-front-door'), `${name} depends on the front door package`).toBe(false);
    }
  });

  it('uses no Cloudflare runtime, sign-in or signing libraries inside the sandbox', async () => {
    for (const file of await sourceFiles(sandboxSource)) {
      const text = await fs.readFile(file, 'utf8');
      expect(/from '(cloudflare:[^']+|jose|aws4fetch)'/.test(text), `${file} imports a front door library`).toBe(false);
    }
  });

  it('keeps Cloudflare knowledge out of Core, Studio, CLI, Codex and Engines', async () => {
    for (const name of ['core', 'studio', 'cli', 'codex', 'engines']) {
      for (const folder of ['src', 'server']) {
        const root = path.join(packagesRoot, name, folder);
        if (!(await fs.stat(root).then(() => true, () => false))) continue;
        for (const file of await sourceFiles(root)) {
          const text = await fs.readFile(file, 'utf8');
          expect(/from '(cloudflare:[^']+|jose|aws4fetch)'/.test(text) || /renku\.internal/.test(text), `${file} knows about the cloud runtime`).toBe(false);
        }
      }
    }
  });
});
