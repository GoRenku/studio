import { useEffect, useState } from 'react';
import { readCloudStatus, type CloudStatus } from '@/services/cloud-status-api';
import { readStudioEdition } from '@/services/studio-edition';

const checkIntervalMs = 30_000;

/** Polls the cloud front door's sandbox status in the cloud edition; always null locally. */
export function useCloudStatus(): CloudStatus | null {
  const [status, setStatus] = useState<CloudStatus | null>(null);
  useEffect(() => {
    if (readStudioEdition() !== 'cloud') return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const result = await readCloudStatus();
        if (active) setStatus(result);
      } catch {
        // A missed check keeps the last known status.
      } finally {
        if (active) timer = setTimeout(() => void check(), checkIntervalMs);
      }
    };
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  return status;
}
