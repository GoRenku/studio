import { describe, expect, it } from 'vitest';
import { PROJECT_DIRECTORY_ENTRY_MS, ProjectDirectory } from './project-directory.js';

describe('the front door\'s Project directory', () => {
  it('asks once per minute for a found Project, and every time for a missing one', async () => {
    let now = 0;
    const directory = new ProjectDirectory(() => now);
    const asked: string[] = [];
    const resolve = (answer: string | null) => async () => {
      asked.push(String(answer));
      return answer;
    };
    const nave = { accountId: 'acct-a', projectName: 'nave' };

    expect(await directory.projectId(nave, resolve('p1'))).toBe('p1');
    expect(await directory.projectId(nave, resolve('p2'))).toBe('p1');
    now += PROJECT_DIRECTORY_ENTRY_MS;
    expect(await directory.projectId(nave, resolve('p2'))).toBe('p2');
    expect(await directory.projectId({ accountId: 'acct-a', projectName: 'apse' }, resolve(null))).toBeNull();
    expect(await directory.projectId({ accountId: 'acct-a', projectName: 'apse' }, resolve(null))).toBeNull();
    expect(asked).toEqual(['p1', 'p2', 'null', 'null']);
  });

  it('keeps accounts apart and forgets an entry on request', async () => {
    const directory = new ProjectDirectory(() => 0);
    await directory.projectId({ accountId: 'acct-a', projectName: 'nave' }, async () => 'p1');
    expect(await directory.projectId({ accountId: 'acct-b', projectName: 'nave' }, async () => 'q1')).toBe('q1');
    directory.forget({ accountId: 'acct-a', projectName: 'nave' });
    expect(await directory.projectId({ accountId: 'acct-a', projectName: 'nave' }, async () => 'p9')).toBe('p9');
  });
});
