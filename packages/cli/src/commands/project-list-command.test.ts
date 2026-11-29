import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createProjectDataService, initRenkuConfig } from '@gorenku/studio-core/server';
import { runRenkuCommand } from '../cli.js';

let root: string;
let homeDir: string;
let storageRoot: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-project-list-'));
  homeDir = path.join(root, 'home');
  storageRoot = path.join(root, 'movies');
  await initRenkuConfig(storageRoot, { homeDir });
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function renku(args: string[]): Promise<{ exitCode: number; stdout: string[] }> {
  const stdout: string[] = [];
  const exitCode = await runRenkuCommand(args, {
    homeDir,
    io: { stdout: { log: (line) => stdout.push(line) }, stderr: { error: () => undefined } },
  });
  return { exitCode, stdout };
}

it('lists the Project Library as Core lists it, sorted by title, without opening a Project', async () => {
  const projectData = createProjectDataService();
  await projectData.createMovieProject({ homeDir, projectName: 'sintel', title: 'Sintel' });
  await projectData.createMovieProject({ homeDir, projectName: 'urban-basilica', title: 'Urban Basilica' });
  await renku(['project', 'close', '--json']);

  const listed = await renku(['project', 'list', '--json']);
  expect(listed.exitCode).toBe(0);
  const library = JSON.parse(listed.stdout.join('\n')) as { storageRoot: string; projects: { projectName: string; title: string }[] };
  expect(library).toEqual(await projectData.listLibrary({ homeDir }));
  expect(library.projects.map((project) => project.title)).toEqual(['Sintel', 'Urban Basilica']);
  expect(JSON.parse((await renku(['project', 'current', '--json'])).stdout.join('\n'))).toEqual({ project: null });

  expect(await renku(['project', 'list'])).toEqual({ exitCode: 0, stdout: ['Sintel (sintel)', 'Urban Basilica (urban-basilica)'] });
});

it('says so when the Project Library is empty', async () => {
  expect(await renku(['project', 'list'])).toEqual({ exitCode: 0, stdout: [`No projects in ${storageRoot}.`] });
});
