import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ProjectSummary } from '../../client/index.js';
import {
  createProjectDataService,
} from '../index.js';
import { currentCoreHost, runWithCoreHost, type CoreHost } from '../core-host/core-host.js';
import {
  createCommandBuiltSampleMovieProject,
  writeConfig,
} from '../testing/project-data-fixtures.js';
import { listLibrary } from './project-library.js';

describe('project library resource', () => {
  let homeDir: string;
  let storageRoot: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-project-library-resource-test-'));
    storageRoot = path.join(homeDir, 'projects');
    await writeConfig(homeDir, storageRoot);
  });

  it('lists only SQLite-backed projects from storageRoot', async () => {
    const projectData = createProjectDataService();
    const created = await createCommandBuiltSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    await fs.mkdir(path.join(storageRoot, 'notes-only'), { recursive: true });

    const library = await projectData.listLibrary({ homeDir });

    expect(library.storageRoot).toBe(storageRoot);
    expect(library.projects).toHaveLength(1);
    expect(library.projects[0]).toMatchObject({
      projectName: 'constantinople',
      title: 'Preparation of the Siege',
    });
  });

  it('has the local host read each Project\'s summary while it lists the library', async () => {
    const projectData = createProjectDataService();
    const created = await createCommandBuiltSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }

    const library = await currentCoreHost().projects.listProjects({ homeDir });

    expect(library).toEqual({
      storageRoot,
      projects: [expect.objectContaining({
        projectName: 'constantinople',
        title: 'Preparation of the Siege',
        folderPath: path.join(storageRoot, 'constantinople'),
        validationError: null,
      })],
    });
  });

  it('answers the host\'s summaries sorted by title', async () => {
    const summary = (projectName: string, title: string): ProjectSummary => ({
      projectName, title, folderPath: `library://${projectName}`, coverImage: null, counts: null, validationError: null,
    });
    const host: CoreHost = {
      ...currentCoreHost(),
      projects: {
        ...currentCoreHost().projects,
        listProjects: async () => ({ storageRoot: 'library://', projects: [summary('nave', 'Nave'), summary('apse', 'Apse')] }),
      },
    };

    const library = await runWithCoreHost(host, () => listLibrary({ homeDir }));

    expect(library).toEqual({ storageRoot: 'library://', projects: [summary('apse', 'Apse'), summary('nave', 'Nave')] });
  });

  it('keeps listing the project library when one project database cannot be opened', async () => {
    const projectData = createProjectDataService();
    const created = await createCommandBuiltSampleMovieProject({ projectData, homeDir });
    if (!created) {
      return;
    }
    const brokenProjectFolder = path.join(storageRoot, 'broken-project');
    await fs.mkdir(path.join(brokenProjectFolder, '.renku'), { recursive: true });
    await fs.writeFile(
      path.join(brokenProjectFolder, '.renku', 'project.sqlite'),
      'not a sqlite database',
      'utf8'
    );

    const library = await projectData.listLibrary({ homeDir });

    expect(library.projects).toHaveLength(2);
    expect(library.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          projectName: 'constantinople',
          validationError: null,
        }),
        expect.objectContaining({
          projectName: 'broken-project',
          title: 'broken-project',
          counts: null,
          validationError: expect.objectContaining({
            code: 'PROJECT_DATA044',
          }),
        }),
      ])
    );
  });
});
