/** The cloud front door's report on this person's sandbox; served next to Studio at /cloud/status. */
export interface CloudStatus {
  phase: 'asleep' | 'starting' | 'ready' | 'failed';
  lastSavedAt: string | null;
  saveFailing: { code: string; message: string; suggestion?: string } | null;
}

/** A slow answer must not stop the banner's polling. */
const STATUS_TIMEOUT_MS = 10_000;

export async function readCloudStatus(): Promise<CloudStatus | null> {
  const response = await fetch('/cloud/status', { cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
  if (!response.ok) return null;
  const body = await response.json();
  if (!body || typeof body.phase !== 'string') return null;
  return { phase: body.phase, lastSavedAt: body.lastSavedAt ?? null, saveFailing: body.saveFailing ?? null };
}
