import type { ProjectSummary } from '@gorenku/studio-core/server';
import { describe, expect, it } from 'vitest';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { ProjectRegistry } from './project-registry.js';

function openRegistry() {
  const deleted: string[] = [];
  const registry = new ProjectRegistry({ storage: sqliteDurableStorage(), accountId: 'acct-a', deleteProjectObject: async (projectId) => void deleted.push(projectId) });
  return { registry, deleted };
}

function summary(projectName: string, title: string): ProjectSummary {
  return {
    projectName, title, logline: 'A cathedral in a storm.', folderPath: `renku-cloud://acct-a/${projectName}`,
    coverImage: null, counts: { languages: 1, castMembers: 2, locations: 0, props: 0, acts: 0, sequences: 0, scenes: 0 }, validationError: null,
  };
}

describe('the Project registry of an AccountObject', () => {
  it('gives each new Project its own object id, under a name Core accepts and the account does not use yet', () => {
    const { registry } = openRegistry();
    const { projectId } = registry.allocate('the-nave');
    expect(registry.resolve('the-nave')).toEqual({ projectId });
    expect(registry.allocate('the-apse').projectId).not.toBe(projectId);
    expect(() => registry.allocate('the-nave')).toThrow(expect.objectContaining({ code: 'PROJECT_DATA024' }));
    expect(() => registry.allocate('The Nave')).toThrow(expect.objectContaining({ code: 'PROJECT_DATA025' }));
    expect(registry.resolve('the-crypt')).toBeNull();
  });

  it('lists each Project with the summary its object sent last, and a name until it sends one', async () => {
    const { registry } = openRegistry();
    const nave = registry.allocate('the-nave');
    registry.allocate('the-apse');
    registry.recordSummary(nave.projectId, summary('the-nave', 'The Nave'));
    // A summary from an object the registry no longer names is ignored.
    registry.recordSummary('another-object', summary('the-nave', 'Stale'));

    expect(await registry.listProjects()).toEqual({
      storageRoot: 'renku-cloud://acct-a',
      projects: [
        { projectName: 'the-apse', title: 'the-apse', folderPath: 'renku-cloud://acct-a/the-apse', coverImage: null, counts: null, validationError: null },
        summary('the-nave', 'The Nave'),
      ],
    });
  });

  it('deletes a Project\'s object storage, then forgets it', async () => {
    const { registry, deleted } = openRegistry();
    const { projectId } = registry.allocate('the-nave');

    await expect(registry.deleteProject('the-nave')).resolves.toEqual({ projectFolder: 'renku-cloud://acct-a/the-nave' });
    expect(deleted).toEqual([projectId]);
    expect(registry.resolve('the-nave')).toBeNull();
    await expect(registry.deleteProject('the-nave')).rejects.toMatchObject({ code: 'PROJECT_DATA020' });
  });

  it('forgets a Project whose creation did not finish only by its own object id', () => {
    const { registry } = openRegistry();
    const { projectId } = registry.allocate('the-nave');
    registry.release('the-nave', 'another-object');
    expect(registry.resolve('the-nave')).toEqual({ projectId });
    registry.release('the-nave', projectId);
    expect(registry.resolve('the-nave')).toBeNull();
  });
});
