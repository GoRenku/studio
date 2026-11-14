import { StructuredError, type DiagnosticIssue } from '@gorenku/studio-diagnostics';
import type {
  ProjectDownloadManifest,
  ProjectRowsPage,
  ProjectTableRows,
  ProjectTransferEntry,
  ProjectTransferFinished,
  ProjectTransferStaged,
  ProjectTransferStart,
  ProjectTransferStarted,
} from './project-transfer-protocol.js';

/** Renku Cloud's `/cloud/project-transfers` endpoints, as the signed-in computer calls them. */
export interface CloudTransferClient {
  start(start: ProjectTransferStart): Promise<ProjectTransferStarted>;
  stageRows(projectName: string, batch: ProjectTableRows): Promise<ProjectTransferStaged>;
  stageEntries(projectName: string, entries: ProjectTransferEntry[]): Promise<ProjectTransferStaged>;
  finish(projectName: string): Promise<ProjectTransferFinished>;
  manifest(projectName: string): Promise<ProjectDownloadManifest>;
  rows(projectName: string, table: string, after: number): Promise<ProjectRowsPage>;
}

/** The network failed on the way to Renku Cloud, or to a link it gave. */
export function cloudTransferUnreachable(origin: string, error: unknown): StructuredError {
  return new StructuredError({
    code: 'CORE_CLOUD_TRANSFER_UNREACHABLE',
    message: `Could not reach Renku Cloud at ${origin}: ${error instanceof Error ? error.message : String(error)}`,
    suggestion: 'Check your connection, then run the command again; an upload goes on where it stopped.',
  });
}

/** Renku Cloud's structured answer to a refused request, kept as it is; any other failure says what came back. */
export async function cloudTransferRefusal(response: Response, what: string): Promise<StructuredError> {
  const answer = (await response.json().catch(() => null)) as { error?: { code?: unknown; message?: unknown; issues?: unknown; suggestion?: unknown } } | null;
  const error = answer?.error;
  if (typeof error?.code === 'string' && typeof error.message === 'string') {
    return new StructuredError({
      code: error.code,
      message: error.message,
      issues: Array.isArray(error.issues) ? (error.issues as DiagnosticIssue[]) : [],
      ...(typeof error.suggestion === 'string' ? { suggestion: error.suggestion } : {}),
    });
  }
  return new StructuredError({
    code: 'CORE_CLOUD_TRANSFER_FAILED',
    message: `Renku Cloud answered ${what} with HTTP ${response.status}.`,
    suggestion: 'Run the command again in a moment.',
  });
}

/** A client for one signed-in session: each request carries the session's bearer token, renewed when it nears expiry. */
export function createCloudTransferClient(input: {
  origin: string;
  headers: () => Promise<Readonly<Record<string, string>>>;
  fetcher: typeof fetch;
}): CloudTransferClient {
  const base = `${input.origin}/cloud/project-transfers`;
  const request = async <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> => {
    let response: Response;
    try {
      response = await input.fetcher(`${base}${path}`, {
        method,
        headers: { ...(await input.headers()), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      throw cloudTransferUnreachable(input.origin, error);
    }
    if (!response.ok) {
      throw await cloudTransferRefusal(response, `${method} ${path || '/'}`);
    }
    return (await response.json()) as T;
  };
  const named = (projectName: string) => `/${encodeURIComponent(projectName)}`;
  return {
    start: async (start) => await request('POST', '', start),
    stageRows: async (projectName, batch) => await request('POST', `${named(projectName)}/rows`, batch),
    stageEntries: async (projectName, entries) => await request('POST', `${named(projectName)}/entries`, { entries }),
    finish: async (projectName) => await request('POST', `${named(projectName)}/finish`, {}),
    manifest: async (projectName) => await request('GET', named(projectName)),
    rows: async (projectName, table, after) => await request('GET', `${named(projectName)}/rows?${new URLSearchParams({ table, after: String(after) })}`),
  };
}
