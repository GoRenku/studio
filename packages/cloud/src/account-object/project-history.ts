import { StructuredError } from '@gorenku/studio-diagnostics';
import { projectNotInLibrary } from '../database/database-host-errors.js';
import { projectObjectOf } from '../objects/object-stubs.js';
import { RESTORE_WINDOW_MS } from '../project-object/project-restore.js';
import { unwrapRpc, type RpcResult } from '../rpc/rpc-result.js';
import type { AccountRuntime } from './account-runtime.js';
import type { ProjectRestoreRecord } from './project-restores.js';

/** A Project as the history page shows it: what it can be rewound to, and its last rewind. */
export interface ProjectHistory {
  projectName: string;
  title: string;
  /** The earliest time it can be rewound to: its creation, or thirty days ago. */
  earliestMs: number;
  lastRewind: { restoredToMs: number; restoredAtMs: number; undoneAtMs: number | null; finished: boolean } | null;
}

function restoreTimeOutOfRange(message: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_HISTORY_TIME_OUT_OF_RANGE',
    message,
    suggestion: 'Choose a time in the last 30 days, after the Project was created.',
  });
}

function restoreNotRecorded(projectName: string, cause: unknown): StructuredError {
  return new StructuredError({
    code: 'CLOUD_HISTORY_REWIND_FAILED',
    message: `${projectName} was not rewound: ${cause instanceof Error ? cause.message : String(cause)}`,
    suggestion: 'The Project is unchanged. Try again in a moment.',
  });
}

function nothingToUndo(projectName: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_HISTORY_NOTHING_TO_UNDO',
    message: `${projectName} has no rewind to undo.`,
    suggestion: 'Only the last rewind of a Project can be undone, once.',
  });
}

/**
 * Runs a restore call that resets the Project's object. The object records
 * the restore in this AccountObject before it resets, so a call that ends
 * without an answer (the reset) has worked when `recorded()` says so; a
 * structured answer is a refusal, and nothing changed.
 */
async function restoreThroughReset(projectName: string, call: () => Promise<RpcResult<void>>, recorded: () => boolean): Promise<void> {
  let answer: RpcResult<void>;
  try {
    answer = await call();
  } catch (error) {
    if (recorded()) return;
    throw restoreNotRecorded(projectName, error);
  }
  if (!answer.ok) throw new StructuredError(answer.error);
  if (!recorded()) throw restoreNotRecorded(projectName, 'the Project did not record it.');
}

/** Restore step 3 for one rewind, or its undo, in the restored object. */
async function finishRestore(runtime: AccountRuntime, env: Env, restore: ProjectRestoreRecord): Promise<void> {
  await unwrapRpc(projectObjectOf(env, { accountId: runtime.accountId, projectId: restore.projectId }).finishRestore());
  runtime.restores.markFinished(restore.restoreId);
}

/**
 * Rewinds a Project's database and file index to a time in the last thirty
 * days, after the Project was created; account settings, Studio events and
 * other Projects stay as they are. Answers once the restored Project has
 * finished its restore.
 */
export async function rewindProject(runtime: AccountRuntime, env: Env, projectName: string, timeMs: number, now = Date.now()): Promise<void> {
  const registered = runtime.registry.registration(projectName);
  if (!registered) throw projectNotInLibrary(projectName);
  if (!Number.isSafeInteger(timeMs)) throw restoreTimeOutOfRange(`Choose the time to rewind ${projectName} to.`);
  if (timeMs >= now) throw restoreTimeOutOfRange(`${projectName} can only be rewound to a time before now.`);
  if (timeMs < now - RESTORE_WINDOW_MS) throw restoreTimeOutOfRange(`${projectName} can be rewound at most 30 days.`);
  if (timeMs < registered.createdMs) throw restoreTimeOutOfRange(`${projectName} did not exist yet at that time.`);
  const restoreId = crypto.randomUUID();
  const project = projectObjectOf(env, { accountId: runtime.accountId, projectId: registered.projectId });
  await restoreThroughReset(projectName, () => project.restoreTo(restoreId, timeMs), () => runtime.restores.find(restoreId) !== null);
  await finishRestore(runtime, env, runtime.restores.find(restoreId)!);
}

/** Undoes the Project's last rewind, once: its storage goes back to how it was just before the rewind. */
export async function undoLastRewind(runtime: AccountRuntime, env: Env, projectName: string): Promise<void> {
  const registered = runtime.registry.registration(projectName);
  if (!registered) throw projectNotInLibrary(projectName);
  const last = runtime.restores.latest(registered.projectId);
  if (!last || last.undoneAtMs !== null) throw nothingToUndo(projectName);
  const project = projectObjectOf(env, { accountId: runtime.accountId, projectId: registered.projectId });
  await restoreThroughReset(projectName, () => project.undoRestore(last.restoreId, last.undoBookmark), () => runtime.restores.find(last.restoreId)?.undoneAtMs !== null);
  await finishRestore(runtime, env, runtime.restores.find(last.restoreId)!);
}

/** Finishes the restores whose last step did not run, as the history page does each time it opens. */
export async function finishUnfinishedRestores(runtime: AccountRuntime, env: Env): Promise<void> {
  const registeredIds = new Set(runtime.registry.registrations().map((entry) => entry.projectId));
  for (const restore of runtime.restores.unfinished()) {
    if (registeredIds.has(restore.projectId)) await finishRestore(runtime, env, restore);
    else runtime.restores.forgetProject(restore.projectId);
  }
}

/** Every Project of the account with what the history page shows of it. */
export function projectHistories(runtime: AccountRuntime, now = Date.now()): ProjectHistory[] {
  return runtime.registry.registrations().map((entry) => {
    const last = runtime.restores.latest(entry.projectId);
    return {
      projectName: entry.projectName,
      title: entry.title,
      earliestMs: Math.max(entry.createdMs, now - RESTORE_WINDOW_MS),
      lastRewind: last
        ? { restoredToMs: last.restoredToMs, restoredAtMs: last.restoredAtMs, undoneAtMs: last.undoneAtMs, finished: last.finishedMs !== null }
        : null,
    };
  });
}
