import { createProjectDataService, currentCoreHost, runWithCoreHost, type ProjectSummary } from '@gorenku/studio-core/server';
import { describe, expect, it } from 'vitest';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import type { AccountProjectLibrary } from '../database/account-project-library.js';
import { DurableProjectDatabaseHost } from '../database/durable-project-database-host.js';
import { BundledProductFileSource } from '../product-files/bundled-product-file-source.js';
import { readGeneratedProjectDatabase } from '../testing/generated-project-database.js';
import { MemoryBucket } from '../testing/memory-bucket.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { createAccountObjectCoreHost, createProjectObjectCoreHost } from './cloud-core-hosts.js';

function summary(projectName: string, title: string): ProjectSummary {
  return { projectName, title, folderPath: `/renku-cloud/acct-a/${projectName}`, coverImage: null, counts: null, validationError: null };
}

const productFiles = new BundledProductFileSource({ visualLanguageCatalog: {}, skills: {} });

const library: AccountProjectLibrary = {
  listProjects: async () => ({ storageRoot: '/renku-cloud/acct-a', projects: [summary('nave', 'Nave'), summary('apse', 'Apse')] }),
  deleteProject: async (projectName) => ({ projectFolder: `/renku-cloud/acct-a/${projectName}` }),
};

describe('the CoreHosts of the cloud objects', () => {
  it('runs Core in a ProjectObject with its Project, the account library and the account state', async () => {
    const { migrations, template } = await readGeneratedProjectDatabase();
    const projects = new DurableProjectDatabaseHost({
      storage: sqliteDurableStorage(),
      bucket: new MemoryBucket() as unknown as R2Bucket,
      accountId: 'acct-a',
      projectId: 'project_nave',
      projectName: 'nave',
      projectTemplate: template,
      migrations,
      library,
    });
    const accountState = new AccountObjectStateStore({ storage: sqliteDurableStorage(), accountId: 'acct-a' });
    const host = createProjectObjectCoreHost({ projects, accountState, productFiles });

    const listed = await runWithCoreHost(host, async () => {
      expect(currentCoreHost().account({ homeDir: '/home/someone' })).toBe(accountState);
      expect(currentCoreHost().productFiles).toBe(productFiles);
      return await createProjectDataService().listLibrary();
    });
    expect(listed.projects.map((project) => project.projectName)).toEqual(['apse', 'nave']);
  });

  it('runs Core in an AccountObject with the account library, and no Project database', async () => {
    const accountState = new AccountObjectStateStore({ storage: sqliteDurableStorage(), accountId: 'acct-a' });
    const host = createAccountObjectCoreHost({ library, accountState, productFiles });

    expect(host.account({})).toBe(accountState);
    expect(host.productFiles).toBe(productFiles);
    await expect(host.projects.listProjects({})).resolves.toMatchObject({ storageRoot: '/renku-cloud/acct-a' });
    await expect(host.projects.deleteProject({ projectName: 'nave' })).resolves.toEqual({ projectFolder: '/renku-cloud/acct-a/nave' });
    await expect(host.projects.openProject({ projectName: 'nave', lifetime: 'operation' })).rejects.toMatchObject({ code: 'CLOUD_PROJECT_DATABASE_IN_PROJECT_OBJECT' });
    await expect(host.projects.createProject({ projectName: 'nave' })).rejects.toMatchObject({ code: 'CLOUD_PROJECT_DATABASE_IN_PROJECT_OBJECT' });
    await expect(host.projects.migrateProject({ projectName: 'nave' })).rejects.toMatchObject({ code: 'CLOUD_PROJECT_DATABASE_IN_PROJECT_OBJECT' });
  });
});
