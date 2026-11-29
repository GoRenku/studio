import { describe, expect, it } from 'vitest';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { readProjectIdentity, recordProjectIdentity } from './project-identity.js';

const identity = { accountId: 'acct-a', projectId: 'project-1', projectName: 'nave' };

describe('the identity of a ProjectObject', () => {
  it('is absent until recorded, then read back', () => {
    const storage = sqliteDurableStorage();
    expect(readProjectIdentity(storage)).toBeNull();
    recordProjectIdentity(storage, identity);
    recordProjectIdentity(storage, { ...identity });
    expect(readProjectIdentity(storage)).toEqual(identity);
  });

  it('refuses a second, different identity', () => {
    const storage = sqliteDurableStorage();
    recordProjectIdentity(storage, identity);
    expect(() => recordProjectIdentity(storage, { ...identity, projectName: 'apse' })).toThrow(expect.objectContaining({ code: 'CLOUD_PROJECT_IDENTITY_CONFLICT' }));
    expect(readProjectIdentity(storage)).toEqual(identity);
  });
});
