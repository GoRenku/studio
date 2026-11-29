import type { ProjectSummary, SampleFilmPlacement } from '@gorenku/studio-core/server';
import type { AccountObject } from '../account-object/account-object.js';
import type { NewProjectRestore } from '../account-object/project-restores.js';
import type { AccountStateRpc } from '../account-state/account-state-client.js';
import type { AccountProjectLibrary } from '../database/account-project-library.js';
import { accountObjectOf } from '../objects/object-stubs.js';
import { unwrapRpc } from '../rpc/rpc-result.js';

/** What a ProjectObject asks of its account's AccountObject. */
export interface AccountObjectClient {
  accountState: AccountStateRpc;
  library: AccountProjectLibrary;
  sampleFilm: SampleFilmPlacement;
  recordProjectSummary(projectId: string, summary: ProjectSummary): Promise<void>;
  /** Keeps a rewind's undo bookmark, before the ProjectObject restarts rewound. */
  recordProjectRestore(restore: NewProjectRestore): Promise<void>;
  recordRestoreUndone(restoreId: string): Promise<void>;
  /** Frees the name of a Project whose transfer from a computer was abandoned in this object. */
  releaseIncomingTransfer(projectName: string, projectId: string): Promise<void>;
}

/** The AccountObject's RPC methods, each answer unwrapped so a structured error is thrown here again. */
export function createAccountObjectClient(env: Pick<Env, 'ACCOUNT_OBJECT'>, accountId: string): AccountObjectClient {
  const account = accountObjectOf(env, accountId);
  return {
    accountState: {
      readDocument: async (name) => await unwrapRpc(account.readDocument(name)),
      writeDocument: async (name, text) => await unwrapRpc(account.writeDocument(name, text)),
      removeDocument: async (name) => await unwrapRpc(account.removeDocument(name)),
      replaceDocumentIfUnchanged: async (name, expected, text) => await unwrapRpc(account.replaceDocumentIfUnchanged(name, expected, text)),
      appendStudioEvent: async (event) => await unwrapRpc(account.appendStudioEvent(event)),
      // The stub's type of this answer is too deep for TypeScript; RPC copies it unchanged.
      readStudioEvents: async (input) => await unwrapRpc((account as unknown as Pick<AccountObject, 'readStudioEvents'>).readStudioEvents(input)),
      compactStudioEvents: async () => await unwrapRpc(account.compactStudioEvents()),
      summarizeStudioEvents: async () => await unwrapRpc(account.summarizeStudioEvents()),
      listStudioBrowserSessions: async () => await unwrapRpc(account.listStudioBrowserSessions()),
    },
    library: {
      listProjects: async () => await unwrapRpc(account.listLibrary()),
      deleteProject: async (projectName) => await unwrapRpc(account.removeProject(projectName)),
    },
    sampleFilm: { place: async () => await unwrapRpc(account.placeSampleFilm()) },
    recordProjectSummary: async (projectId, summary) => await unwrapRpc(account.recordProjectSummary(projectId, summary)),
    recordProjectRestore: async (restore) => await unwrapRpc(account.recordProjectRestore(restore)),
    recordRestoreUndone: async (restoreId) => await unwrapRpc(account.recordRestoreUndone(restoreId)),
    releaseIncomingTransfer: async (projectName, projectId) => await unwrapRpc(account.releaseIncomingTransfer(projectName, projectId)),
  };
}
