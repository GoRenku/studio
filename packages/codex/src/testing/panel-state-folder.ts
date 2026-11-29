import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A fresh folder for panel records in one test. */
export function temporaryPanelStateFolder(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'renku-panel-state-'));
}

/** Makes every panel record in the folder look unused for longer than the expiry. */
export function agePanelRecords(folder: string, ageMs: number): void {
  const old = new Date(Date.now() - ageMs);
  for (const entry of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) fs.utimesSync(path.join(entry.parentPath, entry.name), old, old);
  }
}
