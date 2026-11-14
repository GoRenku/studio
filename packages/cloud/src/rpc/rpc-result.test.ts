import { createDiagnosticError, StructuredError } from '@gorenku/studio-diagnostics';
import { ProjectDataError } from '@gorenku/studio-core/server';
import { describe, expect, it } from 'vitest';
import { answerRpc, unwrapRpc } from './rpc-result.js';

/** What a Durable Object RPC call does to a result: copies it. */
function acrossRpc<T>(result: Promise<T>): Promise<T> {
  return result.then((value) => structuredClone(value));
}

describe('the RPC result envelope', () => {
  it('carries a value across', async () => {
    await expect(unwrapRpc(acrossRpc(answerRpc(() => ({ projectId: 'p1' }))))).resolves.toEqual({ projectId: 'p1' });
  });

  it('brings a structured error across with its code, issues and suggestion', async () => {
    const thrown = new ProjectDataError('PROJECT_DATA025', 'Project name must be kebab-case.', {
      issues: [createDiagnosticError('PROJECT_DATA025', 'Folder name is not kebab-case.', { path: ['projectName'] }, 'Use the-glass-harbor.')],
      suggestion: 'Use a Project name such as the-glass-harbor.',
    });
    const failure = await unwrapRpc(acrossRpc(answerRpc(async () => { throw thrown; }))).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(StructuredError);
    expect(failure).toMatchObject({ code: 'PROJECT_DATA025', message: 'Project name must be kebab-case.', suggestion: 'Use a Project name such as the-glass-harbor.' });
    expect((failure as StructuredError).issues).toEqual(thrown.issues);
  });

  it('lets any other error through as a defect', async () => {
    await expect(answerRpc(() => { throw new TypeError('broken'); })).rejects.toThrow('broken');
  });
});
